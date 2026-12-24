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
