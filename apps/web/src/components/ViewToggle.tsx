import { VIEW_MODE_LABELS, VIEW_MODES, type ViewMode } from "../feed/viewMode";
import { FeedIcon, GridIcon } from "./Icons";

/** Abas Grade/Feed do álbum (E6) — 50/50 edge-to-edge com indicador inferior. */
export function ViewToggle({
  value,
  onChange,
}: {
  value: ViewMode;
  onChange: (mode: ViewMode) => void;
}) {
  return (
    <fieldset className="view-toggle">
      <legend className="sr-only">Modo de visualização</legend>
      {VIEW_MODES.map((mode) => {
        const active = mode === value;
        return (
          <button
            key={mode}
            type="button"
            aria-pressed={active}
            className={`view-toggle-option${active ? " view-toggle-active" : ""}`}
            onClick={() => onChange(mode)}
          >
            {mode === "grid" ? <GridIcon size={17} /> : <FeedIcon size={17} />}
            <span>{VIEW_MODE_LABELS[mode]}</span>
          </button>
        );
      })}
    </fieldset>
  );
}
