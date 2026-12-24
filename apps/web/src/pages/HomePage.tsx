import { type FormEvent, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { MAX_DISPLAY_NAME_LENGTH, validateDisplayName } from "../auth/name";

/**
 * Home: tela mínima de identidade (E1). Deslogado → Google ou só com o nome;
 * logado → "Olá, {nome}" com foto.
 */
export function HomePage() {
  const { state, error, signInWithGoogle, signInAnonymouslyWithName, signOut } = useAuth();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (state.status === "loading") {
    return (
      <main className="container">
        <h1>Camparty</h1>
        <p>Carregando…</p>
      </main>
    );
  }

  if (state.status === "authenticated") {
    const displayName = state.user.displayName ?? "convidado";
    return (
      <main className="container">
        <header className="identity-card">
          {state.user.photoURL ? (
            <img
              className="avatar"
              src={state.user.photoURL}
              alt={`Foto de ${displayName}`}
              referrerPolicy="no-referrer"
            />
          ) : (
            <span className="avatar avatar-initial" aria-hidden="true">
              {displayName.charAt(0).toUpperCase()}
            </span>
          )}
          <div className="identity-info">
            <p className="greeting">Olá, {displayName}</p>
            <p className="hint">
              {state.user.isAnonymous ? "entrou só com o nome" : "conta Google"}
            </p>
          </div>
          <button type="button" className="button button-ghost" onClick={() => void signOut()}>
            Sair
          </button>
        </header>
        <p className="hint">
          Em breve: entre pelo link do evento (formato <code>/e/nome-do-evento</code>) para ver o
          álbum.
        </p>
      </main>
    );
  }

  const onSubmitName = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateDisplayName(name);
    if (!validation.ok) {
      setNameError(validation.error);
      return;
    }
    setNameError(null);
    setSubmitting(true);
    void signInAnonymouslyWithName(validation.value).finally(() => setSubmitting(false));
  };

  return (
    <main className="container">
      <h1>Camparty</h1>
      <p>Álbum de fotos colaborativo do seu evento.</p>

      <button
        type="button"
        className="button button-primary"
        onClick={() => void signInWithGoogle()}
      >
        Entrar com Google
      </button>

      <p className="divider">ou</p>

      <form onSubmit={onSubmitName} noValidate>
        <label htmlFor="display-name">
          Entrar só com meu nome
          <input
            id="display-name"
            name="name"
            type="text"
            autoComplete="name"
            placeholder="Seu nome"
            value={name}
            maxLength={MAX_DISPLAY_NAME_LENGTH}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) {
                setNameError(null);
              }
            }}
            aria-invalid={nameError ? true : undefined}
          />
        </label>
        <button type="submit" className="button" disabled={submitting}>
          {submitting ? "Entrando…" : "Entrar"}
        </button>
        {nameError && (
          <p role="alert" className="error">
            {nameError}
          </p>
        )}
      </form>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </main>
  );
}
