import { describe, expect, it } from "vitest";
import { isPresetId, normalizePresetId, PRESET_IDS, PRESETS, type PresetId } from "./presets";

describe("PRESETS", () => {
  it("tem os 5 presets do flashei como ponto de partida", () => {
    expect(PRESET_IDS).toEqual(["normal", "dourado", "anos90", "noite", "pb"]);
  });

  it("cada preset tem label e css para o preview do cliente (preview ≈ render)", () => {
    for (const id of PRESET_IDS) {
      const preset = PRESETS[id];
      expect(preset.label.length).toBeGreaterThan(0);
      expect(preset.css.length).toBeGreaterThan(0);
    }
    expect(PRESETS.normal.css).toBe("none");
    expect(PRESETS.normal.params).toEqual({});
  });

  it("params seguem os valores observados no flashei", () => {
    expect(PRESETS.dourado.params).toMatchObject({ saturation: 1.2, contrast: 1.05 });
    expect(PRESETS.anos90.params).toMatchObject({
      saturation: 0.8,
      contrast: 0.85,
      brightness: 1.08,
    });
    expect(PRESETS.noite.params).toMatchObject({
      saturation: 0.95,
      contrast: 1.12,
      brightness: 0.96,
    });
    expect(PRESETS.pb.params).toMatchObject({ grayscale: true, contrast: 1.25 });
  });
});

describe("isPresetId / normalizePresetId", () => {
  it("reconhece ids válidos", () => {
    expect(isPresetId("normal")).toBe(true);
    expect(isPresetId("pb")).toBe(true);
  });

  it("rejeita qualquer outra coisa (protege o naming dos derivados)", () => {
    expect(isPresetId("douradaço")).toBe(false);
    expect(isPresetId("normal.webp")).toBe(false);
    expect(isPresetId("")).toBe(false);
    expect(isPresetId(42)).toBe(false);
    expect(isPresetId(undefined)).toBe(false);
  });

  it("normaliza desconhecidos para normal", () => {
    expect(normalizePresetId("dourado") satisfies PresetId).toBe("dourado");
    expect(normalizePresetId("inexistente")).toBe("normal");
    expect(normalizePresetId(undefined)).toBe("normal");
    expect(normalizePresetId(null)).toBe("normal");
  });
});
