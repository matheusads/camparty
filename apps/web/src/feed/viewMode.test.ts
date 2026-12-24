import { describe, expect, it } from "vitest";
import {
  isViewMode,
  loadViewMode,
  normalizeViewMode,
  saveViewMode,
  toggleViewMode,
  VIEW_MODE_LABELS,
  VIEW_MODE_STORAGE_KEY,
} from "./viewMode";

function memoryStorage(initial?: Record<string, string>): Pick<Storage, "getItem" | "setItem"> {
  const store = new Map(Object.entries(initial ?? {}));
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
  };
}

describe("viewMode — decisão grid/feed", () => {
  it("toggle grade ⇄ feed", () => {
    expect(toggleViewMode("grid")).toBe("feed");
    expect(toggleViewMode("feed")).toBe("grid");
  });

  it("normaliza valor inválido/ausente para 'grid' (default do álbum)", () => {
    expect(normalizeViewMode("feed")).toBe("feed");
    expect(normalizeViewMode("stories")).toBe("grid");
    expect(normalizeViewMode(null)).toBe("grid");
    expect(isViewMode(undefined)).toBe(false);
  });

  it("load lê do storage e normaliza; default quando vazio", () => {
    expect(loadViewMode(memoryStorage({ [VIEW_MODE_STORAGE_KEY]: "feed" }))).toBe("feed");
    expect(loadViewMode(memoryStorage())).toBe("grid");
    expect(loadViewMode(memoryStorage({ [VIEW_MODE_STORAGE_KEY]: "xxx" }))).toBe("grid");
  });

  it("save + load roundtrip sobrevive ao reload", () => {
    const storage = memoryStorage();
    saveViewMode(storage, "feed");
    expect(loadViewMode(storage)).toBe("feed");
    saveViewMode(storage, "grid");
    expect(loadViewMode(storage)).toBe("grid");
  });

  it("storage que lança não derruba a página (try/catch)", () => {
    const broken = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    expect(loadViewMode(broken)).toBe("grid");
    expect(() => saveViewMode(broken, "feed")).not.toThrow();
  });

  it("os dois modos têm rótulo (o toggle renderiza os dois)", () => {
    expect(VIEW_MODE_LABELS.grid).toBe("Grade");
    expect(VIEW_MODE_LABELS.feed).toBe("Feed");
  });
});
