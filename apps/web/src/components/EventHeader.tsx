import type { EventSummary } from "../events/eventEntry";
import { eventDateText } from "../events/eventEntry";
import { BrandMark } from "./BrandMark";

/**
 * Header do álbum (E6, §4 "UI do evento") — padrão perfil do Instagram:
 * avatar com anel gradiente CamParty + stats ao vivo (X fotos · Y fotógrafos
 * · data curta se houver) + nome e subtítulo do evento.
 */
export function EventHeader({ event }: { event: EventSummary }) {
  const date = eventDateText(event.eventDate);
  const shortDate = date ? date.split("/").slice(0, 2).join("/") : null;

  return (
    <header className="event-header">
      <div className="event-profile-row">
        <div className="event-avatar-ring" aria-hidden="true">
          <div className="event-avatar-inner">
            <BrandMark size={38} />
          </div>
        </div>
        <div className="event-stats-grid">
          <div className="event-stat">
            <span className="event-stat-value">{event.photoCount}</span>
            <span className="event-stat-label">{event.photoCount === 1 ? "foto" : "fotos"}</span>
          </div>
          <div className="event-stat">
            <span className="event-stat-value">{event.photographerCount}</span>
            <span className="event-stat-label">
              {event.photographerCount === 1 ? "fotógrafo" : "fotógrafos"}
            </span>
          </div>
          {shortDate && (
            <div className="event-stat">
              <span className="event-stat-value">{shortDate}</span>
              <span className="event-stat-label">a festa</span>
            </div>
          )}
        </div>
      </div>

      <div className="event-bio">
        <h1 className="event-name">{event.name}</h1>
        <p className="event-bio-sub">Álbum colaborativo ao vivo · cada foto, de um convidado</p>
      </div>
    </header>
  );
}
