import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useAdminAccess } from "../admin/useAdminAccess";
import { useAuth } from "../auth/AuthContext";
import { AdminFailuresSection } from "../components/AdminFailuresSection";
import { BrandMark } from "../components/BrandMark";
import { EventHeader } from "../components/EventHeader";
import { HighlightsRow } from "../components/HighlightsRow";
import { ArrowLeftIcon, CameraIcon, FilmIcon, SparkleIcon } from "../components/Icons";
import { LiveCamera } from "../components/LiveCamera";
import { LoginCard } from "../components/LoginCard";
import { PhotoEditor } from "../components/PhotoEditor";
import { PhotoFeed } from "../components/PhotoFeed";
import { PhotoGrid } from "../components/PhotoGrid";
import { PrivacyLink } from "../components/PrivacyLink";
import { QueueStatusWidget } from "../components/QueueStatusWidget";
import { GalleryUploadButton, UploadPanel } from "../components/UploadPanel";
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
import type { EnqueueResult } from "../upload/uploadQueue";
import { useUploadQueue } from "../upload/useUploadQueue";

/** Bloco amigável para link ruim — com caminho de volta. */
function LinkProblem({ title, message }: { title: string; message: string }) {
  return (
    <main className="stage-night">
      <div className="stage-inner">
        <div className="stage-center">
          <div className="stage-hero-mark">
            <BrandMark size={52} />
          </div>
          <p className="stage-kicker">CamParty</p>
          <h1 className="stage-title stage-title-center">{title}</h1>
          <p className="stage-subtitle stage-subtitle-center">{message}</p>
          <div className="stage-panel">
            <Link to="/" className="button button-primary">
              <ArrowLeftIcon size={18} />
              Voltar para a home
            </Link>
            <p className="hint" style={{ marginBottom: 0, textAlign: "center" }}>
              Se você achou que o link estava certo, peça ao organizador um novo convite.
            </p>
          </div>
        </div>
      </div>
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
 * Vista do membro (E6): álbum tipo perfil do Instagram inspirado no
 * flashei — top bar CamParty, header com anel + stats ao vivo, ações
 * Câmera/Galeria, fila de filme compacta, destaques por fotógrafo
 * ("Todas" + "Meu rolo" primeiro), abas Grade/Feed edge-to-edge.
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
  const [rejections, setRejections] = useState<EnqueueResult["rejected"]>([]);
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
    showToast("Clique! Guardada no filme.");
  };

  // Galeria: escolher arquivos abre o editor de efeitos (mesma tela da
  // câmera); publicar enfileira a foto tratada e avança para a próxima.
  const [galleryFiles, setGalleryFiles] = useState<File[]>([]);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const galleryFile = galleryFiles[galleryIndex] ?? null;

  const advanceGallery = () => {
    if (galleryIndex + 1 < galleryFiles.length) {
      setGalleryIndex((index) => index + 1);
    } else {
      setGalleryFiles([]);
      setGalleryIndex(0);
    }
  };

  const publishGalleryPhoto = (file: File, chosenPresetId: PresetId) => {
    if (enqueueMeta !== null) {
      setPresetId(chosenPresetId);
      void enqueue([file], { ...enqueueMeta, source: "gallery", presetId: chosenPresetId }).then(
        (result) => setRejections(result.rejected),
      );
      showToast("Guardada no filme.");
    }
    advanceGallery();
  };

  const activeHighlight = highlights.find((highlight) => highlight.key === activeHighlightKey);
  const emptyHint =
    activeHighlightKey === MY_ROLL_KEY
      ? "Suas fotos prontas aparecem aqui — tire a primeira!"
      : activeHighlight
        ? `Ainda sem fotos prontas de ${activeHighlight.label}.`
        : undefined;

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

      <EventHeader event={liveEvent} />

      <div className="action-bar">
        <button
          type="button"
          className="button button-primary camera-button"
          onClick={() => setCameraOpen(true)}
        >
          <CameraIcon size={18} />
          <span>Tirar foto</span>
        </button>
        {enqueueMeta && (
          <GalleryUploadButton
            onFilesSelected={(files) => {
              setGalleryFiles(files);
              setGalleryIndex(0);
            }}
          />
        )}
      </div>

      {enqueueMeta && (
        <UploadPanel presetId={presetId} onPresetChange={setPresetId} rejections={rejections} />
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
        onClear={() => setActiveHighlightKey(null)}
      />

      <ViewToggle value={viewMode} onChange={changeViewMode} />

      <section className="feed-section" aria-label="Fotos do evento">
        {activeHighlight && (
          <div className="feed-filter-bar">
            <h2 className="feed-filter-title">{activeHighlight.label}</h2>
            <button
              type="button"
              className="button-ghost"
              onClick={() => setActiveHighlightKey(null)}
            >
              Ver todas
            </button>
          </div>
        )}
        {feedError && (
          <p role="alert" className="error" style={{ padding: "0 var(--album-pad)" }}>
            {feedError}
          </p>
        )}
        {albumPhotos === null ? (
          <div className="photo-grid" role="status" aria-label="Carregando fotos">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={`skeleton-${index.toString()}`} className="photo-tile shimmer" />
            ))}
          </div>
        ) : viewMode === "grid" ? (
          <PhotoGrid photos={albumPhotos} emptyHint={emptyHint} reprocess={albumReprocess} />
        ) : (
          <PhotoFeed photos={albumPhotos} emptyHint={emptyHint} reprocess={albumReprocess} />
        )}
      </section>

      {cameraOpen && enqueueMeta && (
        <LiveCamera
          eventName={liveEvent.name}
          authorName={enqueueMeta.authorName}
          presetId={presetId}
          onPresetChange={setPresetId}
          onCapture={captureWithCamera}
          onClose={() => setCameraOpen(false)}
        />
      )}

      {galleryFile !== null && enqueueMeta && (
        <PhotoEditor
          key={`${galleryIndex.toString()}-${galleryFile.name}-${galleryFile.lastModified.toString()}`}
          file={galleryFile}
          initialPresetId={presetId}
          positionLabel={
            galleryFiles.length > 1
              ? `Foto ${(galleryIndex + 1).toString()} de ${galleryFiles.length.toString()}`
              : undefined
          }
          onCancel={advanceGallery}
          onPublish={publishGalleryPhoto}
        />
      )}

      {toast && (
        <div className="toast" role="status">
          <SparkleIcon size={14} />
          <span>{toast}</span>
        </div>
      )}

      <div className="album-body">
        <PrivacyLink />
      </div>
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
              {authError && (
                <p role="alert" className="error">
                  {authError}
                </p>
              )}
            </div>
          </div>
        </main>
      );
    case "error":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={52} />
              </div>
              <p className="stage-kicker">CamParty</p>
              <h1 className="stage-title stage-title-center">Algo deu errado</h1>
              <div className="stage-panel">
                <p role="alert" className="error" style={{ marginTop: 0 }}>
                  Não foi possível carregar a festa agora.
                </p>
                <button type="button" className="button button-primary" onClick={retry}>
                  Tentar de novo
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
    case "login-required":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={64} />
              </div>
              <p className="stage-kicker">Você foi convidado(a) para</p>
              <h1 className="stage-title stage-title-center">{view.event.name}</h1>

              <ul className="stage-perks" aria-label="Como funciona">
                <li>
                  <CameraIcon size={16} />
                  Câmera ao vivo e fotos da galeria
                </li>
                <li>
                  <FilmIcon size={16} />
                  Filtros de filme em tempo real
                </li>
                <li>
                  <SparkleIcon size={15} />
                  As fotos aparecem no álbum na hora
                </li>
              </ul>

              <div className="stage-panel" style={{ marginTop: 0 }}>
                <LoginCard nameFirst />
              </div>
            </div>
            <PrivacyLink />
          </div>
        </main>
      );
    case "joining":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={56} />
              </div>
              <p className="stage-kicker">Entrando na festa</p>
              <h1 className="stage-title stage-title-center">{view.event.name}</h1>
              <p className="stage-subtitle stage-subtitle-center">Só um instante…</p>
            </div>
          </div>
        </main>
      );
    case "join-failed":
      return (
        <main className="stage-night">
          <div className="stage-inner">
            <div className="stage-center">
              <div className="stage-hero-mark">
                <BrandMark size={52} />
              </div>
              <p className="stage-kicker">Você foi convidado(a) para</p>
              <h1 className="stage-title stage-title-center">{view.event.name}</h1>
              <div className="stage-panel">
                <p role="alert" className="error" style={{ marginTop: 0 }}>
                  Não foi possível entrar na festa agora.
                </p>
                <button type="button" className="button button-primary" onClick={retry}>
                  Tentar de novo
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
    case "member":
      return <EventMemberView event={view.event} />;
  }
}
