import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { BrandMark } from "../components/BrandMark";
import { ArrowRightIcon, CheckIcon, SparkleIcon } from "../components/Icons";
import { LoginCard } from "../components/LoginCard";
import { PrivacyLink } from "../components/PrivacyLink";
import { eventRoute } from "../events/eventEntry";
import { parseEventSlug } from "../lib/slug";

/** Campo para colar/abrir o link do evento (E3). */
function EnterByLinkForm() {
  const navigate = useNavigate();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const slug = parseEventSlug(value);
    const route = slug === null ? null : eventRoute(slug);
    if (slug === null || route === null) {
      setError("Cole o link completo do evento (ex.: https://camparty.web.app/e/festa-k3x9).");
      return;
    }
    setError(null);
    navigate(route);
  };

  return (
    <form className="link-form" onSubmit={onSubmit} noValidate>
      <label htmlFor="event-link">
        Tem o link da festa?
        <input
          id="event-link"
          name="event-link"
          type="text"
          inputMode="url"
          autoComplete="off"
          placeholder="camparty.web.app/e/festa-k3x9"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) {
              setError(null);
            }
          }}
          aria-invalid={error ? true : undefined}
        />
      </label>
      <button type="submit" className="button button-primary">
        Entrar na festa
        <ArrowRightIcon size={18} />
      </button>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </form>
  );
}

function IdentityCard({
  displayName,
  photoURL,
  isAnonymous,
}: {
  displayName: string;
  photoURL: string | null;
  isAnonymous: boolean;
}) {
  const { signOut } = useAuth();
  const initial = displayName.charAt(0).toUpperCase();

  return (
    <header className="identity-card">
      {photoURL ? (
        <img
          className="avatar"
          src={photoURL}
          alt={`Foto de ${displayName}`}
          referrerPolicy="no-referrer"
        />
      ) : (
        <span className="avatar avatar-initial" aria-hidden="true">
          {initial}
        </span>
      )}
      <div className="identity-info">
        <p className="greeting">Olá, {displayName}</p>
        <p className="hint">{isAnonymous ? "entrou só com o nome" : "conta Google"}</p>
      </div>
      <Link to="/perfil" className="button-ghost">
        Minhas festas
      </Link>
      <button type="button" className="button-ghost" onClick={() => void signOut()}>
        Sair
      </button>
    </header>
  );
}

/**
 * Home: entrar por link (E3) + tela de identidade (E1b).
 */
export function HomePage() {
  const { state } = useAuth();

  return (
    <main className="stage-night">
      <div className="stage-inner">
        <header className="stage-topbar">
          <span className="brand-lockup">
            <BrandMark size={30} />
            <span>CamParty</span>
          </span>
          <span className="stage-badge">
            <SparkleIcon size={12} />
            Álbum colaborativo
          </span>
        </header>

        <div className="stage-center">
          <h1 className="stage-title">
            Sua festa pelos olhos de cada <span className="title-highlight">convidado.</span>
          </h1>
          <p className="stage-subtitle">
            Câmera ao vivo com filtros de filme, upload da galeria e tudo reunido em tempo real.
          </p>

          <div className="stage-panel">
            <EnterByLinkForm />
          </div>

          <ul className="stage-perks" aria-label="Destaques do CamParty">
            <li>
              <CheckIcon size={15} />
              Sem aplicativo e sem limite de fotos
            </li>
            <li>
              <CheckIcon size={15} />
              Original guardado com qualidade total
            </li>
          </ul>

          {state.status === "loading" && (
            <p className="hint" style={{ textAlign: "center" }}>
              Carregando…
            </p>
          )}

          {state.status === "authenticated" && (
            <IdentityCard
              displayName={state.user.displayName ?? "convidado"}
              photoURL={state.user.photoURL}
              isAnonymous={state.user.isAnonymous}
            />
          )}

          {state.status === "unauthenticated" && (
            <div className="stage-panel">
              <LoginCard subheading="Entre com Google ou só com o seu nome." />
            </div>
          )}
        </div>

        <PrivacyLink />
      </div>
    </main>
  );
}
