import { type FormEvent, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { MAX_DISPLAY_NAME_LENGTH, validateDisplayName } from "../auth/name";

/**
 * Card de login reusado na home e na entrada por link (/e/:slug):
 * Google (redirect) ou anônimo com nome (AGENTS.md §4).
 */
export function LoginCard({ heading, subheading }: { heading?: string; subheading?: string }) {
  const { signInWithGoogle, signInAnonymouslyWithName, error } = useAuth();
  const [name, setName] = useState("");
  const [nameError, setNameError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    <section className="login-card">
      {heading && <h2>{heading}</h2>}
      {subheading && <p>{subheading}</p>}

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
    </section>
  );
}
