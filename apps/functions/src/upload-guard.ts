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

/** Estado que a trigger lê ANTES de renderizar. */
export interface UploadFacts {
  photoExists: boolean;
  photo: PhotoGuardFacts | null;
}

/** O que o caminho do objeto no Storage diz sobre o dono do upload. */
export interface UploadPathFacts {
  eventId: string;
  uid: string;
}

export type UploadDecision =
  /** Doc da foto não existia — criar como failed (contrato §4: doc nasce antes do arquivo). */
  | { action: "repair-doc"; error: string }
  /** Foto já ready — reentrega de evento não re-renderiza nem re-conta. */
  | { action: "skip" }
  /** Rejeitar SEM render: marcar failed e não tocar no bucket (nem download, nem decode). */
  | { action: "fail"; error: string }
  /** Segue o processamento normal (download → render → transação). */
  | { action: "process" };

export const PHOTO_DOC_MISSING_ERROR =
  "Doc da foto não existia quando o upload finalizou — o cliente deve criá-lo antes de subir.";

/** Valor ausente/inválido em mensagem de erro — mais legível que undefined. */
const show = (value: unknown): string =>
  typeof value === "string" && value.length > 0 ? value : "ausente";

/**
 * Decisão pura da trigger: o que fazer com o finalize de
 * `originals/{eventId}/{uid}/{photoId}.{ext}` ANTES de gastar qualquer
 * recurso. O doc da foto tem que estar amarrado ao caminho do Storage —
 * `eventId`/`uid` divergentes viram `failed` com erro claro, sem render
 * (antes disso o eventId divergente só gerava console.warn e o uid nem
 * era validado).
 */
export function decideUpload(facts: UploadFacts, path: UploadPathFacts): UploadDecision {
  if (!facts.photoExists) {
    return {
      action: "repair-doc",
      error: PHOTO_DOC_MISSING_ERROR,
    };
  }

  const photo = facts.photo ?? {};

  // ready é terminal: foto visível e contada; reentrega do evento é no-op.
  if (photo.status === "ready") {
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

  return { action: "process" };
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
