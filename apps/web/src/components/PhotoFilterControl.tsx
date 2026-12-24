import { isPresetId, PRESET_LIST, type PresetId } from "../presets";
import { filterControlState, type ReprocessPending } from "../reprocess/reprocess";

/** Props compartilhadas de reprocesso pela grade/feed (E7b). */
export interface AlbumReprocessProps {
  viewerUid: string | null;
  isAdmin: boolean;
  pending: Record<string, ReprocessPending>;
  errors: Record<string, string>;
  onReprocess: (photoId: string, presetId?: PresetId) => void;
}

/**
 * Seletor de filtro por foto (E7b): só aparece nas fotos que o viewer
 * pode reprocessar (própria ou admin) — `canReprocessPhoto`. Os 5 presets
 * fixos (preview CSS no grid; render final no servidor via callable). O
 * clique/teclado no seletor não propaga para nenhum wrapper (card/tile
 * não navegam, e o stopPropagation protege se um dia ganharem zoom).
 */
export function PhotoFilterControl({
  photoId,
  presetId,
  pending,
  error,
  onSelect,
}: {
  photoId: string;
  presetId: string;
  pending: ReprocessPending | undefined;
  error: string | null | undefined;
  onSelect: (photoId: string, presetId: PresetId) => void;
}) {
  const state = filterControlState(presetId, pending);
  const inputId = `filter-${photoId}`;

  return (
    <div className="photo-filter" aria-busy={state.disabled}>
      <label className="photo-filter-label" htmlFor={inputId}>
        <span className="sr-only">Filtro da foto</span>
        <select
          id={inputId}
          className="photo-filter-select"
          value={state.selected}
          disabled={state.disabled}
          onClick={(event) => event.stopPropagation()}
          onChange={(event) => {
            const next = event.target.value;
            if (isPresetId(next) && next !== state.selected) {
              onSelect(photoId, next);
            }
          }}
        >
          {PRESET_LIST.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
      </label>
      {state.busyText !== null && (
        <span className="photo-filter-busy" role="status">
          {state.busyText}
        </span>
      )}
      {error && (
        <span className="photo-filter-error" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}
