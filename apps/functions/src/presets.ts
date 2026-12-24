import type sharp from "sharp";

/**
 * Presets de filtro (AGENTS.md §4): preview CSS no cliente, render final aqui,
 * sempre a partir do original. Valores de partida observados no flashei
 * (docs/research/flashei-notes.md, dez/2026) — Normal neutro, Dourado
 * saturate 1.2/contrast 1.05, Anos 90 saturate 0.8/contrast 0.85/brightness
 * 1.08 com cast quente, Noite, P&B grayscale. O tuning fino (CSS ≡ sharp)
 * é a entrega E7; este mapa é a fonte única dos dois lados.
 */
export const PRESET_IDS = ["normal", "dourado", "anos90", "noite", "pb"] as const;

export type PresetId = (typeof PRESET_IDS)[number];

/** Parâmetros mapeados 1:1 para sharp; cada campo tem equivalente CSS (ver `css`). */
export interface PresetSharpParams {
  /** `.modulate({ saturation })` — CSS `saturate()`. */
  saturation?: number;
  /** `.modulate({ brightness })` — CSS `brightness()`. */
  brightness?: number;
  /** `.linear()` em torno do meio-tom (128) — CSS `contrast()`. */
  contrast?: number;
  /**
   * Offset por canal (R, G, B) somado depois do contraste — o cast de cor
   * (dourado/anos 90) que o render do flashei adiciona. Sem equivalente CSS
   * exato; o preview do cliente aproxima com `sepia()`.
   */
  cast?: readonly [number, number, number];
  /** `.grayscale()` — CSS `grayscale(1)`. */
  grayscale?: boolean;
}

export interface Preset {
  id: PresetId;
  /** Nome exibido (pt-BR), estética de filme do flashei. */
  label: string;
  /** Filtro CSS equivalente para o preview no cliente — E7 mantém ≡ sharp. */
  css: string;
  params: PresetSharpParams;
}

export const PRESETS: Record<PresetId, Preset> = {
  normal: { id: "normal", label: "Normal", css: "none", params: {} },
  dourado: {
    id: "dourado",
    label: "Dourado",
    css: "saturate(1.2) contrast(1.05) sepia(0.15)",
    params: { saturation: 1.2, contrast: 1.05, cast: [10, 4, -8] },
  },
  anos90: {
    id: "anos90",
    label: "Anos 90",
    css: "saturate(0.8) contrast(0.85) brightness(1.08) sepia(0.12)",
    params: { saturation: 0.8, contrast: 0.85, brightness: 1.08, cast: [12, 0, 0] },
  },
  noite: {
    id: "noite",
    label: "Noite",
    css: "saturate(0.95) contrast(1.12) brightness(0.96)",
    params: { saturation: 0.95, contrast: 1.12, brightness: 0.96 },
  },
  pb: {
    id: "pb",
    label: "P&B",
    css: "grayscale(1) contrast(1.25) brightness(1.03)",
    params: { contrast: 1.25, brightness: 1.03, grayscale: true },
  },
};

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === "string" && (PRESET_IDS as readonly string[]).includes(value);
}

/** Desconhecido/ausente vira `normal` (o chamador loga quando normaliza algo inválido). */
export function normalizePresetId(value: unknown): PresetId {
  return isPresetId(value) ? value : "normal";
}

/**
 * Aplica os parâmetros do preset a um pipeline sharp (puro — não renderiza).
 * Contraste e cast são combinados num único `.linear()` por canal:
 * saída = contraste × entrada + (1 − contraste) × 128 + cast.
 *
 * P&B: linear é escalar — o libvips não expande banda para arrays por canal
 * quando a imagem já virou 1 banda (e cast de cor não faz sentido sem cor).
 */
export function applyPreset(image: sharp.Sharp, preset: PresetSharpParams): sharp.Sharp {
  let out = image;
  const { saturation, brightness, contrast, cast, grayscale } = preset;

  // sharp rejeita chaves `undefined` explícitas — só passar as definidas.
  // Saturação só faz sentido com cor.
  const modulate: { saturation?: number; brightness?: number } = {};
  if (brightness !== undefined) {
    modulate.brightness = brightness;
  }
  if (saturation !== undefined && !grayscale) {
    modulate.saturation = saturation;
  }
  if (modulate.brightness !== undefined || modulate.saturation !== undefined) {
    out = out.modulate(modulate);
  }

  if (contrast !== undefined || cast !== undefined) {
    const c = contrast ?? 1;
    const midpoint = (1 - c) * 128;
    if (grayscale) {
      out = out.linear(c, midpoint);
    } else {
      const [r, g, b] = cast ?? [0, 0, 0];
      out = out.linear([c, c, c], [midpoint + r, midpoint + g, midpoint + b]);
    }
  }

  if (grayscale) {
    out = out.grayscale();
  }
  return out;
}
