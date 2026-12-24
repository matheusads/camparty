/**
 * Toggle Grade/Feed do álbum (E6) — PURO. A escolha sobrevive a reloads
 * (localStorage); "decisão grid/feed" testada aqui.
 */

export type ViewMode = "grid" | "feed";

export const VIEW_MODES: readonly ViewMode[] = ["grid", "feed"];

export const VIEW_MODE_STORAGE_KEY = "camparty:viewMode";

export const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  grid: "Grade",
  feed: "Feed",
};

export function isViewMode(value: unknown): value is ViewMode {
  return value === "grid" || value === "feed";
}

/** Default: grade (perfil do Instagram — a primeira vista do álbum). */
export function normalizeViewMode(value: unknown): ViewMode {
  return isViewMode(value) ? value : "grid";
}

/** O toggle: grade ⇄ feed. */
export function toggleViewMode(mode: ViewMode): ViewMode {
  return mode === "grid" ? "feed" : "grid";
}

export function loadViewMode(storage: Pick<Storage, "getItem">): ViewMode {
  try {
    return normalizeViewMode(storage.getItem(VIEW_MODE_STORAGE_KEY));
  } catch {
    return "grid"; // storage bloqueado (private mode etc.) — default
  }
}

export function saveViewMode(storage: Pick<Storage, "setItem">, mode: ViewMode): void {
  try {
    storage.setItem(VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // storage bloqueado — a escolha só não sobrevive ao reload
  }
}
