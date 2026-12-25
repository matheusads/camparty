import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { BrandMark } from "../components/BrandMark";
import { EventCard } from "../components/EventCard";
import { ArrowLeftIcon } from "../components/Icons";
import { LoginCard } from "../components/LoginCard";
import { PrivacyLink } from "../components/PrivacyLink";
import { useMyEvents } from "../profile/useMyEvents";

/**
 * Perfil do usuário (`/perfil`): "Minhas festas" — os eventos em que o
 * usuário já mandou fotos, reaproveitando o card da listagem do admin
 * (com "Abrir álbum" no lugar das ações de admin).
 */
export function ProfilePage() {
  const { state } = useAuth();
  const uid = state.status === "authenticated" ? state.user.uid : null;
  const displayName =
    state.status === "authenticated" ? (state.user.displayName ?? "convidado") : null;
  const { state: eventsState, reload } = useMyEvents(uid);
  const origin = window.location.origin;

  if (state.status === "loading") {
    return (
      <main className="stage-night">
        <div className="stage-inner">
          <div className="stage-center">
            <div className="stage-hero-mark">
              <BrandMark size={52} />
            </div>
            <p className="stage-kicker">CamParty</p>
            <p className="hint" style={{ textAlign: "center" }}>
              Carregando…
            </p>
          </div>
        </div>
      </main>
    );
  }

  if (state.status === "unauthenticated") {
    return (
      <main className="stage-night">
        <div className="stage-inner">
          <div className="stage-center">
            <div className="stage-hero-mark">
              <BrandMark size={52} />
            </div>
            <p className="stage-kicker">Seu perfil</p>
            <h1 className="stage-title stage-title-center">Minhas festas</h1>
            <p className="stage-subtitle stage-subtitle-center">
              Entre para rever as festas em que você já mandou fotos.
            </p>
            <div className="stage-panel">
              <LoginCard />
            </div>
            <Link to="/" className="stage-back-link">
              <ArrowLeftIcon size={16} />
              Voltar para a home
            </Link>
          </div>
          <PrivacyLink />
        </div>
      </main>
    );
  }

  return (
    <main className="album-shell">
      <div className="album-topbar">
        <Link to="/" className="brand-lockup">
          <BrandMark size={26} />
          <span>CamParty</span>
        </Link>
        <Link to="/" className="button-ghost">
          <ArrowLeftIcon size={16} />
          <span>Início</span>
        </Link>
      </div>

      <header className="admin-header">
        <div>
          <p className="admin-kicker">Seu perfil</p>
          <h1>Minhas festas</h1>
        </div>
      </header>
      <p className="hint" style={{ margin: "0 var(--album-pad)" }}>
        As festas em que {displayName} já mandou fotos.
      </p>

      {eventsState.status === "loading" && (
        <p className="hint" style={{ margin: "1rem var(--album-pad)" }}>
          Carregando suas festas…
        </p>
      )}

      {eventsState.status === "error" && (
        <div className="album-body">
          <p role="alert" className="error">
            Não foi possível carregar suas festas agora.
          </p>
          <div className="button-row">
            <button type="button" className="button button-primary" onClick={reload}>
              Tentar de novo
            </button>
          </div>
        </div>
      )}

      {eventsState.status === "ready" && eventsState.events.length === 0 && (
        <div className="album-body">
          <p className="hint">
            Você ainda não mandou fotos em nenhuma festa. Abra o link de um convite e mande sua
            primeira foto — ela aparece aqui.
          </p>
          <div className="button-row">
            <Link to="/" className="button button-primary">
              Abrir uma festa pelo link
            </Link>
          </div>
        </div>
      )}

      {eventsState.status === "ready" &&
        eventsState.events.map(({ event, myPhotoCount }) => (
          <EventCard key={event.eventId} event={event} origin={origin}>
            <p className="hint my-photo-count">
              Você mandou {myPhotoCount} {myPhotoCount === 1 ? "foto" : "fotos"} nessa festa
            </p>
            <div className="button-row">
              <Link to={`/e/${event.eventId}`} className="button button-primary">
                Abrir álbum
              </Link>
            </div>
          </EventCard>
        ))}

      <div className="album-body" style={{ marginTop: "1rem" }}>
        <PrivacyLink />
      </div>
    </main>
  );
}
