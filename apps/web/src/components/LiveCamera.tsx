import { useEffect } from "react";
import { useLiveCamera } from "../camera/useLiveCamera";
import { type PresetId, presetCss } from "../presets";
import { PresetPicker } from "./PresetPicker";

/**
 * Câmera ao vivo (E6, §4 "Fontes de foto"): preview com o CSS do preset
 * em tempo real, virar traseira⇄frontal, captura → MESMA fila da galeria
 * (`source: 'camera'`). O filtro NÃO é "assado" na foto: o render final é
 * a Function a partir do original (§4) — o preview só promete o que vem.
 */
export function LiveCamera({
  presetId,
  onPresetChange,
  onCapture,
  onClose,
}: {
  presetId: PresetId;
  onPresetChange: (preset: PresetId) => void;
  onCapture: (file: File) => void;
  onClose: () => void;
}) {
  const camera = useLiveCamera();
  const { start } = camera;

  // Montar o painel É a intenção de ligar (botão "Tirar foto"); o unmount
  // desliga o stream (cleanup do hook).
  useEffect(() => {
    start();
  }, [start]);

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
    <section className="camera-panel" aria-label="Câmera ao vivo">
      <div className="camera-frame">
        <video
          ref={camera.videoRef}
          className="camera-video"
          style={{ filter: presetCss(presetId) }}
          muted
          autoPlay
          playsInline
        />
        {camera.status !== "live" && (
          <div className="camera-overlay" role="status">
            {camera.status === "starting" && <p>Ligando a câmera…</p>}
            {camera.status === "idle" && <p>Abrindo a câmera…</p>}
            {camera.status === "error" && (
              <>
                <p className="error">{camera.error}</p>
                <button type="button" className="button" onClick={camera.start}>
                  Tentar de novo
                </button>
              </>
            )}
          </div>
        )}
      </div>

      <div className="camera-controls">
        <button
          type="button"
          className="camera-flip"
          onClick={camera.flip}
          aria-label="Virar câmera"
        >
          🔄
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
        <button type="button" className="camera-close" onClick={close} aria-label="Fechar câmera">
          ✕
        </button>
      </div>

      <PresetPicker value={presetId} onChange={onPresetChange} compact />
      <p className="hint">
        O filtro é aplicado na revelação — o que você vê é o que a festa vai ver.
      </p>
    </section>
  );
}
