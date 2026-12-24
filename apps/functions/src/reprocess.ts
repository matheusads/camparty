import {
  type DocumentData,
  type DocumentReference,
  FieldValue,
  type Firestore,
} from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { type StorageBucket, saveDerivatives } from "./derived-store";
import { type DerivedPaths, derivedPaths, parseOriginalPath } from "./paths";
import { renderDerivatives } from "./pipeline";
import { isPresetId, normalizePresetId, PRESET_IDS, type PresetId } from "./presets";
import { claimProcessing, markFailed, restoreReady } from "./upload-guard";

/**
 * Callable `reprocessPhoto(photoId, presetId?)` — a ÚNICA via para trocar
 * filtro ou reprocessar foto (AGENTS.md §4/R3: update de photos é admin-only
 * nas rules e não dispara o trigger do Storage; uma via só). Lógica aqui,
 * fora do index, para ser testada com doubles (mesmo padrão de
 * upload-guard/orphans).
 *
 * Auth: admin (custom claim) OU autor da foto (`uid` do doc, gravado no
 * upload — nunca lookup de usuário). Docs de reparo da trigger (autor null,
 * sem `originalPath`) são exceção de admin: só ele reprocessa, completando
 * os campos ausentes.
 */

export interface ReprocessCaller {
  uid: string;
  /** Custom claim `admin` (trigger `onUserCreate` × ADMIN_EMAILS). */
  admin: boolean;
}

export interface ReprocessInput {
  photoId: string;
  presetId?: PresetId;
}

export interface ReprocessResult {
  ok: true;
  photoId: string;
  status: "ready";
  presetId: PresetId;
  derivatives: DerivedPaths;
}

export interface ReprocessDeps {
  db: Firestore;
  bucket: StorageBucket;
  /** Injetável para os testes (doubles); default = pipeline real (sharp). */
  render?: typeof renderDerivatives;
}

/** Valida o payload da callable — tudo cedo e barato, antes de qualquer I/O. */
export function parseReprocessInput(data: unknown): ReprocessInput {
  if (typeof data !== "object" || data === null) {
    throw new HttpsError("invalid-argument", "Chame com { photoId: string, presetId?: string }.");
  }
  const { photoId, presetId } = data as Record<string, unknown>;
  if (
    typeof photoId !== "string" ||
    photoId.length === 0 ||
    photoId.length > 128 ||
    photoId.includes("/")
  ) {
    throw new HttpsError("invalid-argument", "photoId ausente ou inválido.");
  }
  if (presetId !== undefined && !isPresetId(presetId)) {
    throw new HttpsError(
      "invalid-argument",
      `presetId inválido (${String(presetId)}) — presets válidos: ${PRESET_IDS.join(", ")}.`,
    );
  }
  return presetId === undefined ? { photoId } : { photoId, presetId };
}

/**
 * Doc de reparo (trigger E5, `repair-doc`) nasce SEM `originalPath` — a
 * extensão do arquivo só é conhecida listando o prefixo do photoId no
 * bucket. O ponto no fim do prefixo impede casar com `photoId2.heic`, e
 * photoId é UUID v4 (sem colisão entre fotos). Determinístico: primeiro
 * nome em ordem lexicográfica; mais de um candidato é anomalia (mesmo
 * photoId em duas extensões) e só gera warn.
 */
export async function resolveOriginalPath(
  bucket: StorageBucket,
  photo: { eventId: string; uid: string; photoId: string },
): Promise<string | null> {
  const [files] = await bucket.getFiles({
    prefix: `originals/${photo.eventId}/${photo.uid}/${photo.photoId}.`,
  });
  const names = files.map((file) => file.name).sort();
  if (names.length === 0) {
    return null;
  }
  if (names.length > 1) {
    console.warn(
      `photos/${photo.photoId}: ${names.length} originais candidatos (${names.join(", ")}) — usando ${names[0]}.`,
    );
  }
  return names[0];
}

export interface FinalizeReprocess {
  photoRef: DocumentReference<DocumentData>;
  /** `events/{eventId}/photographers/{uid}` — detector do 1º ready (E5). */
  statRef: DocumentReference<DocumentData>;
  eventRef: DocumentReference<DocumentData>;
  /**
   * Foto JÁ estava `ready` quando o lock foi assumido? Contadores não podem
   * duplicar: re-render de ready NÃO incrementa (continua sendo 1 foto);
   * failed → ready incrementa 1× (nunca foi contada).
   */
  wasReady: boolean;
  paths: DerivedPaths;
  presetId: PresetId;
  authorName: string | null;
}

/**
 * Transação final: status + derivados + contadores, atômicos. Mesma
 * disciplina da trigger E5 — TODAS as leituras antes da primeira escrita
 * (o Firestore rejeita read-after-write em transação; bug histórico
 * E2b/E5, `docs/infra.md`).
 */
export async function finalizeReprocess(db: Firestore, plan: FinalizeReprocess): Promise<void> {
  await db.runTransaction(async (tx) => {
    // Defesa: nunca sobrescreve um 'ready' concorrente (nem contaria 2×).
    const fresh = await tx.get(plan.photoRef);
    if (fresh.data()?.status === "ready") {
      return;
    }
    const stat = await tx.get(plan.statRef);

    tx.update(plan.photoRef, {
      status: "ready",
      // Contrato do feed (E4/E6): `filtered ?? feed`; preset no nome do
      // arquivo = trocar filtro gera path/URL nova (cache nunca serve a antiga).
      derivatives: plan.paths,
      presetId: plan.presetId,
      processedAt: FieldValue.serverTimestamp(),
    });

    if (plan.wasReady) {
      return; // já contada — re-render não mexe nos contadores
    }

    tx.set(
      plan.statRef,
      {
        readyCount: FieldValue.increment(1),
        authorName: plan.authorName,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    const eventUpdate: Record<string, unknown> = { photoCount: FieldValue.increment(1) };
    if (!(stat.data()?.readyCount > 0)) {
      eventUpdate.photographerCount = FieldValue.increment(1);
    }
    tx.update(plan.eventRef, eventUpdate);
  });
}

/**
 * Orquestração da callable. Ordem: auth → doc (not-found) → autorização →
 * evento (anti-custo R10) → preset alvo → completar doc de reparo (se for o
 * caso) → lock → download + render + upload dos derivados → transação final.
 */
export async function runReprocess(
  deps: ReprocessDeps,
  data: unknown,
  caller: ReprocessCaller | null,
): Promise<ReprocessResult> {
  if (!caller) {
    throw new HttpsError(
      "unauthenticated",
      "Entre no evento (sign-in) antes de reprocessar fotos.",
    );
  }
  const { photoId, presetId } = parseReprocessInput(data);
  const { db, bucket } = deps;
  const photoRef = db.doc(`photos/${photoId}`);

  const photoSnap = await photoRef.get();
  if (!photoSnap.exists) {
    throw new HttpsError("not-found", `Foto ${photoId} não encontrada.`);
  }
  const photo = photoSnap.data() ?? {};

  // Admin OU autor (uid congelado no doc no upload — princípio 4 do modelo).
  if (!caller.admin && photo.uid !== caller.uid) {
    throw new HttpsError("permission-denied", "Só o autor da foto ou um admin pode reprocessá-la.");
  }

  const eventId = photo.eventId;
  if (typeof eventId !== "string" || eventId.length === 0) {
    throw new HttpsError(
      "failed-precondition",
      `Doc da foto ${photoId} sem eventId — dados inconsistentes.`,
    );
  }
  const authorUid = photo.uid;
  if (typeof authorUid !== "string" || authorUid.length === 0) {
    throw new HttpsError(
      "failed-precondition",
      `Doc da foto ${photoId} sem uid do autor — dados inconsistentes.`,
    );
  }

  // Evento fantasma (R10): sem events/{eventId} não há contadores — recusar
  // ANTES do download/render, como a trigger faz (anti-custo).
  const eventSnap = await db.doc(`events/${eventId}`).get();
  if (!eventSnap.exists) {
    throw new HttpsError(
      "failed-precondition",
      `Evento ${eventId} não existe — não há como reprocessar esta foto.`,
    );
  }

  // Preset alvo: o novo (se veio) ou o atual do doc, normalizado.
  const currentPreset = photo.presetId;
  const targetPreset: PresetId = presetId ?? normalizePresetId(currentPreset);
  if (presetId === undefined && targetPreset !== currentPreset) {
    console.warn(
      `photos/${photoId}: presetId inválido (${String(currentPreset)}) — reprocessando como 'normal'`,
    );
  }

  // Doc de reparo: sem originalPath (autor null da trigger E5). Só admin —
  // completar os campos é a via de recuperação; authorName segue null
  // ("Fotógrafo desconhecido" na UI, E6).
  let originalPath =
    typeof photo.originalPath === "string" && photo.originalPath.length > 0
      ? photo.originalPath
      : null;
  let completion: Record<string, unknown> | undefined;
  if (originalPath === null) {
    if (!caller.admin) {
      throw new HttpsError(
        "permission-denied",
        "Foto recuperada sem doc completo — apenas um admin pode reprocessá-la.",
      );
    }
    originalPath = await resolveOriginalPath(bucket, { eventId, uid: authorUid, photoId });
    if (originalPath === null) {
      throw new HttpsError(
        "failed-precondition",
        `Original de ${photoId} não encontrado no bucket (${eventId}/${authorUid}) — nada a reprocessar.`,
      );
    }
    // Gravado atomicamente junto com o lock: se o render falhar depois, o
    // doc já ficou completo para o próximo retry.
    completion = { originalPath };
  }

  // Binding doc×caminho (mesma guarda da trigger, decideUpload): o callable
  // não pode virar via para renderizar a partir do original de OUTRA foto —
  // `originalPath` do doc tem que ser `originals/{eventId}/{uid}/{photoId}.ext`
  // coerente com o próprio doc. (O path resolvido da listagem já nasce assim.)
  const parsedOriginal = parseOriginalPath(originalPath);
  if (
    !parsedOriginal ||
    parsedOriginal.eventId !== eventId ||
    parsedOriginal.uid !== authorUid ||
    parsedOriginal.photoId !== photoId
  ) {
    throw new HttpsError(
      "failed-precondition",
      `Doc da foto ${photoId} com originalPath incoerente (${originalPath}) — nada foi reprocessado.`,
    );
  }

  // Lock anti-duplicação — o MESMO lock da trigger (upload-guard). O
  // reprocesso pode assumir 'ready' (troca de filtro/retry); quem encontra
  // 'processing' (outra operação renderizando) sai com erro amigável.
  const claim = await claimProcessing(db, photoRef, {
    claimReady: true,
    extraUpdate: completion,
  });
  if (!claim.won) {
    throw new HttpsError(
      "failed-precondition",
      "A foto já está sendo processada por outra operação — tente de novo em alguns instantes.",
    );
  }
  const wasReady = claim.previousStatus === "ready";

  try {
    const file = bucket.file(originalPath);
    const [[original], [metadata]] = await Promise.all([file.download(), file.getMetadata()]);
    const rendered = await (deps.render ?? renderDerivatives)(
      original,
      { fileName: originalPath, contentType: metadata.contentType },
      targetPreset,
    );

    // Derivados sobem ANTES do status (mesma disciplina da trigger E5).
    const paths = derivedPaths(eventId, photoId, targetPreset);
    await saveDerivatives(bucket, paths, rendered);

    await finalizeReprocess(db, {
      photoRef,
      statRef: db.doc(`events/${eventId}/photographers/${authorUid}`),
      eventRef: db.doc(`events/${eventId}`),
      wasReady,
      paths,
      presetId: targetPreset,
      authorName: typeof photo.authorName === "string" ? photo.authorName : null,
    });

    return { ok: true, photoId, status: "ready", presetId: targetPreset, derivatives: paths };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    try {
      if (wasReady) {
        // Foto que JÁ estava ready não regride a failed: os contadores já a
        // contaram (um retry futuro contaria 2×) e os derivados antigos
        // seguem válidos — a troca de filtro que falhou simplesmente não
        // aplica. markFailed fica para quem nunca foi ready.
        await restoreReady(db, photoRef, message);
      } else {
        await markFailed(db, photoRef, message);
      }
    } catch (recoveryError) {
      console.error(`photos/${photoId}: falha ao registrar o erro do reprocesso`, recoveryError);
    }
    throw new HttpsError("internal", `Falha ao reprocessar a foto: ${message}`, message);
  }
}
