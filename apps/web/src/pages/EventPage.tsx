import { Link, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { LoginCard } from "../components/LoginCard";
import { useEventEntry } from "../events/useEventEntry";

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
 * Entrada por link (E3): resolve `/e/{slug}` → login (se preciso) →
 * membership (`events/{slug}/members/{uid}`) → página mínima do evento.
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
      return (
        <main className="container">
          <header className="event-header">
            <p className="event-kicker">Você está na festa</p>
            <h1>{view.event.name}</h1>
            <p className="stats">
              {view.event.photoCount} {view.event.photoCount === 1 ? "foto" : "fotos"} ·{" "}
              {view.event.photographerCount}{" "}
              {view.event.photographerCount === 1 ? "fotógrafo" : "fotógrafos"}
            </p>
          </header>
          <p className="hint">
            O feed de fotos aparece aqui — em tempo real, conforme os convidados enviarem (E4–E6).
          </p>
          <p>
            <Link to="/">← Voltar para a home</Link>
          </p>
        </main>
      );
  }
}
