/**
 * Presets de filtro no cliente (AGENTS.md §4): preview CSS em tempo real
 * (câmera e grid); o render final é a Function, sempre a partir do original.
 *
 * As strings CSS são EXATAMENTE as de `apps/functions/src/presets.ts` —
 * duplicação consciente (a E7 formaliza o contrato CSS ≡ sharp). O teste
 * `presets.test.ts` lê o arquivo da functions e quebra o build se as duas
 * cópias divergirem.
 */

export const PRESET_IDS = ["normal", "dourado", "anos90", "noite", "pb"] as const;

export type PresetId = (typeof PRESET_IDS)[number];

export interface ClientPreset {
  id: PresetId;
  /** Nome exibido (pt-BR), estética de filme do flashei. */
  label: string;
  /** Filtro CSS para previews — EXATA da functions (render final). */
  css: string;
}

export const PRESETS: Record<PresetId, ClientPreset> = {
  normal: { id: "normal", label: "Normal", css: "none" },
  dourado: {
    id: "dourado",
    label: "Dourado",
    css: "saturate(1.2) contrast(1.05) sepia(0.15)",
  },
  anos90: {
    id: "anos90",
    label: "Anos 90",
    css: "saturate(0.8) contrast(0.85) brightness(1.08) sepia(0.12)",
  },
  noite: {
    id: "noite",
    label: "Noite",
    css: "saturate(0.95) contrast(1.12) brightness(0.96)",
  },
  pb: {
    id: "pb",
    label: "P&B",
    css: "grayscale(1) contrast(1.25) brightness(1.03)",
  },
};

/** Ordem de exibição no seletor (câmera e galeria). */
export const PRESET_LIST: readonly ClientPreset[] = PRESET_IDS.map((id) => PRESETS[id]);

export const DEFAULT_PRESET_ID: PresetId = "normal";

export function isPresetId(value: unknown): value is PresetId {
  return typeof value === "string" && (PRESET_IDS as readonly string[]).includes(value);
}

/** Desconhecido/ausente vira `normal` (espelha normalizePresetId da E5). */
export function normalizePresetId(value: unknown): PresetId {
  return isPresetId(value) ? value : DEFAULT_PRESET_ID;
}

/** CSS de preview para o preset — `normal` → "none" (custo zero de render). */
export function presetCss(value: unknown): string {
  return PRESETS[normalizePresetId(value)].css;
}
