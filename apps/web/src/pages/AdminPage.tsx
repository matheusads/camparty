import { type FormEvent, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  type AdminEvent,
  type AdminEventsState,
  deriveAdminView,
  eventUpdateData,
  inviteLink,
  MAX_EVENT_DESCRIPTION_LENGTH,
  MAX_EVENT_NAME_LENGTH,
  validateEventDescription,
  validateEventName,
  whatsappMessage,
  whatsappShareUrl,
} from "../admin/adminPanel";
import { createEvent } from "../admin/createEvent";
import { softDeleteEvent, updateEventDetails } from "../admin/updateEvent";
import { useAdminAccess } from "../admin/useAdminAccess";
import { useAdminEvents } from "../admin/useAdminEvents";
import { useAuth } from "../auth/AuthContext";
import { BrandMark } from "../components/BrandMark";
import { EventCard } from "../components/EventCard";
import { ArrowLeftIcon } from "../components/Icons";
import { LoginCard } from "../components/LoginCard";
import { copyToClipboard } from "../lib/clipboard";
import { generateEventSlug, randomSlugSuffix } from "../lib/slug";

/** Copiar link com feedback ("Copiado ✓") por 2s. */
function CopyLinkButton({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) {
      return;
    }
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  return (
    <button
      type="button"
      className="button"
      onClick={() => {
        void copyToClipboard(link).then((ok) => {
          if (ok) {
            setCopied(true);
          }
        });
      }}
    >
      {copied ? "Copiado ✓" : "Copiar link"}
    </button>
  );
}

/**
 * Card de um evento no painel admin: card compartilhado + ações do admin —
 * copiar, WhatsApp, **editar nome/bio** (o link/slug nunca muda) e
 * **excluir (soft delete)** com confirmação explícita.
 */
function AdminEventCard({
  event,
  origin,
  onChanged,
}: {
  event: AdminEvent;
  origin: string;
  onChanged: () => void;
}) {
  const link = inviteLink(origin, event.eventId);
  const shareUrl = whatsappShareUrl(whatsappMessage(event.name, link));

  const [editing, setEditing] = useState(false);
  const [draftName, setDraftName] = useState(event.name);
  const [draftDescription, setDraftDescription] = useState(event.description ?? "");
  const [editError, setEditError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const startEdit = () => {
    setDraftName(event.name);
    setDraftDescription(event.description ?? "");
    setEditError(null);
    setConfirmingDelete(false);
    setEditing(true);
  };

  const submitEdit = (formEvent: FormEvent<HTMLFormElement>) => {
    formEvent.preventDefault();
    if (saving) {
      return;
    }
    const nameValidation = validateEventName(draftName);
    if (!nameValidation.ok) {
      setEditError(nameValidation.error);
      return;
    }
    const descriptionValidation = validateEventDescription(draftDescription);
    if (!descriptionValidation.ok) {
      setEditError(descriptionValidation.error);
      return;
    }
    setEditError(null);
    setSaving(true);
    updateEventDetails(
      event.eventId,
      eventUpdateData(nameValidation.value, descriptionValidation.value),
    )
      .then(() => {
        setEditing(false);
        onChanged();
      })
      .catch(() => {
        setEditError("Não foi possível salvar agora. Tente de novo.");
      })
      .finally(() => setSaving(false));
  };

  const confirmDelete = () => {
    if (deleting) {
      return;
    }
    setDeleting(true);
    setActionError(null);
    softDeleteEvent(event.eventId)
      .then(() => onChanged())
      .catch(() => {
        setActionError("Não foi possível excluir agora. Tente de novo.");
        setDeleting(false);
      });
  };

  if (editing) {
    return (
      <EventCard event={event} origin={origin}>
        <form className="event-edit-form" onSubmit={submitEdit} noValidate>
          <label htmlFor={`edit-name-${event.eventId}`}>
            Nome da festa
            <input
              id={`edit-name-${event.eventId}`}
              name="edit-name"
              type="text"
              autoComplete="off"
              value={draftName}
              maxLength={MAX_EVENT_NAME_LENGTH}
              onChange={(e) => setDraftName(e.target.value)}
            />
          </label>
          <label htmlFor={`edit-description-${event.eventId}`}>
            Descrição <span className="hint">(opcional)</span>
            <textarea
              id={`edit-description-${event.eventId}`}
              name="edit-description"
              rows={2}
              autoComplete="off"
              value={draftDescription}
              maxLength={MAX_EVENT_DESCRIPTION_LENGTH}
              onChange={(e) => setDraftDescription(e.target.value)}
              aria-describedby={`edit-description-hint-${event.eventId}`}
            />
          </label>
          <p id={`edit-description-hint-${event.eventId}`} className="field-hint hint">
            O link da festa não muda — só o nome e a bio no topo do álbum.
          </p>
          {editError && (
            <p role="alert" className="error">
              {editError}
            </p>
          )}
          <div className="button-row">
            <button type="submit" className="button button-primary" disabled={saving}>
              {saving ? "Salvando…" : "Salvar"}
            </button>
            <button
              type="button"
              className="button button-subtle"
              disabled={saving}
              onClick={() => setEditing(false)}
            >
              Cancelar
            </button>
          </div>
        </form>
      </EventCard>
    );
  }

  if (confirmingDelete) {
    return (
      <EventCard event={event} origin={origin}>
        <p role="alert" className="error">
          Excluir “{event.name}”?
        </p>
        <p className="hint">
          A festa some do app e o link deixa de abrir o álbum. As fotos continuam guardadas (soft
          delete) e o endereço fica reservado para sempre.
        </p>
        <div className="button-row">
          <button
            type="button"
            className="button button-danger"
            disabled={deleting}
            onClick={confirmDelete}
          >
            {deleting ? "Excluindo…" : "Excluir festa"}
          </button>
          <button
            type="button"
            className="button button-subtle"
            disabled={deleting}
            onClick={() => setConfirmingDelete(false)}
          >
            Cancelar
          </button>
        </div>
        {actionError && (
          <p role="alert" className="error">
            {actionError}
          </p>
        )}
      </EventCard>
    );
  }

  return (
    <EventCard event={event} origin={origin}>
      <div className="button-row">
        <CopyLinkButton link={link} />
        <a
          className="button button-whatsapp"
          href={shareUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          Mandar no WhatsApp
        </a>
        <button
          type="button"
          className="button button-subtle"
          onClick={() => {
            setActionError(null);
            startEdit();
          }}
        >
          Editar
        </button>
        <button
          type="button"
          className="button button-subtle"
          onClick={() => {
            setActionError(null);
            setEditing(false);
            setConfirmingDelete(true);
          }}
        >
          Excluir
        </button>
      </div>
      {actionError && (
        <p role="alert" className="error">
          {actionError}
        </p>
      )}
    </EventCard>
  );
}

/** Form de criação: nome → preview ao vivo do link → doc events/{slug}. */
function CreateEventForm({
  createdBy,
  origin,
  onCreated,
}: {
  createdBy: string;
  origin: string;
  onCreated: () => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  // Sufixo estável enquanto o nome é digitado — só regenera em colisão
  // (o slug vencedor volta no onCreated/success) ou ao resetar o form.
  const [suffix, setSuffix] = useState(() => randomSlugSuffix());
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [createdSlug, setCreatedSlug] = useState<string | null>(null);

  const preview = inviteLink(origin, generateEventSlug(name, suffix));
  const showPreview = name.trim().length > 0;

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting) {
      return;
    }
    const validation = validateEventName(name);
    if (!validation.ok) {
      setError(validation.error);
      return;
    }
    const descriptionValidation = validateEventDescription(description);
    if (!descriptionValidation.ok) {
      setError(descriptionValidation.error);
      return;
    }
    setError(null);
    setSubmitting(true);
    // Primeira tentativa = o slug do preview (o link que o admin está vendo);
    // colisão → createEvent regenera o sufixo e tenta de novo.
    createEvent(
      validation.value,
      createdBy,
      generateEventSlug(validation.value, suffix),
      descriptionValidation.value,
    )
      .then((slug) => {
        // Sucesso: mostra o link criado, reseta o form para o próximo evento
        // (o slug pode ter sufixo novo se houve colisão — o vencedor é este).
        setCreatedSlug(slug);
        setName("");
        setDescription("");
        setSuffix(randomSlugSuffix());
        onCreated();
      })
      .catch(() => {
        setError("Não foi possível criar o evento agora. Tente de novo.");
      })
      .finally(() => setSubmitting(false));
  };

  return (
    <form className="create-event-form" onSubmit={onSubmit} noValidate>
      <label htmlFor="event-name">
        Novo evento
        <input
          id="event-name"
          name="event-name"
          type="text"
          autoComplete="off"
          placeholder="Ex.: Casamento da Julia e Pedro"
          value={name}
          maxLength={MAX_EVENT_NAME_LENGTH}
          onChange={(e) => {
            setName(e.target.value);
            if (error) {
              setError(null);
            }
            if (createdSlug) {
              setCreatedSlug(null);
            }
          }}
          aria-invalid={error ? true : undefined}
        />
      </label>

      <label htmlFor="event-description">
        Descrição <span className="hint">(opcional)</span>
        <textarea
          id="event-description"
          name="event-description"
          rows={2}
          autoComplete="off"
          placeholder="Ex.: Nosso grande dia · 08/01/2027 · Espaço Jardim"
          value={description}
          maxLength={MAX_EVENT_DESCRIPTION_LENGTH}
          onChange={(e) => {
            setDescription(e.target.value);
            if (error) {
              setError(null);
            }
            if (createdSlug) {
              setCreatedSlug(null);
            }
          }}
          aria-describedby="event-description-hint"
        />
      </label>
      <p id="event-description-hint" className="field-hint hint">
        Aparece como a bio no topo do álbum — até {MAX_EVENT_DESCRIPTION_LENGTH} caracteres.
      </p>

      {showPreview && (
        <p className="slug-preview">
          Link do convite: <code>{preview}</code>
        </p>
      )}
      {!showPreview && !createdSlug && (
        <p className="slug-preview hint">O link do convite é gerado sozinho a partir do nome.</p>
      )}

      <button type="submit" className="button button-primary" disabled={submitting}>
        {submitting ? "Criando…" : "Criar evento"}
      </button>

      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}

      {createdSlug && (
        <p role="status" className="success">
          <span>✓ Evento criado! Link do convite:</span>
          <span className="copy-link">{inviteLink(origin, createdSlug)}</span>
          <CopyLinkButton link={inviteLink(origin, createdSlug)} />
        </p>
      )}
    </form>
  );
}

/** Listagem de eventos do admin (rules v3: list só admin). */
function EventsList({
  state,
  origin,
  onRetry,
}: {
  state: AdminEventsState;
  origin: string;
  onRetry: () => void;
}) {
  switch (state.status) {
    case "loading":
      return <p className="hint">Carregando eventos…</p>;
    case "error":
      return (
        <>
          <p role="alert" className="error">
            Não foi possível carregar a lista de eventos.
          </p>
          <button type="button" className="button" onClick={onRetry}>
            Tentar de novo
          </button>
        </>
      );
    case "ready":
      if (state.events.length === 0) {
        return <p className="hint">Nenhum evento ainda — crie o primeiro acima.</p>;
      }
      return (
        <>
          {state.events.map((event) => (
            <AdminEventCard key={event.eventId} event={event} origin={origin} onChanged={onRetry} />
          ))}
        </>
      );
  }
}

/** Painel em si — só chega aqui quem passou pelo gate (claim admin). */
function AdminPanel() {
  const origin = window.location.origin;
  const { state, signOut } = useAuth();
  const { state: eventsState, reload } = useAdminEvents();

  return (
    <main className="album-shell">
      <div className="album-topbar">
        <Link to="/" className="brand-lockup">
          <BrandMark size={26} />
          <span>CamParty</span>
        </Link>
        <button type="button" className="button-ghost" onClick={() => void signOut()}>
          Sair
        </button>
      </div>

      <header className="admin-header">
        <div>
          <p className="admin-kicker">Painel dos organizadores</p>
          <h1>Eventos</h1>
        </div>
      </header>

      {state.status === "authenticated" && (
        <CreateEventForm createdBy={state.user.uid} origin={origin} onCreated={reload} />
      )}

      <EventsList state={eventsState} origin={origin} onRetry={reload} />

      <div className="album-body" style={{ marginTop: "1rem" }}>
        <Link to="/" className="button-ghost">
          <ArrowLeftIcon size={16} />
          Voltar para a home
        </Link>
      </div>
    </main>
  );
}

/**
 * Rota `/admin` (E2b): gate pelo custom claim `admin` do ID token.
 * Deslogado → login (LoginCard); logado sem claim → tela explicando;
 * admin → criar evento + listagem com link (copiar / WhatsApp).
 */
export function AdminPage() {
  const { state } = useAuth();
  const { claim, refresh } = useAdminAccess();

  const authStatus =
    state.status === "authenticated"
      ? ("signed-in" as const)
      : state.status === "unauthenticated"
        ? ("signed-out" as const)
        : ("loading" as const);

  switch (deriveAdminView(authStatus, claim).view) {
    case "loading":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={48} />
              </div>
              <p className="hint" style={{ textAlign: "center" }}>
                Carregando…
              </p>
            </div>
          </div>
        </main>
      );
    case "login":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={52} />
              </div>
              <p className="stage-kicker">Área dos organizadores</p>
              <h1 className="stage-title stage-title-center">CamParty</h1>
              <p className="stage-subtitle stage-subtitle-center">
                Entre com a conta Google dos organizadores para criar eventos e gerar os links de
                convite.
              </p>
              <div className="stage-panel">
                <LoginCard />
              </div>
              <Link to="/" className="stage-back-link">
                <ArrowLeftIcon size={16} />
                Voltar para a home
              </Link>
            </div>
          </div>
        </main>
      );
    case "denied":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={48} />
              </div>
              <p className="stage-kicker">Acesso restrito</p>
              <h1 className="stage-title stage-title-center">Área restrita</h1>
              <p className="stage-subtitle stage-subtitle-center">
                Este painel é só para os organizadores do evento (os noivos).
              </p>
              <div className="stage-panel">
                <p className="hint" style={{ marginTop: 0 }}>
                  Se você deveria ter acesso, peça a eles para liberar o seu e-mail e entre de novo
                  com a conta Google — o acesso vale a partir do próximo login.
                </p>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => void refresh()}
                >
                  Verificar acesso de novo
                </button>
              </div>
              <Link to="/" className="stage-back-link">
                <ArrowLeftIcon size={16} />
                Voltar para a home
              </Link>
            </div>
          </div>
        </main>
      );
    case "panel":
      return <AdminPanel />;
  }
}
