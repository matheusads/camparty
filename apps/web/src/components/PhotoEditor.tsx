import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import { renderEditedPhoto } from "../camera/editPhoto";
import { POLAROID_CENTER_PAN, type PolaroidPan } from "../camera/polaroid";
import {
  DEFAULT_STICKER_COLOR,
  normalizeStickerText,
  STICKER_SIZE_DEFAULT_PERCENT,
} from "../camera/textSticker";
import { PRESETS, type PresetId, presetCss } from "../presets";
import { BrandMark } from "./BrandMark";
import { CloseIcon } from "./Icons";
import { PolaroidFrame } from "./PolaroidFrame";
import { PresetPicker } from "./PresetPicker";
import { TextStickerControls } from "./TextStickerControls";

/**
 * Editor da galeria: a foto escolhida passa pela MESMA tela de efeitos da
 * câmera ao vivo (preset de filme, texto arrastável e moldura polaroid com
 * a foto arrastável dentro) antes de entrar na fila de publicação.
 *
 * Sem texto/polaroid o arquivo original vai intocado (o preset é só
 * metadado, renderizado no servidor como hoje); com texto/polaroid o
 * efeito é queimado no cliente via canvas com teto seguro (`editPhoto`).
 */
export function PhotoEditor({
  file,
  initialPresetId,
  positionLabel,
  onCancel,
  onPublish,
}: {
  file: File;
  initialPresetId: PresetId;
  positionLabel?: string;
  onCancel: () => void;
  onPublish: (file: File, presetId: PresetId) => void;
}) {
  const [presetId, setPresetId] = useState<PresetId>(initialPresetId);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerText, setStickerText] = useState("");
  const [stickerColor, setStickerColor] = useState<string>(DEFAULT_STICKER_COLOR);
  const [stickerSize, setStickerSize] = useState(STICKER_SIZE_DEFAULT_PERCENT);
  const [stickerPos, setStickerPos] = useState<{ x: number; y: number } | null>(null);
  const draggingSticker = useRef(false);

  const [polaroidOn, setPolaroidOn] = useState(false);
  const [polaroidPan, setPolaroidPan] = useState<PolaroidPan>(POLAROID_CENTER_PAN);

  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [imageSize, setImageSize] = useState<{ width: number; height: number } | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [publishing, setPublishing] = useState(false);

  const normalizedStickerText = normalizeStickerText(stickerText);
  const captionColor = stickerColor === "#ffffff" ? "#14172b" : stickerColor;

  useEffect(() => {
    const url = URL.createObjectURL(file);
    setImageUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Mesmo arraste do sticker da câmera (frações do frame do editor).
  const onStickerPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // captura indisponível — move/up no próprio elemento ainda chegam
    }
    draggingSticker.current = true;
  };

  const onStickerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingSticker.current) {
      return;
    }
    const frame = event.currentTarget.parentElement;
    if (frame === null) {
      return;
    }
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
    setStickerPos({
      x: clamp01((event.clientX - rect.left) / rect.width),
      y: clamp01((event.clientY - rect.top) / rect.height),
    });
  };

  const endStickerDrag = () => {
    draggingSticker.current = false;
  };

  const togglePolaroid = () => {
    setPolaroidOn((on) => {
      if (!on) {
        setPolaroidPan(POLAROID_CENTER_PAN);
      }
      return !on;
    });
  };

  const publish = async () => {
    if (publishing) {
      return;
    }
    setPublishing(true);
    try {
      let editedFile = file;
      const image = imageRef.current;
      if (image !== null && (polaroidOn || normalizedStickerText.length > 0)) {
        const blob = await renderEditedPhoto(image, {
          text: normalizedStickerText,
          color: polaroidOn ? captionColor : stickerColor,
          sizePercent: stickerSize,
          centerXFraction: stickerPos?.x,
          centerYFraction: stickerPos?.y,
          polaroidPan: polaroidOn ? polaroidPan : undefined,
        });
        if (blob !== null) {
          const stamp = new Date().toISOString().replace(/[:.]/g, "-");
          editedFile = new File([blob], `foto-editada-${stamp}.jpg`, { type: "image/jpeg" });
        }
      }
      onPublish(editedFile, presetId);
    } catch {
      // Render falhou (memória do aparelho, foto exótica) — publica o
      // original com o preset escolhido em vez de perder a foto.
      onPublish(file, presetId);
    } finally {
      setPublishing(false);
    }
  };

  const activePreset = PRESETS[presetId];

  return (
    <section
      className="camera-overlay-screen"
      aria-label="Editar foto da galeria"
      role="dialog"
      aria-modal="true"
    >
      <div className="camera-shell">
        <header className="camera-topbar">
          <div className="camera-topbar-brand">
            <BrandMark size={30} />
            <div style={{ minWidth: 0 }}>
              <p className="camera-event-name">Editar foto</p>
              <p className="camera-author-tag">
                {positionLabel ? `${positionLabel} · ` : ""}da galeria para o álbum
              </p>
            </div>
          </div>
          <div className="camera-topbar-actions">
            <button
              type="button"
              className="camera-side-icon camera-text-toggle"
              onClick={togglePolaroid}
              aria-pressed={polaroidOn}
              aria-label="Moldura polaroid"
              style={{ width: 44, height: 44 }}
            >
              <span className="camera-polaroid-icon" aria-hidden="true" />
            </button>
            <button
              type="button"
              className="camera-side-icon camera-text-toggle"
              onClick={() => setStickerOpen((open) => !open)}
              aria-expanded={stickerOpen}
              aria-label="Texto na foto"
              style={{ width: 44, height: 44 }}
            >
              Aa
            </button>
            <button
              type="button"
              className="camera-side-icon"
              onClick={onCancel}
              aria-label="Cancelar e voltar ao álbum"
              style={{ width: 44, height: 44 }}
            >
              <CloseIcon size={20} />
            </button>
          </div>
        </header>

        <div className="camera-body-frame">
          <div className="camera-film-strip">
            <span className="camera-film-brand">CamParty</span>
            <span>·</span>
            <span>{activePreset.label} 400</span>
          </div>

          <div className="camera-frame">
            {imageUrl !== null &&
              (polaroidOn ? (
                <PolaroidFrame
                  pan={polaroidPan}
                  onPanChange={setPolaroidPan}
                  mediaWidth={imageSize?.width ?? 0}
                  mediaHeight={imageSize?.height ?? 0}
                  captionText={normalizedStickerText}
                  captionColor={captionColor}
                  captionSizePercent={stickerSize}
                >
                  <img
                    ref={imageRef}
                    className="camera-polaroid-video"
                    src={imageUrl}
                    alt="Foto escolhida da galeria"
                    draggable={false}
                    style={{
                      filter: presetCss(presetId),
                      objectPosition: `${polaroidPan.x * 100}% ${polaroidPan.y * 100}%`,
                    }}
                    onLoad={(event) =>
                      setImageSize({
                        width: event.currentTarget.naturalWidth,
                        height: event.currentTarget.naturalHeight,
                      })
                    }
                  />
                </PolaroidFrame>
              ) : (
                <img
                  ref={imageRef}
                  className="camera-editor-photo"
                  src={imageUrl}
                  alt="Foto escolhida da galeria"
                  draggable={false}
                  style={{ filter: presetCss(presetId) }}
                  onLoad={(event) =>
                    setImageSize({
                      width: event.currentTarget.naturalWidth,
                      height: event.currentTarget.naturalHeight,
                    })
                  }
                />
              ))}

            {normalizedStickerText && !polaroidOn && (
              <div
                className="camera-text-sticker"
                title="Arraste para mover o texto"
                style={{
                  color: stickerColor,
                  borderColor: stickerColor,
                  fontSize: `${stickerSize}cqw`,
                  ...(stickerPos !== null
                    ? {
                        left: `${stickerPos.x * 100}%`,
                        top: `${stickerPos.y * 100}%`,
                        bottom: "auto",
                        transform: "translate(-50%, -50%)",
                      }
                    : {}),
                }}
                onPointerDown={onStickerPointerDown}
                onPointerMove={onStickerPointerMove}
                onPointerUp={endStickerDrag}
                onPointerCancel={endStickerDrag}
              >
                {normalizedStickerText}
              </div>
            )}
          </div>
        </div>

        <PresetPicker value={presetId} onChange={setPresetId} variant="dark" />

        {stickerOpen && (
          <TextStickerControls
            text={stickerText}
            onTextChange={setStickerText}
            color={stickerColor}
            onColorChange={setStickerColor}
            size={stickerSize}
            onSizeChange={setStickerSize}
            showResetPosition={stickerPos !== null}
            onResetPosition={() => setStickerPos(null)}
          />
        )}

        <div className="button-row photo-editor-actions">
          <button
            type="button"
            className="button button-subtle"
            disabled={publishing}
            onClick={onCancel}
          >
            Cancelar
          </button>
          <button
            type="button"
            className="button button-primary"
            disabled={publishing || imageSize === null}
            onClick={() => void publish()}
          >
            {publishing ? "Publicando…" : "Publicar foto"}
          </button>
        </div>
      </div>
    </section>
  );
}
