import type { PhotographerHighlight } from "../feed/highlights";

/**
 * Destaques por fotógrafo (E6, §4 "UI do evento"): linha de círculos com
 * a inicial do nome (cor determinística do uid), "Meu rolo" primeiro.
 * Clicar filtra o álbum por fotógrafo; clicar de novo desfaz. Derivados
 * no cliente dos docs carregados — reage em tempo real junto com o feed.
 */
export function HighlightsRow({
  highlights,
  activeKey,
  onSelect,
}: {
  highlights: PhotographerHighlight[];
  activeKey: string | null;
  onSelect: (key: string) => void;
}) {
  return (
    <nav className="highlights-row" aria-label="Destaques por fotógrafo">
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
            <span
              className={`highlight-circle${active ? " highlight-circle-active" : ""}`}
              style={{ backgroundColor: highlight.color }}
            >
              {highlight.initial}
            </span>
            <span className="highlight-label">{highlight.label}</span>
          </button>
        );
      })}
    </nav>
  );
}
