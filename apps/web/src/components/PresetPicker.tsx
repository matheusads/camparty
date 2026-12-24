import { PRESET_LIST, type PresetId, presetCss } from "../presets";

/**
 * Seletor de preset (E6): mesmas 5 opções da câmera da Function (§4). O
 * swatch é um degradê colorido com o próprio CSS do preset aplicado — a
 * escolha é visual, sem texto explicativo. Valor compartilhado entre a
 * câmera e a galeria (o preset vale para as próximas fotos).
 */
export function PresetPicker({
  value,
  onChange,
  compact = false,
}: {
  value: PresetId;
  onChange: (preset: PresetId) => void;
  compact?: boolean;
}) {
  return (
    <fieldset className={`preset-picker${compact ? " preset-picker-compact" : ""}`}>
      <legend className="sr-only">Filtro das próximas fotos</legend>
      {PRESET_LIST.map((preset) => {
        const selected = preset.id === value;
        return (
          <button
            key={preset.id}
            type="button"
            aria-pressed={selected}
            className={`preset-chip${selected ? " preset-chip-selected" : ""}`}
            onClick={() => onChange(preset.id)}
          >
            <span
              className="preset-swatch"
              style={{ filter: presetCss(preset.id) }}
              aria-hidden="true"
            />
            <span className="preset-name">{preset.label}</span>
          </button>
        );
      })}
    </fieldset>
  );
}
