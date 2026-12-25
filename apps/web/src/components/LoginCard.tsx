import { type FormEvent, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { MAX_DISPLAY_NAME_LENGTH, validateDisplayName } from "../auth/name";
import { ArrowRightIcon, GoogleIcon } from "./Icons";

/**
 * Card de login reusado na home e na entrada por link (/e/:slug):
 * Google (redirect) ou anônimo com nome (AGENTS.md §4).
 */
export function LoginCard({
  heading,
  subheading,
  nameFirst = false,
}: {
  heading?: string;
  subheading?: string;
  nameFirst?: boolean;
}) {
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

  const googleButton = (
    <button type="button" className="button button-google" onClick={() => void signInWithGoogle()}>
      <GoogleIcon size={18} />
      Entrar com Google
    </button>
  );

  const nameForm = (
    <form onSubmit={onSubmitName} noValidate>
      <label htmlFor="display-name">
        <span className={nameFirst ? "sr-only" : undefined}>Entrar só com meu nome</span>
        <input
          id="display-name"
          name="name"
          type="text"
          autoComplete="name"
          placeholder="Seu nome (aparece no álbum)"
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
      <button
        type="submit"
        className={`button ${nameFirst ? "button-primary" : "button-subtle"}`}
        disabled={submitting}
      >
        {submitting ? "Entrando…" : "Entrar"}
        {nameFirst && !submitting && <ArrowRightIcon size={18} />}
      </button>
      {nameError && (
        <p role="alert" className="error">
          {nameError}
        </p>
      )}
    </form>
  );

  return (
    <section className="login-card">
      {heading && <h2>{heading}</h2>}
      {subheading && <p className="login-card-sub">{subheading}</p>}

      {nameFirst ? (
        <>
          {nameForm}
          <p className="divider">ou</p>
          {googleButton}
        </>
      ) : (
        <>
          {googleButton}
          <p className="divider">ou</p>
          {nameForm}
        </>
      )}

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
    </section>
  );
}
