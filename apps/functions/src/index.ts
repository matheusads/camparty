import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { FieldValue, getFirestore, Timestamp } from "firebase-admin/firestore";
import { getStorage } from "firebase-admin/storage";
import { defineString } from "firebase-functions/params";
import { firebaseConfig, region } from "firebase-functions/v1";
import { onCall } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2/options";
import { onSchedule } from "firebase-functions/v2/scheduler";
import { onObjectFinalized } from "firebase-functions/v2/storage";
import { isAdminEmail, parseAdminEmails } from "./admin-claims";
import {
  resolveBackupBucketName,
  resolveSourceBucketName,
  syncOriginalsBackup as runOriginalsBackupSync,
} from "./backup";
import { saveDerivatives } from "./derived-store";
import { isOrphaned, ORPHAN_TTL_HOURS, orphanCutoff } from "./orphans";
import { derivedPaths, parseOriginalPath } from "./paths";
import { renderDerivatives } from "./pipeline";
import { normalizePresetId } from "./presets";
import { runReprocess } from "./reprocess";
import { claimProcessing, decideUpload, markFailed } from "./upload-guard";

// Admin SDK: inicializa uma vez por instância (module load).
if (getApps().length === 0) {
  initializeApp();
}

// Tudo em us-central1, explícito — ver AGENTS.md §5.
setGlobalOptions({ region: "us-central1", maxInstances: 10 });

// E-mails admin via env, nunca no repo (AGENTS.md §4). O CI escreve o
// `.env.<projectId>` a partir do secret `ADMIN_EMAILS`; o default vazio
// deixa local/emulator sem admins quando não há .env.local.
const ADMIN_EMAILS = defineString("ADMIN_EMAILS", { default: "" });

/**
 * Bucket de backup dos originais (E8b): vazio = nome determinístico
 * `<projectId>-originals-backup` (staging/produção têm os seus buckets com
 * esse nome — docs/infra.md). Definir só para apontar outro bucket.
 */
const ORIGINALS_BACKUP_BUCKET = defineString("ORIGINALS_BACKUP_BUCKET", { default: "" });

/**
 * A peça que transforma upload em foto visível (E5, AGENTS.md §4): dispara no
 * finalize de upload no Storage, gera os derivados (thumb 400 / feed 2048 /
 * versão filtrada) a partir do original e marca `ready` — status e contadores
 * só via Admin SDK (as rules negam isso ao cliente de propósito).
 *
 * Guardas antes de qualquer download/decode (review E5, upload-guard.ts):
 * doc amarrado ao caminho, evento real e membership — divergência ou
 * evento fantasma (R10) vira `failed` sem gastar render. Antes do render
 * ainda há o lock anti-duplicação: transação para `processing` — só uma
 * invocação concorrente paga o download/render.
 *
 * 2 GiB / 120s por invocação: decodificar HEIC de 48 MP em WASM + renders
 * (§6 estimou ~2 GiB × ~5s por foto — sobra folga no free tier).
 */
export const processPhotoUpload = onObjectFinalized(
  { memory: "2GiB", timeoutSeconds: 120 },
  async (event) => {
    const object = event.data;
    if (!object.name) {
      return;
    }
    const ref = parseOriginalPath(object.name);
    if (!ref) {
      return; // só reage a originals/{eventId}/{uid}/{photoId}.{ext}
    }
    const { eventId, uid, photoId } = ref;

    const db = getFirestore();
    const photoRef = db.doc(`photos/${photoId}`);
    const eventRef = db.doc(`events/${eventId}`);
    const memberRef = db.doc(`events/${eventId}/members/${uid}`);

    // Guardas do render (review E5) numa única leitura de conjunto (1 round
    // trip): doc da foto, evento real e membership do autor. Tudo que puder
    // ser rejeitado aqui é rejeitado ANTES do download/decode — HEIC custa
    // 2 GiB/120s por invocação, e sem o get do evento um "evento fantasma"
    // (R10: as rules permitem membership/fotos sob evento inexistente)
    // seria renderizado antes de a transação falhar no doc inexistente.
    const [photoSnap, eventSnap, memberSnap] = await db.getAll(photoRef, eventRef, memberRef);

    const decision = decideUpload(
      {
        photoExists: photoSnap.exists,
        photo: photoSnap.data() ?? null,
        eventExists: eventSnap.exists,
        memberExists: memberSnap.exists,
      },
      { eventId, uid },
    );

    if (decision.action === "repair-doc") {
      // Contrato (§4): o doc nasce ANTES do upload. Se não existe, o cliente
      // quebrou o contrato — registrar como failed para o admin reprocessar:
      // o original está no bucket e nenhuma foto pode ficar invisível.
      await photoRef.set({
        eventId,
        uid,
        status: "failed",
        error: decision.error,
        presetId: "normal",
        authorName: null,
        createdAt: FieldValue.serverTimestamp(),
        failedAt: FieldValue.serverTimestamp(),
      });
      return;
    }

    if (decision.action === "skip") {
      // Idempotência: evento reentregue de foto já pronta não re-renderiza
      // nem re-conta (o download nem acontece).
      return;
    }

    if (decision.action === "fail") {
      // Doc não amarrado ao caminho, evento inexistente (R10) ou membership
      // ausente: marca failed com erro claro ANTES de qualquer
      // download/decode — sem render, sem derivados, custo zero de ataque.
      await markFailed(db, photoRef, decision.error);
      return;
    }

    // Lock anti-duplicação (review E5): invocações concorrentes do mesmo
    // finalize passam juntas pela decisão acima (ambas veem 'uploading') —
    // só uma ganha esta transição para 'processing' e paga o
    // download/render; a outra retorna aqui, sem gastar nada.
    const claim = await claimProcessing(db, photoRef);
    if (!claim.won) {
      return;
    }

    const photo = photoSnap.data() ?? {};

    const presetId = normalizePresetId(photo.presetId);
    if (presetId !== photo.presetId) {
      console.warn(
        `photos/${photoId}: presetId inválido (${photo.presetId}) — renderizando como 'normal'`,
      );
    }

    try {
      const bucket = getStorage().bucket(object.bucket);
      const [original] = await bucket.file(object.name).download();
      const rendered = await renderDerivatives(
        original,
        { fileName: object.name, contentType: object.contentType },
        presetId,
      );

      // Derivados sobem ANTES do status: um doc 'ready' sem arquivo no bucket
      // seria pior que um 'failed' reprocessável. Paths idênticos em retry —
      // conteúdo determinístico, último write vence, sem efeito visível.
      const paths = derivedPaths(eventId, photoId, presetId);
      await saveDerivatives(bucket, paths, rendered);

      // Transação: status + contadores atômicos. Um evento concorrente
      // (ou reentrega) vê 'ready' e não incrementa duas vezes.
      // TODAS as leituras antes da primeira escrita — o Firestore rejeita
      // read-after-write em transação (bug achado ao vivo no emulador pela
      // E2b; ver upload-guard.ts para o mesmo padrão correto).
      await db.runTransaction(async (tx) => {
        const fresh = await tx.get(photoRef);
        if (fresh.data()?.status === "ready") {
          return;
        }

        // Contadores exatos no doc do evento (§4). `photographers/{uid}`
        // (só via Admin SDK, clients não leem) guarda quantos ready o autor
        // já teve — é o que detecta o 1º ready e incrementa fotógrafos uma
        // única vez mesmo com uploads em rajada processando em paralelo.
        const statRef = db.doc(`events/${eventId}/photographers/${uid}`);
        const stat = await tx.get(statRef);

        const update: Record<string, unknown> = {
          status: "ready",
          // Contrato para o feed (E4/E6): exibir `filtered ?? feed`; grid usa
          // o thumb + CSS do preset (preview ≡ render, §4).
          derivatives: paths,
          processedAt: FieldValue.serverTimestamp(),
        };
        if (presetId !== photo.presetId) {
          update.presetId = presetId; // documenta o que foi de fato renderizado
        }
        tx.update(photoRef, update);

        tx.set(
          statRef,
          {
            readyCount: FieldValue.increment(1),
            authorName: photo.authorName ?? null,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
        const eventUpdate: Record<string, unknown> = { photoCount: FieldValue.increment(1) };
        if (!(stat.data()?.readyCount > 0)) {
          eventUpdate.photographerCount = FieldValue.increment(1);
        }
        tx.update(db.doc(`events/${eventId}`), eventUpdate);
      });
    } catch (err) {
      // Sem retry automático: falha fica visível como 'failed' e o admin
      // reprocessa (E7). Distinção transitório/permanente não vale a
      // complexidade no V1. markFailed é transacional: se uma invocação
      // concorrente marcou 'ready' enquanto renderizávamos, o status fica.
      await markFailed(db, photoRef, err instanceof Error ? err.message : String(err));
    }
  },
);

/**
 * Callable `reprocessPhoto({ photoId, presetId? })` (E7, AGENTS.md §4/R3):
 * a única via para trocar o filtro de uma foto ou reprocessar uma falha —
 * editar o doc não dispara o trigger do Storage, então todo re-render passa
 * por aqui. Re-renderiza **do original** (nunca de derivado), reusando o
 * pipeline e o lock `processing` da E5; derivados sobem antes do status e a
 * transação final é reads-before-writes com contadores idempotentes (foto
 * que já estava `ready` não conta de novo).
 *
 * Auth: admin (claim) ou autor (`photo.uid`). Docs de reparo da trigger
 * (autor null, sem originalPath) são reprocessáveis só pelo admin, que
 * completa os campos ausentes — ver `reprocess.ts` para a matriz completa.
 *
 * Mesmo perfil da trigger: HEIC 48 MP no re-render → 2 GiB / 120s.
 */
export const reprocessPhoto = onCall({ memory: "2GiB", timeoutSeconds: 120 }, async (request) => {
  const caller = request.auth
    ? { uid: request.auth.uid, admin: request.auth.token.admin === true }
    : null;
  return runReprocess({ db: getFirestore(), bucket: getStorage().bucket() }, request.data, caller);
});

/**
 * Órfãos (§4): docs `uploading` parados há mais de 48h viram `failed`
 * (reprocessáveis pelo admin). Também varre `processing`: holder do lock
 * morto sem passar pelo catch (timeout/OOM kill) deixaria o doc travado e
 * invisível para sempre. Diária às 04:00, horário de Brasília.
 */
export const markOrphanedUploads = onSchedule(
  { schedule: "0 4 * * *", timeZone: "America/Sao_Paulo" },
  async () => {
    const db = getFirestore();
    const now = new Date();
    const snap = await db
      .collection("photos")
      .where("status", "in", ["uploading", "processing"])
      .where("createdAt", "<", Timestamp.fromDate(orphanCutoff(now)))
      .get();
    if (snap.empty) {
      return;
    }
    const error = `Upload/processamento não concluído em ${ORPHAN_TTL_HOURS}h (foto órfã) — reprocessável pelo admin.`;
    let batch = db.batch();
    let inBatch = 0;
    for (const doc of snap.docs) {
      // Dupla checagem com a lógica pura (null/ausente também é órfão).
      const createdAt = doc.get("createdAt");
      if (!isOrphaned(createdAt instanceof Timestamp ? createdAt.toDate() : undefined, now)) {
        continue;
      }
      batch.update(doc.ref, { status: "failed", error, failedAt: FieldValue.serverTimestamp() });
      inBatch += 1;
      if (inBatch === 450) {
        await batch.commit();
        batch = db.batch();
        inBatch = 0;
      }
    }
    if (inBatch > 0) {
      await batch.commit();
    }
  },
);

/**
 * Backup diário dos originais (E8b, AGENTS.md §4): sincroniza `originals/` do
 * bucket principal para o bucket de backup, incremental e idempotente (cópia
 * server-side do Storage; ver `backup.ts`). Diária às 03:00 BRT — antes do
 * scheduled de órfãos (04:00) e fora do pico da festa. 512 MiB/540s: listar e
 * copiar objetos em lotes, sem download para a memória da function.
 *
 * Resumo em `config/backup` (merge) para operação: o doc vive na collection
 * `config`, admin-only nas rules — cliente nunca lê/escreve. A gravação é
 * best-effort (falha dela loga, mas não derruba o backup; ver `backup.ts`).
 */
export const syncOriginalsBackup = onSchedule(
  {
    schedule: "0 3 * * *",
    timeZone: "America/Sao_Paulo",
    timeoutSeconds: 540,
    memory: "512MiB",
  },
  async () => {
    const config = firebaseConfig();
    const sourceBucketName = resolveSourceBucketName(config);
    const backupBucketName = resolveBackupBucketName(ORIGINALS_BACKUP_BUCKET.value(), config);
    const storage = getStorage();
    await runOriginalsBackupSync({
      sourceBucket: storage.bucket(sourceBucketName),
      backupBucket: storage.bucket(backupBucketName),
      recordSummary: async (summary) => {
        await getFirestore().doc("config/backup").set(
          {
            lastRunAt: FieldValue.serverTimestamp(),
            sourceBucket: summary.sourceBucket,
            backupBucket: summary.backupBucket,
            originalsTotal: summary.originalsTotal,
            alreadyPresent: summary.alreadyPresent,
            copied: summary.copied,
            failed: summary.failed,
            failures: summary.failures,
          },
          { merge: true },
        );
      },
    });
  },
);

/** Checagem de wiring dos deploys (responde `{ok:true}`) — não é feature. */
export const ping = onCall(() => ({ ok: true, at: new Date().toISOString() }));

/**
 * Marca `admin: true` (custom claim) quando o e-mail do novo usuário está em
 * ADMIN_EMAILS. Escolha de API: trigger **v1** de auth (`user().onCreate`) em
 * vez de blocking function v2 (`beforeCreate`, que o Identity Platform já
 * habilitado permitiria): num blocking, erro/timeout reprova o próprio
 * cadastro — inaceitável para convidados anônimos no pico do evento — e todo
 * sign-up pagaria o cold start no caminho crítico. Custo do v1: o claim só
 * vale no próximo ID token (refresh ou novo login) — o admin re-loga uma
 * vez. Idempotente: retries de background trigger reexecutam sem dano.
 */
export const onUserCreate = region("us-central1")
  .runWith({ maxInstances: 10 })
  .auth.user()
  .onCreate(async (user) => {
    const adminEmails = parseAdminEmails(ADMIN_EMAILS.value());
    if (!isAdminEmail(user.email, adminEmails)) {
      return;
    }
    await getAuth().setCustomUserClaims(user.uid, { admin: true });
  });
