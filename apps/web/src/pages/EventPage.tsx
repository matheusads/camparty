import { useMemo } from "react";
import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { LoginCard } from "../components/LoginCard";
import { PhotoGrid } from "../components/PhotoGrid";
import { QueueStatusWidget } from "../components/QueueStatusWidget";
import { UploadPanel } from "../components/UploadPanel";
import type { EventSummary } from "../events/eventEntry";
import { useEventEntry } from "../events/useEventEntry";
import { readyPhotosForGrid } from "../feed/feedPhotos";
import { useEventPhotos } from "../feed/useEventPhotos";
import { useUploadQueue } from "../upload/useUploadQueue";

/** Bloco amigável para link ruim — com caminho de volta. */
function LinkProblem({ title, message }: { title: string; message: string }) {
  return (
    <main className="container">
      <h1>{title}</h1>
      <p>{message}</p>
      <Link to="/" className="button button-primary">
        Voltar para a home
      </Link>
      <p className="hint">
        Se você achou que o link estava certo, peça ao organizador um novo convite.
      </p>
    </main>
  );
}

/**
 * Vista do membro (E4): upload da galeria + fila honesta + grid em tempo
 * real. Um único listener (compartilhado) alimenta o grid e o widget.
 */
function EventMemberView({ event }: { event: EventSummary }) {
  const { state: authState } = useAuth();
  const user = authState.status === "authenticated" ? authState.user : null;
  const { items, enqueue, retryFailed } = useUploadQueue();
  const { photos, error: feedError } = useEventPhotos(event.eventId, user?.uid ?? null);

  const myUid = user?.uid ?? null;
  const myRemotes = useMemo(
    () => (photos !== null && myUid !== null ? photos.filter((photo) => photo.uid === myUid) : []),
    [photos, myUid],
  );
  const gridPhotos = photos === null ? null : readyPhotosForGrid(photos);

  return (
    <main className="container">
      <header className="event-header">
        <p className="event-kicker">Você está na festa</p>
        <h1>{event.name}</h1>
        <p className="stats">
          {event.photoCount} {event.photoCount === 1 ? "foto" : "fotos"} · {event.photographerCount}{" "}
          {event.photographerCount === 1 ? "fotógrafo" : "fotógrafos"}
        </p>
      </header>

      {user && (
        <UploadPanel
          meta={{
            eventId: event.eventId,
            uid: user.uid,
            authorName: user.displayName ?? "Convidado",
          }}
          enqueue={enqueue}
        />
      )}

      <QueueStatusWidget
        items={items}
        myRemotes={myRemotes}
        onRetryFailed={() => void retryFailed()}
      />

      <section className="feed-section" aria-label="Fotos do evento">
        <h2>Fotos da festa</h2>
        {feedError && (
          <p role="alert" className="error">
            {feedError}
          </p>
        )}
        {gridPhotos === null ? (
          <p className="hint">Carregando fotos…</p>
        ) : (
          <PhotoGrid photos={gridPhotos} />
        )}
      </section>

      <p>
        <Link to="/">← Voltar para a home</Link>
      </p>
    </main>
  );
}

/**
 * Entrada por link (E3): resolve `/e/{slug}` → login (se preciso) →
 * membership (`events/{slug}/members/{uid}`) → página do evento (E4).
 */
export function EventPage() {
  const { slug } = useParams<{ slug: string }>();
  const { view, retry } = useEventEntry(slug);
  const { error: authError } = useAuth();

  switch (view.view) {
    case "invalid-slug":
      return (
        <LinkProblem
          title="Link inválido"
          message="O endereço deste evento não parece certo — confira o link recebido do organizador."
        />
      );
    case "not-found":
      return (
        <LinkProblem
          title="Festa não encontrada"
          message="Não achamos uma festa com este link. Ele pode estar errado ou a festa saiu do ar."
        />
      );
    case "loading":
      return (
        <main className="container">
          <h1>Camparty</h1>
          <p>Carregando…</p>
          {authError && (
            <p role="alert" className="error">
              {authError}
            </p>
          )}
        </main>
      );
    case "error":
      return (
        <main className="container">
          <h1>Camparty</h1>
          <p role="alert" className="error">
            Não foi possível carregar a festa agora.
          </p>
          <button type="button" className="button" onClick={retry}>
            Tentar de novo
          </button>
          <p>
            <Link to="/">← Voltar para a home</Link>
          </p>
        </main>
      );
    case "login-required":
      return (
        <main className="container">
          <header className="event-header">
            <p className="event-kicker">Você foi convidado(a) para</p>
            <h1>{view.event.name}</h1>
          </header>
          <LoginCard subheading="Entre para ver e mandar fotos da festa." />
        </main>
      );
    case "joining":
      return (
        <main className="container">
          <header className="event-header">
            <p className="event-kicker">Entrando na festa</p>
            <h1>{view.event.name}</h1>
          </header>
          <p className="hint">Só um instante…</p>
        </main>
      );
    case "join-failed":
      return (
        <main className="container">
          <header className="event-header">
            <p className="event-kicker">Você foi convidado(a) para</p>
            <h1>{view.event.name}</h1>
          </header>
          <p role="alert" className="error">
            Não foi possível entrar na festa agora.
          </p>
          <button type="button" className="button" onClick={retry}>
            Tentar de novo
          </button>
          <p>
            <Link to="/">← Voltar para a home</Link>
          </p>
        </main>
      );
    case "member":
      return <EventMemberView event={view.event} />;
  }
}
