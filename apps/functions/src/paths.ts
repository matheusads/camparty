import type { PresetId } from "./presets";

/**
 * Caminhos de objeto no bucket (AGENTS.md §4): o original é subido primeiro e
 * nunca muda; todo derivado é cópia reconstruída a partir dele.
 */
export const ORIGINALS_PREFIX = "originals/";
export const DERIVED_PREFIX = "derived/";

export interface OriginalRef {
  eventId: string;
  uid: string;
  photoId: string;
}

/**
 * Extrai eventId/uid/photoId de um nome de objeto do Storage no formato
 * `originals/{eventId}/{uid}/{photoId}.{ext}`. Retorna `null` para qualquer
 * outro caminho — a trigger ignora esses eventos (só originals/ dispara
 * processamento; derived/, export/ etc. passam direto).
 */
export function parseOriginalPath(objectName: string): OriginalRef | null {
  if (!objectName.startsWith(ORIGINALS_PREFIX)) {
    return null;
  }
  const parts = objectName.slice(ORIGINALS_PREFIX.length).split("/");
  if (parts.length !== 3) {
    return null;
  }
  const [eventId, uid, fileName] = parts;
  if (!eventId || !uid || !fileName) {
    return null;
  }
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) {
    return null; // sem extensão, ou nome vazio (".heic")
  }
  return { eventId, uid, photoId: fileName.slice(0, dot) };
}

export interface DerivedPaths {
  /** Grid do álbum — 400px no lado maior, WebP. */
  thumb: string;
  /** Feed/fullscreen — 2048px no lado maior, WebP q85, sem filtro. */
  feed: string;
  /**
   * Feed com filtro aplicado — só existe quando presetId !== "normal".
   * O preset id vai no nome do arquivo (§4): facilita o pattern do export
   * e trocar o filtro gera arquivo novo, nunca overwrite.
   */
  filtered?: string;
}

/**
 * Caminhos dos derivados: `derived/{eventId}/{photoId}/{...}.webp`.
 * O cliente escolhe entre `filtered ?? feed` para o feed em tela cheia
 * (preview CSS ≈ render final, §4).
 */
export function derivedPaths(eventId: string, photoId: string, presetId: PresetId): DerivedPaths {
  const base = `${DERIVED_PREFIX}${eventId}/${photoId}`;
  const paths: DerivedPaths = {
    thumb: `${base}/thumb.webp`,
    feed: `${base}/feed.webp`,
  };
  if (presetId !== "normal") {
    paths.filtered = `${base}/${presetId}__feed.webp`;
  }
  return paths;
}
