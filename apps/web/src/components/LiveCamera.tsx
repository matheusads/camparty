import { useEffect } from "react";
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
    const file = await camera.capture();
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
          <button
            type="button"
            className="camera-side-icon"
            onClick={close}
            aria-label="Fechar câmera"
            style={{ width: 44, height: 44 }}
          >
            <CloseIcon size={20} />
          </button>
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
