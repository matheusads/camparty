import { normalizePresetId } from "../presets";
import type { RemotePhotoStatus } from "../upload/queueCore";

/**
 * Mapeamento do listener do evento (E4) — PURO.
 *
 * UM listener compartilhado alimenta o grid E o widget da fila (decisão da
 * coordenação, dez/2026): `eventId == slug && status in [uploading,
 * processing, ready, failed]` orderBy createdAt desc limit 30 — coberto
 * pelo índice existente (eventId, status, createdAt): o `in` expande em
 * igualdades sobre o mesmo composto (docs/data-model.md §6). O grid
 * renderiza só `ready`; o widget cruza por uid (inclusive `processing`,
 * o lock da E5 — status, não erro).
 *
 * E6: o feed em tela cheia usa `filtered ?? feed` (contrato da E5 — o
 * derivado filtrado só existe quando preset ≠ normal); o grid usa o
 * `thumb` + CSS do preset (preview ≡ render, docs/data-model.md §3.3).
 */

export const LISTENER_STATUSES: RemotePhotoStatus[] = [
  "uploading",
  "processing",
  "ready",
  "failed",
];

export const FEED_LIMIT = 30;

export interface FeedPhoto {
  photoId: string;
  status: RemotePhotoStatus;
  uid: string;
  authorName: string;
  /** Epoch ms — null se o doc ainda está sem timestamp (defensivo). */
  createdAt: number | null;
  /** `derivatives.thumb` — null até ficar ready (a E5 grava antes do status). */
  thumbPath: string | null;
  /**
   * `derivatives.feed` — 2048px q85 sem filtro. Contrato E5: o feed em
   * tela cheia exibe `feedMediaPath` = `filtered ?? feed`.
   */
  feedPath: string | null;
  /** `derivatives.filtered` — `{presetId}__feed.webp`, só quando preset ≠ normal. */
  filteredPath: string | null;
  /** Preset renderizado — normalizado; alimenta o CSS de preview do grid. */
  presetId: string;
}

const STATUS_SET: ReadonlySet<string> = new Set(LISTENER_STATUSES);

function toMillis(value: unknown): number | null {
  // Firestore Timestamp expõe toMillis(); qualquer outra coisa → null.
  return typeof (value as { toMillis?: unknown })?.toMillis === "function"
    ? (value as { toMillis: () => number }).toMillis()
    : null;
}

/** Doc → FeedPhoto; null para status desconhecido (defensivo p/ o futuro). */
export function feedPhotoFromDoc(photoId: string, data: Record<string, unknown>): FeedPhoto | null {
  const { status } = data;
  if (typeof status !== "string" || !STATUS_SET.has(status)) {
    return null;
  }
  const derivatives = data.derivatives as Record<string, unknown> | null | undefined;
  const thumb = derivatives?.thumb;
  const feed = derivatives?.feed;
  const filtered = derivatives?.filtered;
  const authorName =
    typeof data.authorName === "string" && data.authorName.trim().length > 0
      ? data.authorName
      : "Convidado";
  return {
    photoId,
    status: status as RemotePhotoStatus,
    uid: typeof data.uid === "string" ? data.uid : "",
    authorName,
    createdAt: toMillis(data.createdAt),
    thumbPath: typeof thumb === "string" ? thumb : null,
    feedPath: typeof feed === "string" ? feed : null,
    filteredPath: typeof filtered === "string" ? filtered : null,
    presetId: normalizePresetId(data.presetId),
  };
}

/** Mídia do feed em tela cheia (contrato E5): o filtrado quando existe, senão o feed. */
export function feedMediaPath(photo: FeedPhoto): string | null {
  return photo.filteredPath ?? photo.feedPath;
}

/** Novas primeiro; docs sem createdAt no fim (a query já ordena — defesa). */
export function sortFeedNewestFirst(photos: readonly FeedPhoto[]): FeedPhoto[] {
  return [...photos].sort((a, b) => {
    if (a.createdAt === null || b.createdAt === null) {
      if (a.createdAt !== null) return -1;
      if (b.createdAt !== null) return 1;
      return a.photoId.localeCompare(b.photoId);
    }
    if (b.createdAt !== a.createdAt) {
      return b.createdAt - a.createdAt;
    }
    return a.photoId.localeCompare(b.photoId);
  });
}

/** O grid renderiza só `ready` (AGENTS.md §4: feed = fotos prontas). */
export function readyPhotosForGrid(photos: readonly FeedPhoto[]): FeedPhoto[] {
  return sortFeedNewestFirst(photos.filter((photo) => photo.status === "ready"));
}
