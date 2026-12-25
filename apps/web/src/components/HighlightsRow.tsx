import type { PhotographerHighlight } from "../feed/highlights";
import { GridIcon } from "./Icons";

/**
 * Destaques por fotógrafo (E6, §4 "UI do evento"): chip "Todas" seguido
 * de círculos com a inicial do nome (cor determinística do uid), "Meu rolo"
 * primeiro. Clicar filtra o álbum por fotógrafo; clicar de novo desfaz.
 */
export function HighlightsRow({
  highlights,
  activeKey,
  onSelect,
  onClear,
}: {
  highlights: PhotographerHighlight[];
  activeKey: string | null;
  onSelect: (key: string) => void;
  onClear?: () => void;
}) {
  const allActive = activeKey === null;

  return (
    <nav className="highlights-row" aria-label="Destaques por fotógrafo">
      {onClear && (
        <button
          type="button"
          className={`highlight${allActive ? " highlight-active" : ""}`}
          aria-pressed={allActive}
          onClick={onClear}
        >
          <span className="highlight-ring">
            <span className="highlight-circle highlight-circle-all">
              <GridIcon size={22} />
            </span>
          </span>
          <span className="highlight-label">Todas</span>
        </button>
      )}
      {highlights.map((highlight) => {
        const active = highlight.key === activeKey;
        return (
          <button
            key={highlight.key}
            type="button"
            className={`highlight${active ? " highlight-active" : ""}`}
            aria-pressed={active}
            onClick={() => onSelect(highlight.key)}
          >
            <span className="highlight-ring">
              <span className="highlight-circle" style={{ backgroundColor: highlight.color }}>
                {highlight.initial}
              </span>
            </span>
            <span className="highlight-label">{highlight.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
