import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAdminAccess } from "../admin/useAdminAccess";
import { useAuth } from "../auth/AuthContext";
import { AdminFailuresSection } from "../components/AdminFailuresSection";
import { EventHeader } from "../components/EventHeader";
import { HighlightsRow } from "../components/HighlightsRow";
import { LiveCamera } from "../components/LiveCamera";
import { LoginCard } from "../components/LoginCard";
import { PhotoFeed } from "../components/PhotoFeed";
import { PhotoGrid } from "../components/PhotoGrid";
import { PrivacyLink } from "../components/PrivacyLink";
import { QueueStatusWidget } from "../components/QueueStatusWidget";
import { UploadPanel } from "../components/UploadPanel";
import { ViewToggle } from "../components/ViewToggle";
import type { EventSummary } from "../events/eventEntry";
import { useEventEntry } from "../events/useEventEntry";
import { readyPhotosForGrid } from "../feed/feedPhotos";
import { highlightsFor, MY_ROLL_KEY, photosByAuthor, uidForHighlightKey } from "../feed/highlights";
import { useEventLive } from "../feed/useEventLive";
import { useEventPhotos } from "../feed/useEventPhotos";
import { useReprocessPhoto } from "../feed/useReprocessPhoto";
import { loadViewMode, saveViewMode, type ViewMode } from "../feed/viewMode";
import { DEFAULT_PRESET_ID, type PresetId } from "../presets";
import { failedPhotosForAuthor } from "../reprocess/reprocess";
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

/** Toast curto pós-captura (estilo flashei — "guardado no filme"). */
function useToast(): { toast: string | null; showToast: (message: string) => void } {
  const [toast, setToast] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (timer.current !== null) {
        clearTimeout(timer.current);
      }
    };
  }, []);
  const showToast = (message: string) => {
    setToast(message);
    if (timer.current !== null) {
      clearTimeout(timer.current);
    }
    timer.current = setTimeout(() => setToast(null), 2600);
  };
  return { toast, showToast };
}

/**
 * Vista do membro (E6): álbum tipo perfil do Instagram — header ao vivo
 * (stats), destaques por fotógrafo ("Meu rolo" primeiro), toggle
 * Grade/Feed, câmera ao vivo com preset no preview + upload da galeria.
 * Um único listener (E4) alimenta tudo; a fila honesta segue visível.
 */
function EventMemberView({ event }: { event: EventSummary }) {
  const { state: authState } = useAuth();
  const user = authState.status === "authenticated" ? authState.user : null;
  const { items, enqueue, retryFailed } = useUploadQueue();
  const { photos, error: feedError } = useEventPhotos(event.eventId, user?.uid ?? null);
  const liveEvent = useEventLive(event.eventId, event);
  const { claim } = useAdminAccess();
  const isAdmin = claim === "admin";
  const { pending: reprocessPending, errors: reprocessErrors, reprocess } = useReprocessPhoto();

  const [viewMode, setViewMode] = useState<ViewMode>(() => loadViewMode(localStorage));
  const [presetId, setPresetId] = useState<PresetId>(DEFAULT_PRESET_ID);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [activeHighlightKey, setActiveHighlightKey] = useState<string | null>(null);
  const { toast, showToast } = useToast();

  const myUid = user?.uid ?? null;
  const myRemotes = useMemo(
    () => (photos !== null && myUid !== null ? photos.filter((photo) => photo.uid === myUid) : []),
    [photos, myUid],
  );
  const myFailedIds = useMemo(
    () => new Set(failedPhotosForAuthor(photos ?? [], myUid).map((photo) => photo.photoId)),
    [photos, myUid],
  );
  const gridPhotos = photos === null ? null : readyPhotosForGrid(photos);

  const highlights = useMemo(
    () => highlightsFor(gridPhotos ?? [], myUid, user?.displayName ?? null),
    [gridPhotos, myUid, user?.displayName],
  );
  const activeUid = useMemo(
    () => uidForHighlightKey(highlights, activeHighlightKey),
    [highlights, activeHighlightKey],
  );
  const albumPhotos = useMemo(
    () => (gridPhotos === null ? null : photosByAuthor(gridPhotos, activeUid)),
    [gridPhotos, activeUid],
  );

  const changeViewMode = (mode: ViewMode) => {
    setViewMode(mode);
    saveViewMode(localStorage, mode);
  };

  const onSelectHighlight = (key: string) => {
    // clicar de novo no destaque ativo desfaz o filtro (§4)
    setActiveHighlightKey((current) => (current === key ? null : key));
  };

  // E7b: callable reprocessPhoto — troca de filtro (autor/admin) e retry
  // de falhas (sem presetId = preset atual). A UI atualiza via listener.
  const onReprocess = (photoId: string, presetId?: PresetId) => {
    void reprocess(photoId, presetId);
  };
  const albumReprocess = {
    viewerUid: myUid,
    isAdmin,
    pending: reprocessPending,
    errors: reprocessErrors,
    onReprocess,
  };

  const enqueueMeta = user
    ? {
        eventId: event.eventId,
        uid: user.uid,
        authorName: user.displayName ?? "Convidado",
      }
    : null;

  const captureWithCamera = (file: File) => {
    if (enqueueMeta === null) {
      return;
    }
    void enqueue([file], { ...enqueueMeta, source: "camera", presetId });
    showToast("📸 Guardada! Subindo para a festa…");
  };

  const activeHighlight = highlights.find((highlight) => highlight.key === activeHighlightKey);
  const emptyHint =
    activeHighlightKey === MY_ROLL_KEY
      ? "Suas fotos prontas aparecem aqui — tire a primeira! 📷"
      : activeHighlight
        ? `Ainda sem fotos prontas de ${activeHighlight.label}.`
        : undefined;

  return (
    <main className="container">
      <EventHeader event={liveEvent} />

      <div className="action-bar">
        <button
          type="button"
          className="button button-primary camera-button"
          onClick={() => setCameraOpen((open) => !open)}
        >
          📷 {cameraOpen ? "Fechar câmera" : "Tirar foto"}
        </button>
        <ViewToggle value={viewMode} onChange={changeViewMode} />
      </div>

      {cameraOpen && enqueueMeta && (
        <LiveCamera
          presetId={presetId}
          onPresetChange={setPresetId}
          onCapture={captureWithCamera}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {enqueueMeta && (
        <UploadPanel
          meta={enqueueMeta}
          presetId={presetId}
          onPresetChange={setPresetId}
          enqueue={enqueue}
        />
      )}

      <QueueStatusWidget
        items={items}
        myRemotes={myRemotes}
        canReprocessIds={myFailedIds}
        reprocessPending={reprocessPending}
        reprocessErrors={reprocessErrors}
        onRetryFailed={() => void retryFailed()}
        onReprocessFailed={(photoId) => void reprocess(photoId)}
      />

      {isAdmin && (
        <AdminFailuresSection
          eventId={event.eventId}
          isAdmin={isAdmin}
          pending={reprocessPending}
          errors={reprocessErrors}
          onRetry={(photoId) => void reprocess(photoId)}
        />
      )}

      <HighlightsRow
        highlights={highlights}
        activeKey={activeHighlightKey}
        onSelect={onSelectHighlight}
      />

      <section className="feed-section" aria-label="Fotos do evento">
        {activeHighlight && (
          <h2 className="feed-filter-title">
            {activeHighlight.label}
            <button
              type="button"
              className="button-ghost"
              onClick={() => setActiveHighlightKey(null)}
            >
              ver todas
            </button>
          </h2>
        )}
        {feedError && (
          <p role="alert" className="error">
            {feedError}
          </p>
        )}
        {albumPhotos === null ? (
          <p className="hint">Carregando fotos…</p>
        ) : viewMode === "grid" ? (
          <PhotoGrid photos={albumPhotos} emptyHint={emptyHint} reprocess={albumReprocess} />
        ) : (
          <PhotoFeed photos={albumPhotos} emptyHint={emptyHint} reprocess={albumReprocess} />
        )}
      </section>

      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}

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
          <h1>CamParty</h1>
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
          <h1>CamParty</h1>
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
          <PrivacyLink />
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
