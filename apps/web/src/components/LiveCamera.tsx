import { type PointerEvent as ReactPointerEvent, useEffect, useRef, useState } from "react";
import {
  POLAROID_CENTER_PAN,
  type PolaroidPan,
  polaroidPanFromDrag,
  polaroidVisibleFraction,
} from "../camera/polaroid";
import {
  DEFAULT_STICKER_COLOR,
  MAX_STICKER_TEXT_LENGTH,
  normalizeStickerText,
  STICKER_SIZE_DEFAULT_PERCENT,
  STICKER_SIZE_MAX_PERCENT,
  STICKER_SIZE_MIN_PERCENT,
  TEXT_STICKER_COLORS,
} from "../camera/textSticker";
import { useLiveCamera } from "../camera/useLiveCamera";
import { PRESETS, type PresetId, presetCss } from "../presets";
import { BrandMark } from "./BrandMark";
import { CloseIcon, FlipCameraIcon, GridIcon } from "./Icons";
import { PresetPicker } from "./PresetPicker";

/**
 * Câmera ao vivo imersiva fullscreen (E6, §4 "Fontes de foto"):
 * estética de descartável inspirada no flashei, com visor dominante,
 * cantos de enquadramento, tira de filme com o preset ativo (preview CSS
 * em tempo real), botões grandes na zona do polegar (virar / disparar /
 * álbum). SEM contador de fotos restantes (CamParty não tem limite).
 */
export function LiveCamera({
  eventName,
  authorName,
  presetId,
  onPresetChange,
  onCapture,
  onClose,
}: {
  eventName?: string;
  authorName?: string;
  presetId: PresetId;
  onPresetChange: (preset: PresetId) => void;
  onCapture: (file: File) => void;
  onClose: () => void;
}) {
  const camera = useLiveCamera();
  const { start } = camera;
  const activePreset = PRESETS[presetId];

  // Efeito de texto livre (tipo sticker de localização do Instagram):
  // preview CSS sobre o vídeo + desenho no canvas da captura — custo de
  // cliente ~zero, sem tocar no contrato da foto/servidor.
  const [stickerOpen, setStickerOpen] = useState(false);
  const [stickerText, setStickerText] = useState("");
  const [stickerColor, setStickerColor] = useState<string>(DEFAULT_STICKER_COLOR);
  const [stickerSize, setStickerSize] = useState(STICKER_SIZE_DEFAULT_PERCENT);
  const [stickerPos, setStickerPos] = useState<{ x: number; y: number } | null>(null);
  const draggingSticker = useRef(false);
  const normalizedStickerText = normalizeStickerText(stickerText);

  // Moldura polaroid (fixa na tela): a foto dentro dela é arrastável para
  // enquadrar; captura desenha o canvas polaroid com legenda na base.
  const [polaroidOn, setPolaroidOn] = useState(false);
  const [polaroidPan, setPolaroidPan] = useState<PolaroidPan>(POLAROID_CENTER_PAN);
  const [videoSize, setVideoSize] = useState<{ width: number; height: number } | null>(null);
  const polaroidVideoRef = useRef<HTMLVideoElement | null>(null);
  const polaroidWindowRef = useRef<HTMLDivElement | null>(null);
  const polaroidDrag = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPan: PolaroidPan;
  } | null>(null);

  // O <video> da moldura espelha o mesmo stream do visor principal.
  const cameraStream = camera.stream;
  useEffect(() => {
    if (!polaroidOn) {
      return;
    }
    const element = polaroidVideoRef.current;
    if (element && cameraStream) {
      element.srcObject = cameraStream;
      void element.play().catch(() => {});
    }
  }, [cameraStream, polaroidOn]);

  // Montar o painel É a intenção de ligar (botão "Tirar foto"); o unmount
  // desliga o stream (cleanup do hook).
  useEffect(() => {
    start();
  }, [start]);

  // Bloqueia o scroll de fundo enquanto o overlay fullscreen está aberto.
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  // Para o stream ao fechar o painel (o hook cuida do unmount também).
  const close = () => {
    camera.stop();
    onClose();
  };

  const shoot = async () => {
    // Na base branca da polaroid, texto branco sumiria — a legenda usa
    // tinta escura quando a cor escolhida é o branco do sticker.
    const captionColor = stickerColor === "#ffffff" ? "#14172b" : stickerColor;
    const file = await camera.capture({
      text: normalizedStickerText,
      color: polaroidOn ? captionColor : stickerColor,
      sizePercent: stickerSize,
      centerXFraction: stickerPos?.x,
      centerYFraction: stickerPos?.y,
      polaroid: polaroidOn ? polaroidPan : undefined,
    });
    if (file) {
      onCapture(file);
    }
  };

  const togglePolaroid = () => {
    setPolaroidOn((on) => {
      if (!on) {
        setPolaroidPan(POLAROID_CENTER_PAN);
      }
      return !on;
    });
  };

  // Arraste dentro da janela fixa da moldura: move a FOTO (pan), a moldura
  // não sai do lugar. Mesma matemática do recorte da captura.
  const onPolaroidPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // captura indisponível — move/up no próprio elemento ainda chegam
    }
    polaroidDrag.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPan: polaroidPan,
    };
  };

  const onPolaroidPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = polaroidDrag.current;
    const windowElement = polaroidWindowRef.current;
    if (!drag || drag.pointerId !== event.pointerId || windowElement === null) {
      return;
    }
    const rect = windowElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    const visible =
      videoSize !== null
        ? polaroidVisibleFraction(videoSize.width, videoSize.height)
        : { w: 1, h: 1 };
    setPolaroidPan(
      polaroidPanFromDrag({
        startPan: drag.startPan,
        deltaXPx: event.clientX - drag.startX,
        deltaYPx: event.clientY - drag.startY,
        frameWidthPx: rect.width,
        frameHeightPx: rect.height,
        visibleFractionW: visible.w,
        visibleFractionH: visible.h,
      }),
    );
  };

  const endPolaroidDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (polaroidDrag.current?.pointerId === event.pointerId) {
      polaroidDrag.current = null;
    }
  };

  // Arraste do sticker sobre o vídeo → frações do frame (mesma geometria
  // do canvas na captura). O dedo fica sobre o sticker durante o arraste,
  // como nos stories.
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

  return (
    <section
      className="camera-overlay-screen"
      aria-label="Câmera ao vivo"
      role="dialog"
      aria-modal="true"
    >
      <div className="camera-shell">
        <header className="camera-topbar">
          <div className="camera-topbar-brand">
            <BrandMark size={30} />
            <div style={{ minWidth: 0 }}>
              <p className="camera-event-name">{eventName ?? "CamParty"}</p>
              {authorName && <p className="camera-author-tag">Fotografando como {authorName}</p>}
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
              onClick={close}
              aria-label="Fechar câmera"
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
            <video
              ref={camera.videoRef}
              className={`camera-video${polaroidOn ? " is-behind-polaroid" : ""}`}
              style={{ filter: presetCss(presetId) }}
              muted
              autoPlay
              playsInline
              onLoadedMetadata={(event) =>
                setVideoSize({
                  width: event.currentTarget.videoWidth,
                  height: event.currentTarget.videoHeight,
                })
              }
            />

            {polaroidOn && (
              <div
                className="camera-polaroid"
                onPointerDown={onPolaroidPointerDown}
                onPointerMove={onPolaroidPointerMove}
                onPointerUp={endPolaroidDrag}
                onPointerCancel={endPolaroidDrag}
              >
                <div className="camera-polaroid-window" ref={polaroidWindowRef}>
                  <video
                    ref={polaroidVideoRef}
                    className="camera-polaroid-video"
                    style={{
                      filter: presetCss(presetId),
                      objectPosition: `${polaroidPan.x * 100}% ${polaroidPan.y * 100}%`,
                    }}
                    muted
                    autoPlay
                    playsInline
                  />
                </div>
                <div
                  className="camera-polaroid-caption"
                  style={{
                    color: stickerColor === "#ffffff" ? "#14172b" : stickerColor,
                    fontSize: `${stickerSize}cqw`,
                  }}
                >
                  {normalizedStickerText}
                </div>
              </div>
            )}

            <div className="camera-reticle" aria-hidden="true">
              <div className="camera-reticle-bottom" />
            </div>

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

            <span className="camera-active-pill" aria-hidden="true">
              <span className="camera-rec-dot" />
              Filme {activePreset.label}
            </span>

            {camera.status !== "live" && (
              <div className="camera-overlay" role="status">
                {camera.status === "starting" && <p>Ligando a câmera…</p>}
                {camera.status === "idle" && <p>Abrindo a câmera…</p>}
                {camera.status === "error" && (
                  <>
                    <p className="error">{camera.error}</p>
                    <button type="button" className="button button-primary" onClick={camera.start}>
                      Tentar de novo
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>

        <PresetPicker value={presetId} onChange={onPresetChange} variant="dark" />

        {stickerOpen && (
          <div className="camera-text-panel">
            <label htmlFor="camera-sticker-text">
              Texto na foto
              <input
                id="camera-sticker-text"
                type="text"
                value={stickerText}
                maxLength={MAX_STICKER_TEXT_LENGTH}
                placeholder="Ex.: Florianópolis, 08/01/2027"
                autoComplete="off"
                onChange={(event) => setStickerText(event.target.value)}
              />
            </label>
            <label htmlFor="camera-sticker-size">
              Tamanho
              <input
                id="camera-sticker-size"
                type="range"
                min={STICKER_SIZE_MIN_PERCENT}
                max={STICKER_SIZE_MAX_PERCENT}
                step={0.5}
                value={stickerSize}
                onChange={(event) => setStickerSize(Number(event.target.value))}
              />
            </label>
            <div className="camera-text-colors">
              {TEXT_STICKER_COLORS.map((color) => (
                <button
                  key={color.id}
                  type="button"
                  aria-pressed={stickerColor === color.value}
                  aria-label={color.label}
                  className={`camera-text-swatch${stickerColor === color.value ? " is-selected" : ""}`}
                  style={{ background: color.value }}
                  onClick={() => setStickerColor(color.value)}
                />
              ))}
            </div>
            {stickerPos !== null && (
              <button
                type="button"
                className="camera-text-reset"
                onClick={() => setStickerPos(null)}
              >
                Recentralizar texto
              </button>
            )}
          </div>
        )}

        <div className="camera-controls">
          <button
            type="button"
            className="camera-side-action"
            onClick={camera.flip}
            aria-label="Virar câmera"
          >
            <span className="camera-side-icon">
              <FlipCameraIcon size={22} />
            </span>
            <span>Virar</span>
          </button>

          <button
            type="button"
            className="camera-shutter"
            aria-label="Tirar foto"
            disabled={camera.status !== "live"}
            onClick={() => void shoot()}
          >
            <span className="camera-shutter-inner" />
          </button>

          <button
            type="button"
            className="camera-side-action"
            onClick={close}
            aria-label="Voltar ao álbum"
          >
            <span className="camera-side-icon">
              <GridIcon size={21} />
            </span>
            <span>Álbum</span>
          </button>
        </div>
      </div>
    </section>
  );
}
