import { VIEW_MODE_LABELS, VIEW_MODES, type ViewMode } from "../feed/viewMode";

/** Toggle Grade/Feed do álbum (E6) — segmented control mobile-first. */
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
      {VIEW_MODES.map((mode) => (
        <button
          key={mode}
          type="button"
          aria-pressed={mode === value}
          className={`view-toggle-option${mode === value ? " view-toggle-active" : ""}`}
          onClick={() => onChange(mode)}
        >
          {mode === "grid" ? "▦" : "☰"} {VIEW_MODE_LABELS[mode]}
        </button>
      ))}
    </fieldset>
  );
}
