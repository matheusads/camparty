import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRESET_ID,
  isPresetId,
  normalizePresetId,
  PRESET_IDS,
  PRESET_LIST,
  PRESETS,
  presetCss,
} from "./presets";

/**
 * A duplicação CSS cliente ⇄ functions é CONSCIENTE (E7 formaliza o
 * contrato). Este teste lê o fonte da functions e garante que as cópias
 * não divergem — o objetivo é o lema do §4: preview ≡ render.
 */
const FUNCTIONS_PRESETS = readFileSync(
  resolve(__dirname, "../../functions/src/presets.ts"),
  "utf8",
);

describe("presets — mapa do cliente", () => {
  it("5 presets na ordem do seletor (Normal, Dourado, Anos 90, Noite, P&B)", () => {
    expect(PRESET_IDS).toEqual(["normal", "dourado", "anos90", "noite", "pb"]);
    expect(PRESET_LIST.map((preset) => preset.label)).toEqual([
      "Normal",
      "Dourado",
      "Anos 90",
      "Noite",
      "P&B",
    ]);
    expect(PRESET_LIST.map((preset) => preset.id)).toEqual([...PRESET_IDS]);
  });

  it("strings CSS são EXATAMENTE as da functions (duplicação guardada)", () => {
    // Ordem de declaração no arquivo da functions == PRESET_IDS.
    const cssInFunctions = [...FUNCTIONS_PRESETS.matchAll(/css:\s*"([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(cssInFunctions).toEqual(PRESET_IDS.map((id) => PRESETS[id].css));
  });

  it("cada preset tem id/label/css coerentes", () => {
    for (const preset of PRESET_LIST) {
      expect(preset.id in PRESETS).toBe(true);
      expect(preset.label.length).toBeGreaterThan(0);
      expect(preset.css.length).toBeGreaterThan(0);
    }
  });
});

describe("normalizePresetId / isPresetId — defesa contra valor inválido", () => {
  it("ids conhecidos passam; desconhecidos/ausentes viram 'normal'", () => {
    expect(isPresetId("dourado")).toBe(true);
    expect(isPresetId("vintage")).toBe(false);
    expect(isPresetId(null)).toBe(false);
    expect(normalizePresetId("noite")).toBe("noite");
    expect(normalizePresetId("sepia")).toBe(DEFAULT_PRESET_ID);
    expect(normalizePresetId(undefined)).toBe(DEFAULT_PRESET_ID);
  });
});

describe("presetCss — CSS de preview", () => {
  it("preset válido → css do mapa; inválido → css do 'normal'", () => {
    expect(presetCss("pb")).toBe("grayscale(1) contrast(1.25) brightness(1.03)");
    expect(presetCss("dourado")).toBe("saturate(1.2) contrast(1.05) sepia(0.15)");
    expect(presetCss("normal")).toBe("none");
    expect(presetCss("que?")).toBe("none");
  });
});
