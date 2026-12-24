import { type FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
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
          placeholder="https://camparty.web.app/e/festa-k3x9"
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
      <button type="submit" className="button">
        Entrar na festa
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
      <button type="button" className="button button-ghost" onClick={() => void signOut()}>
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
    <main className="container">
      <h1>CamParty</h1>
      <p>Álbum de fotos colaborativo do seu evento.</p>

      <EnterByLinkForm />

      {state.status === "loading" && <p className="hint">Carregando…</p>}

      {state.status === "authenticated" && (
        <IdentityCard
          displayName={state.user.displayName ?? "convidado"}
          photoURL={state.user.photoURL}
          isAnonymous={state.user.isAnonymous}
        />
      )}

      {state.status === "unauthenticated" && (
        <>
          <p className="divider">ou entre para começar</p>
          <LoginCard subheading="Entre com Google ou só com o seu nome." />
        </>
      )}

      <PrivacyLink />
    </main>
  );
}
