import {
  type DocumentData,
  type DocumentReference,
  FieldValue,
  type Firestore,
} from "firebase-admin/firestore";

/**
 * Guardas da trigger de upload (fixes do review E5, dez/2026). Lógica pura
 * (e a cola fina de Firestore) separada do index para ser testada sem
 * emular nada — mesmo padrão de admin-claims/orphans.
 */

/** Campos do doc da foto avaliados pelas guardas (contrato R4 congelado). */
export interface PhotoGuardFacts {
  status?: unknown;
  eventId?: unknown;
  uid?: unknown;
}

/** Estado que a trigger lê ANTES de renderizar (uma leitura de conjunto). */
export interface UploadFacts {
  photoExists: boolean;
  photo: PhotoGuardFacts | null;
  /** events/{eventId} existe? — guarda anti-custo R10 (evento fantasma). */
  eventExists: boolean;
  /**
   * events/{eventId}/members/{uid} existe? Cinto e suspensórios: pelas
   * rules, todo doc de foto legítimo nasce com membership — ausência é
   * bypass de rules ou anomalia de dados.
   */
  memberExists: boolean;
}

/** O que o caminho do objeto no Storage diz sobre o dono do upload. */
export interface UploadPathFacts {
  eventId: string;
  uid: string;
}

export type UploadDecision =
  /** Doc da foto não existia — criar como failed (contrato §4: doc nasce antes do arquivo). */
  | { action: "repair-doc"; error: string }
  /**
   * Foto já ready (terminada) ou processing (outra invocação renderizando) —
   * reentrega de evento não re-renderiza nem re-conta.
   */
  | { action: "skip" }
  /** Rejeitar SEM render: marcar failed e não tocar no bucket (nem download, nem decode). */
  | { action: "fail"; error: string }
  /** Segue o processamento normal (lock → download → render → transação). */
  | { action: "process" };

export const PHOTO_DOC_MISSING_ERROR =
  "Doc da foto não existia quando o upload finalizou — o cliente deve criá-lo antes de subir.";

export function eventMissingError(eventId: string): string {
  return `Evento inexistente: não há doc events/${eventId} para este upload — nada foi processado (evento fantasma, R10).`;
}

export function memberMissingError(eventId: string, uid: string): string {
  return `Sem membership: events/${eventId}/members/${uid} não existe — nada foi processado.`;
}

/** Valor ausente/inválido em mensagem de erro — mais legível que undefined. */
const show = (value: unknown): string =>
  typeof value === "string" && value.length > 0 ? value : "ausente";

/**
 * Decisão pura da trigger: o que fazer com o finalize de
 * `originals/{eventId}/{uid}/{photoId}.{ext}` ANTES de gastar qualquer
 * recurso. Três guardas (review E5):
 *
 * 1. Doc amarrado ao caminho do Storage — `eventId`/`uid` divergentes
 *    viram `failed` com erro claro, sem render (antes o eventId divergente
 *    só gerava console.warn e o uid nem era validado).
 * 2. Evento real (R10): as rules permitem membership/fotos sob evento
 *    inexistente; sem esta guarda a trigger decodificaria HEIC
 *    (2 GiB/120s por invocação) e gravaria derivados antes de a transação
 *    dos contadores falhar no `events/{eventId}` inexistente — custo
 *    repetível por cliente desonesto.
 * 3. Membership do autor (cinto e suspensórios da 2).
 */
export function decideUpload(facts: UploadFacts, path: UploadPathFacts): UploadDecision {
  if (!facts.photoExists) {
    return {
      action: "repair-doc",
      // Sem evento real, o rompimento de contrato já nasce com o motivo
      // mais fundamental no erro — é o que o admin vê ao reprocessar.
      error: facts.eventExists ? PHOTO_DOC_MISSING_ERROR : eventMissingError(path.eventId),
    };
  }

  const photo = facts.photo ?? {};

  // ready é terminal (foto visível e contada) e processing significa que
  // outra invocação segurou o lock e está renderizando — em ambos, no-op.
  // A checagem autoritativa do lock é transacional (claimProcessing); isto
  // é o atalho barato da leitura inicial.
  if (photo.status === "ready" || photo.status === "processing") {
    return { action: "skip" };
  }

  if (photo.eventId !== path.eventId) {
    return {
      action: "fail",
      error: `Doc da foto não bate com o caminho do Storage: eventId do doc (${show(photo.eventId)}) difere do caminho (${path.eventId}).`,
    };
  }
  if (photo.uid !== path.uid) {
    return {
      action: "fail",
      error: `Doc da foto não bate com o caminho do Storage: uid do doc (${show(photo.uid)}) difere do caminho (${path.uid}).`,
    };
  }

  // R10: sem evento real não há contadores para incrementar — e renderizar
  // seria custo faturável (decode + derivados) para um evento que não existe.
  if (!facts.eventExists) {
    return { action: "fail", error: eventMissingError(path.eventId) };
  }

  if (!facts.memberExists) {
    return { action: "fail", error: memberMissingError(path.eventId, path.uid) };
  }

  return { action: "process" };
}

/**
 * Pode assumir o lock de processamento? Não quando o status está ocupado
 * (`processing` — outra invocação renderizando). Para a trigger, `ready`
 * também é terminal (reentrega de finalize nunca re-renderiza); para o
 * reprocesso (E7, `claimReady`) `ready` é apenas "já contada" e PODE ser
 * assumido — troca de filtro/retry do admin re-renderiza justamente fotos
 * prontas.
 */
export function canClaimProcessing(currentStatus: unknown, claimReady = false): boolean {
  if (currentStatus === "processing") {
    return false;
  }
  return claimReady || currentStatus !== "ready";
}

export interface ClaimProcessingOptions {
  /**
   * E7 (reprocesso): permite assumir o lock de uma foto `ready` — a
   * transição fica `ready → processing → ready` com paths novos. A trigger
   * NUNCA usa isto: para ela `ready` é terminal (idempotência do finalize).
   */
  claimReady?: boolean;
  /**
   * Campos gravados NA MESMA transação da transição para `processing` —
   * usados pelo reprocesso para completar docs de reparo (ex.:
   * `originalPath` resolvido por listagem) atomicamente com o lock.
   */
  extraUpdate?: Record<string, unknown>;
}

export interface ProcessingClaim {
  /** `true` = assumiu o lock (status agora `processing`). */
  won: boolean;
  /**
   * Status imediatamente antes do claim — `ready` significa foto JÁ contada
   * nos contadores do evento (E7: re-render não incrementa de novo).
   */
  previousStatus: unknown;
}

/**
 * Lock anti-duplicação (review E5): a entrega do finalize é at-least-once,
 * então invocações concorrentes da mesma foto passam JUNTAS pela checagem
 * de status (ambas veem `uploading`) e, sem lock, ambas pagariam
 * download+render. Esta transação é a porta: só quem ganha a transição
 * para `processing` prossegue — quem encontra `ready`/`processing` (ou
 * perde a corrida) retorna cedo, antes de gastar qualquer recurso.
 *
 * `processing` também é o que permite recuperar holder morto: se a
 * invocação for morta sem passar pelo catch (timeout/OOM kill), o doc
 * fica em `processing` até o sweep de órfãos devolvê-lo a `failed`.
 */
export async function claimProcessing(
  db: Firestore,
  photoRef: DocumentReference<DocumentData>,
  options: ClaimProcessingOptions = {},
): Promise<ProcessingClaim> {
  return db.runTransaction(async (tx) => {
    const previousStatus = (await tx.get(photoRef)).data()?.status;
    if (!canClaimProcessing(previousStatus, options.claimReady)) {
      return { won: false, previousStatus };
    }
    tx.update(photoRef, {
      status: "processing",
      processingAt: FieldValue.serverTimestamp(),
      ...(options.extraUpdate ?? {}),
    });
    return { won: true, previousStatus };
  });
}

/**
 * Falha do reprocesso (E7) de foto que JÁ estava `ready` ao assumir o lock:
 * devolve o status a `ready` em vez de marcar `failed`. Dois motivos:
 *
 * 1. **Contadores** — `photoCount`/photographers já contaram esta foto; se
 *    ela regredisse a `failed`, o próximo reprocesso bem-sucedido contaria
 *    2× (o caminho `failed → ready` assume "nunca foi contada"). Sempre
 *    `ready` = a foto fica exatamente onde os contadores dizem que está.
 * 2. **Nenhuma foto some do feed** — os derivados antigos seguem no doc e no
 *    bucket; uma troca de filtro que falhou não esconde a foto, só não
 *    aplica (o chamador vê o erro e pode tentar de novo).
 *
 * Transacional como `markFailed`: se o status atual JÁ é `ready` (algo
 * concorrente completou), não escreve nada — nunca reverte um `ready`.
 */
export async function restoreReady(
  db: Firestore,
  photoRef: DocumentReference<DocumentData>,
  message: string,
): Promise<void> {
  console.error(
    `Reprocesso falhou; ${photoRef.path} devolvida a 'ready' (derivados antigos mantidos):`,
    message,
  );
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(photoRef)).data()?.status;
    if (current === "ready") {
      return;
    }
    tx.update(photoRef, { status: "ready" });
  });
}

/**
 * Transição para `failed` — condicional: retorna `null` quando o status
 * atual é `ready`. `ready` é terminal (derivados no bucket, contadores do
 * evento já contaram); regredir esconderia foto visível do feed e um
 * reprocesso contaria 2×.
 */
export function failedUpdate(
  currentStatus: unknown,
  message: string,
): Record<string, unknown> | null {
  if (currentStatus === "ready") {
    return null;
  }
  return {
    status: "failed",
    error: message.slice(0, 500),
    failedAt: FieldValue.serverTimestamp(),
  };
}

/**
 * Marca a foto `failed` de forma transacional: re-lê o status DENTRO da
 * transação — uma invocação concorrente pode ter marcado `ready` entre a
 * leitura de fora e esta escrita — e só escreve se o status atual não for
 * `ready`.
 */
export async function markFailed(
  db: Firestore,
  photoRef: DocumentReference<DocumentData>,
  message: string,
): Promise<void> {
  console.error(`Falha ao processar foto ${photoRef.path}:`, message);
  await db.runTransaction(async (tx) => {
    const current = (await tx.get(photoRef)).data()?.status;
    const update = failedUpdate(current, message);
    if (update) {
      tx.update(photoRef, update);
    }
  });
}
