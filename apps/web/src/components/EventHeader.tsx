import type { EventSummary } from "../events/eventEntry";
import { eventDateText } from "../events/eventEntry";

/**
 * Header do álbum (E6, §4 "UI do evento") — padrão perfil do Instagram:
 * nome do evento, data (se houver) e stats (X fotos · Y fotógrafos) que
 * atualizam em tempo real (useEventLive → onSnapshot no doc do evento;
 * a Function mantém os contadores exatos na transição →ready).
 */
export function EventHeader({ event }: { event: EventSummary }) {
  const date = eventDateText(event.eventDate);
  return (
    <header className="event-header">
      <p className="event-kicker">Você está na festa</p>
      <h1>{event.name}</h1>
      {date && <p className="event-date">{date}</p>}
      <p className="stats">
        {event.photoCount} {event.photoCount === 1 ? "foto" : "fotos"} · {event.photographerCount}{" "}
        {event.photographerCount === 1 ? "fotógrafo" : "fotógrafos"}
      </p>
    </header>
  );
}
