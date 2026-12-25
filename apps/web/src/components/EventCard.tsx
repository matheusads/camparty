import type { ReactNode } from "react";
import { type AdminEvent, formatEventDate, inviteLink } from "../admin/adminPanel";

/**
 * Card de evento compartilhado entre a listagem do admin e a página
 * "Minhas festas" do usuário: nome, data de criação, bio (se houver),
 * stats globais e o link do convite. As ações são injetadas via `children`
 * (copiar/WhatsApp/editar/excluir no admin; "Abrir álbum" no perfil).
 */
export function EventCard({
  event,
  origin,
  children,
}: {
  event: AdminEvent;
  origin: string;
  children?: ReactNode;
}) {
  const link = inviteLink(origin, event.eventId);

  return (
    <article className="event-card">
      <header className="event-card-header">
        <h3>{event.name}</h3>
        <p className="hint">criado em {formatEventDate(event.createdAtMs)}</p>
      </header>
      {event.description && <p className="event-card-description">{event.description}</p>}
      <p className="stats">
        {event.photoCount} {event.photoCount === 1 ? "foto" : "fotos"} · {event.photographerCount}{" "}
        {event.photographerCount === 1 ? "fotógrafo" : "fotógrafos"}
      </p>
      <p className="copy-link">{link}</p>
      {children}
    </article>
  );
}
