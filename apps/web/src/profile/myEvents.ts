/**
 * "Minhas festas" (perfil do usuário) — partes PURAS.
 *
 * Fonte escolhida (a mais fácil e performática): as fotos do próprio
 * usuário (`photos where uid == eu`, índice de campo único automático).
 * Agrupar por `eventId` no cliente e buscar cada evento uma vez custa
 * 1 leitura por foto (limitada) + 1 por evento distinto — sem índice
 * novo e sem collectionGroup. Evento em que entrou mas nunca postou
 * fica de fora (trade-off aceito na entrega).
 */

/** Teto de fotos varridas para montar a lista (grupo de amigos, não milhares). */
export const MY_EVENTS_PHOTO_LIMIT = 500;

export interface MyEventPhotoCount {
  eventId: string;
  /** Quantas fotos do usuário existem nesse evento (no limite acima). */
  photoCount: number;
}

/**
 * Conta fotos por evento a partir da lista de `eventId`s das fotos do
 * usuário. Ordem = primeira aparição (o chamador pode reordenar depois,
 * ex.: pela data de criação do evento).
 */
export function countPhotosByEvent(eventIds: readonly string[]): MyEventPhotoCount[] {
  const counts = new Map<string, number>();
  for (const eventId of eventIds) {
    counts.set(eventId, (counts.get(eventId) ?? 0) + 1);
  }
  return [...counts.entries()].map(([eventId, photoCount]) => ({ eventId, photoCount }));
}
