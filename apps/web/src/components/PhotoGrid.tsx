import { type PointerEvent as ReactPointerEvent, useEffect, useReducer, useRef } from "react";
import { type FeedPhoto, feedMediaPath } from "../feed/feedPhotos";
import {
  HOLD_ZOOM_CLOSE_MS,
  HOLD_ZOOM_DELAY_MS,
  holdZoomReducer,
  initialHoldZoomState,
} from "../feed/holdZoom";
import { presetCss } from "../presets";
import { canReprocessPhoto } from "../reprocess/reprocess";
import { FeedImage } from "./FeedImage";
import { CameraIcon, CloseIcon } from "./Icons";
import { type AlbumReprocessProps, PhotoFilterControl } from "./PhotoFilterControl";

/**
 * Grid do álbum (E6, §4 "UI do evento"): 3 colunas quadradas edge-to-edge
 * estilo perfil do Instagram/flashei. O thumb é o derivado 400px SEM filtro
 * — o CSS do preset aplica o preview ≡ render.
 *
 * Press-and-hold (estilo Instagram): segurar o toque sobre um tile amplia a
 * foto (versão 2048 do feed) quase em tela cheia, com zoom-in ao pressionar
 * e zoom-out ao soltar. Arrastar cancela (é scroll); o seletor de filtro do
 * tile não dispara o gesto. Máquina de estados pura em `feed/holdZoom`.
 */
export function PhotoGrid({
  photos,
  emptyHint,
  reprocess,
}: {
  photos: FeedPhoto[];
  emptyHint?: string;
  reprocess: AlbumReprocessProps;
}) {
  const [zoomState, dispatchZoom] = useReducer(holdZoomReducer, initialHoldZoomState);
  const holdTimer = useRef<number | null>(null);

  const clearHoldTimer = () => {
    if (holdTimer.current !== null) {
      window.clearTimeout(holdTimer.current);
      holdTimer.current = null;
    }
  };
  useEffect(
    () => () => {
      if (holdTimer.current !== null) {
        window.clearTimeout(holdTimer.current);
      }
    },
    [],
  );

  const previewPhotoId = zoomState.phase === "preview" ? zoomState.photoId : null;
  const isClosing = zoomState.phase === "preview" && zoomState.closing;

  // Saída animada (zoom-out) → desmonta ao fim da duração.
  useEffect(() => {
    if (!isClosing) {
      return;
    }
    const id = window.setTimeout(() => dispatchZoom({ type: "closed" }), HOLD_ZOOM_CLOSE_MS);
    return () => window.clearTimeout(id);
  }, [isClosing]);

  // Preview aberto: trava o scroll do fundo, vibra suave (se houver) e
  // permite fechar com Escape (teclado).
  useEffect(() => {
    if (previewPhotoId === null) {
      return;
    }
    try {
      navigator.vibrate?.(8);
    } catch {
      // sem Vibration API — segue sem o toque
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dispatchZoom({ type: "dismiss" });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [previewPhotoId]);

  // Rede contra soltura perdida (visto em Chrome/iOS): enquanto há gesto
  // ativo, QUALQUER soltura/cancelamento/toque final no documento encerra o
  // hold — em fase de captura, mesmo que o evento vá para outro elemento ou
  // que o tile deixe de recebê-lo. O preview nunca fica preso na tela.
  const gestureActive = zoomState.phase !== "idle";
  useEffect(() => {
    if (!gestureActive) {
      return;
    }
    const releaseAny = () => dispatchZoom({ type: "release-any" });
    const dismiss = () => dispatchZoom({ type: "dismiss" });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        dismiss();
      }
    };
    window.addEventListener("pointerup", releaseAny, true);
    window.addEventListener("pointercancel", releaseAny, true);
    // Fallbacks para motores que perdem o pointerup mas reportam o fim do
    // toque por touch/click.
    window.addEventListener("touchend", releaseAny, true);
    window.addEventListener("touchcancel", releaseAny, true);
    window.addEventListener("click", releaseAny, true);
    window.addEventListener("blur", dismiss);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pointerup", releaseAny, true);
      window.removeEventListener("pointercancel", releaseAny, true);
      window.removeEventListener("touchend", releaseAny, true);
      window.removeEventListener("touchcancel", releaseAny, true);
      window.removeEventListener("click", releaseAny, true);
      window.removeEventListener("blur", dismiss);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [gestureActive]);

  const startHold = (event: ReactPointerEvent<HTMLElement>, photoId: string) => {
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    // O seletor de filtro do tile tem gesto próprio (tap) — não é hold.
    if ((event.target as HTMLElement).closest("select") !== null) {
      return;
    }
    // Sem setPointerCapture aqui: no toque a captura já é implícita no
    // alvo original, e a captura explícita é instável no WebKit/iOS (pode
    // fazer o pointerup sumir). A rede global acima cobre o mouse fora do
    // tile e qualquer evento redirecionado.
    dispatchZoom({
      type: "down",
      photoId,
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    });
    clearHoldTimer();
    holdTimer.current = window.setTimeout(
      () => dispatchZoom({ type: "hold-elapsed" }),
      HOLD_ZOOM_DELAY_MS,
    );
  };

  const moveHold = (event: ReactPointerEvent<HTMLElement>) => {
    // Sem leitura de estado aqui: o reducer só considera "move" durante o
    // pending (e devolve o mesmo objeto nas demais fases, sem re-render).
    // Ler zoomState neste handler usaria um fechamento possivelmente
    // obsoleto e deixaria passar um arrasto que deveria cancelar o hold.
    dispatchZoom({ type: "move", x: event.clientX, y: event.clientY });
  };

  const endHold = (event: ReactPointerEvent<HTMLElement>) => {
    clearHoldTimer();
    dispatchZoom({ type: "release", pointerId: event.pointerId });
  };

  const tileKeyDown = (event: React.KeyboardEvent<HTMLElement>, photoId: string) => {
    // Só o tile em si responde (o select interno tem o próprio teclado).
    if (event.target !== event.currentTarget) {
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    event.preventDefault();
    if (zoomState.phase === "idle") {
      dispatchZoom({ type: "down", photoId, pointerId: 0, x: 0, y: 0 });
      dispatchZoom({ type: "hold-elapsed" });
    } else if (zoomState.phase === "preview" && zoomState.photoId === photoId) {
      dispatchZoom({ type: "release", pointerId: zoomState.pointerId });
    }
  };

  if (photos.length === 0) {
    return (
      <div className="feed-empty">
        <span className="feed-empty-icon" aria-hidden="true">
          <CameraIcon size={24} />
        </span>
        <p>
          {emptyHint ??
            "Ainda sem fotos prontas — as primeiras do evento aparecem aqui em tempo real."}
        </p>
      </div>
    );
  }

  const viewer = { uid: reprocess.viewerUid, isAdmin: reprocess.isAdmin };
  const zoomPhoto =
    previewPhotoId !== null
      ? (photos.find((photo) => photo.photoId === previewPhotoId) ?? null)
      : null;

  return (
    <>
      <div className="photo-grid">
        {photos.map((photo) => {
          const canChangeFilter = canReprocessPhoto(photo, viewer);
          const previewable = feedMediaPath(photo) !== null;
          const isPreviewed = zoomState.phase === "preview" && zoomState.photoId === photo.photoId;
          return (
            <figure
              key={photo.photoId}
              className="photo-tile"
              {...(previewable
                ? {
                    tabIndex: 0,
                    role: "button",
                    "aria-label": `Ampliar foto por ${photo.authorName} — pressionar e segurar`,
                    "aria-pressed": isPreviewed,
                    onPointerDown: (event: ReactPointerEvent<HTMLElement>) =>
                      startHold(event, photo.photoId),
                    onPointerMove: moveHold,
                    onPointerUp: endHold,
                    onPointerCancel: endHold,
                    onContextMenu: (event: React.MouseEvent<HTMLElement>) => event.preventDefault(),
                    onDragStart: (event: React.DragEvent<HTMLElement>) => event.preventDefault(),
                    onKeyDown: (event: React.KeyboardEvent<HTMLElement>) =>
                      tileKeyDown(event, photo.photoId),
                  }
                : {})}
            >
              <FeedImage
                photoId={photo.photoId}
                path={photo.thumbPath}
                alt={`Foto por ${photo.authorName}`}
                filterCss={presetCss(photo.presetId)}
              />
              {canChangeFilter && (
                <PhotoFilterControl
                  photoId={photo.photoId}
                  presetId={photo.presetId}
                  pending={reprocess.pending[photo.photoId]}
                  error={reprocess.errors[photo.photoId]}
                  onSelect={reprocess.onReprocess}
                />
              )}
            </figure>
          );
        })}
      </div>

      {zoomPhoto !== null && (
        <div
          className={`hold-zoom-overlay${isClosing ? " is-closing" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label={`Foto por ${zoomPhoto.authorName}`}
          onContextMenu={(event) => event.preventDefault()}
          onDragStart={(event) => event.preventDefault()}
          onPointerDown={(event) => {
            // Toque em qualquer parte do overlay fecha (além de soltar o
            // dedo): mesmo se a soltura original se perdeu, nunca há beco.
            event.stopPropagation();
            dispatchZoom({ type: "dismiss" });
          }}
        >
          <button
            type="button"
            className="hold-zoom-close"
            aria-label="Fechar foto"
            onClick={(event) => {
              event.stopPropagation();
              dispatchZoom({ type: "dismiss" });
            }}
          >
            <CloseIcon size={22} />
          </button>
          <div className="hold-zoom-media">
            <FeedImage
              photoId={zoomPhoto.photoId}
              path={feedMediaPath(zoomPhoto)}
              alt={`Foto por ${zoomPhoto.authorName}`}
              variant="card"
            />
          </div>
          <p className="hold-zoom-caption">📸 por {zoomPhoto.authorName}</p>
        </div>
      )}
    </>
  );
}
