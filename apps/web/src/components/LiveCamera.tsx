import { useEffect, useState } from "react";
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
  const normalizedStickerText = normalizeStickerText(stickerText);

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
    const file = await camera.capture({
      text: normalizedStickerText,
      color: stickerColor,
      sizePercent: stickerSize,
    });
    if (file) {
      onCapture(file);
    }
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
              className="camera-video"
              style={{ filter: presetCss(presetId) }}
              muted
              autoPlay
              playsInline
            />

            <div className="camera-reticle" aria-hidden="true">
              <div className="camera-reticle-bottom" />
            </div>

            {normalizedStickerText && (
              <div
                className="camera-text-sticker"
                aria-hidden="true"
                style={{
                  color: stickerColor,
                  borderColor: stickerColor,
                  fontSize: `${stickerSize}cqw`,
                }}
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
                placeholder="Ex.: Campinas, 08/01/2027"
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
