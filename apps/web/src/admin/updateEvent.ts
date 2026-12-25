import { deleteField, doc, serverTimestamp, updateDoc } from "firebase/firestore";
import { db } from "../lib/firebase";
import type { EventUpdateData } from "./adminPanel";

/**
 * Edição de evento existente (nome + bio) e soft delete — só admin chega
 * aqui (gate do /admin + rules `update` admin-only).
 *
 * - Nome/bio: atualiza `name` e `description` (vazia remove o campo). O
 *   slug — que É o link — nunca é tocado: editar é cosmético, o convite
 *   continua o mesmo.
 * - Soft delete: grava `deletedAt` em vez de apagar o doc. A festa some da
 *   entrada e da listagem, mas o doc (e o slug reservado) permanece — o
 *   link nunca pode ser reciclado para outra festa, e nada de foto some.
 */
export async function updateEventDetails(eventId: string, data: EventUpdateData): Promise<void> {
  await updateDoc(doc(db, "events", eventId), {
    name: data.name,
    description: data.description ?? deleteField(),
  });
}

/** Exclusão suave: marca `deletedAt` e some com a festa da UI (sem apagar o doc). */
export async function softDeleteEvent(eventId: string): Promise<void> {
  await updateDoc(doc(db, "events", eventId), { deletedAt: serverTimestamp() });
}
