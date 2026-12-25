import { useCallback, useEffect, useRef, useState } from "react";
import { drawPolaroidCapture, type PolaroidPan } from "./polaroid";
import { drawTextSticker } from "./textSticker";

/**
 * Câmera ao vivo (AGENTS.md §4, "Fontes de foto") — `getUserMedia` com a
 * traseira por padrão, resolução máxima que o browser entregar (ideal
 * 3840×2160). O preview recebe o CSS do preset em tempo real (LiveCamera);
 * a captura desenha o frame do stream num canvas — resolução do stream,
 * longe do limite de ~16,7M px de canvas do iOS Safari — e o blob entra
 * na MESMA fila da galeria com `source: 'camera'`. O frame capturado é o
 * "original" (sem filtro): o render final é a Function a partir do preset
 * id (§4 — o original é sagrado).
 *
 * Modelo: `active` liga/desliga o stream; `facing` troca traseira⇄frontal
 * (re-liga sozinho); `attempt` é o tick de retry do botão "tentar de
 * novo". Um único efeito é o dono do MediaStream — cleanup para as tracks
 * em toda transição e no unmount (câmera nunca fica ligada esquecida).
 */

export type CameraFacing = "environment" | "user";

export type CameraStatus = "idle" | "starting" | "live" | "error";

function friendlyError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : "";
  switch (name) {
    case "NotAllowedError":
    case "SecurityError":
      return "A câmera foi bloqueada — libere a permissão no navegador e tente de novo.";
    case "NotFoundError":
    case "OverconstrainedError":
      return "Não achamos uma câmera neste aparelho — tente enviar da galeria.";
    case "NotReadableError":
      return "A câmera está em uso por outro app — feche-o e tente de novo.";
    default:
      return err instanceof Error && err.message.length > 0
        ? `Não foi possível ligar a câmera (${err.message}).`
        : "Não foi possível ligar a câmera neste navegador.";
  }
}

export interface CaptureStickerOptions {
  /** Texto livre do sticker (vazio = sem sticker). */
  text?: string;
  /** Cor (hex) do texto/borda. */
  color?: string;
  /** Tamanho como % da largura da imagem. */
  sizePercent?: number;
  /** Centro do sticker como fração da largura (0–1); ausente = centrado. */
  centerXFraction?: number;
  /** Centro do sticker como fração da altura; ausente = base a 6%. */
  centerYFraction?: number;
  /** Moldura polaroid: recorta a foto com este pan (centro em frações). */
  polaroid?: PolaroidPan;
}

export interface LiveCamera {
  status: CameraStatus;
  error: string | null;
  facing: CameraFacing;
  /** Stream ativo (para um segundo <video> espelhar a mesma fonte). */
  stream: MediaStream | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  start: () => void;
  stop: () => void;
  flip: () => void;
  /** Frame atual → File JPEG (sem filtro — original p/ a fila). */
  capture: (sticker?: CaptureStickerOptions) => Promise<File | null>;
}

export function useLiveCamera(): LiveCamera {
  const [active, setActive] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [status, setStatus] = useState<CameraStatus>("idle");
  const [error, setError] = useState<string | null>(null);
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [facing, setFacing] = useState<CameraFacing>("environment");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (!active) {
      setStatus("idle");
      setError(null);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setStatus("error");
      setError("Este navegador não suporta câmera ao vivo — envie da galeria.");
      return;
    }
    let cancelled = false;
    void attempt; // re-dispara o efeito ao pedir "tentar de novo"
    setStatus("starting");
    setError(null);
    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: facing },
          // Máxima resolução que o browser entregar (§4): 4K ideal, o
          // aparelho negocia o que tem (1080p/720p) — sem transcode.
          width: { ideal: 3840 },
          height: { ideal: 2160 },
        },
      })
      .then((stream) => {
        if (cancelled) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }
        streamRef.current = stream;
        setStream(stream);
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          void video.play().catch(() => {}); // autoplay muted é permitido
        }
        setStatus("live");
      })
      .catch((err) => {
        if (cancelled) {
          return;
        }
        setStatus("error");
        setError(friendlyError(err));
      });
    return () => {
      cancelled = true;
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
      }
      streamRef.current = null;
      setStream(null);
      const video = videoRef.current;
      if (video) {
        video.srcObject = null;
      }
    };
  }, [active, facing, attempt]);

  const start = useCallback(() => {
    setActive(true);
    setAttempt((n) => n + 1); // já ativo = "tentar de novo"
  }, []);

  const stop = useCallback(() => {
    setActive(false);
  }, []);

  const flip = useCallback(() => {
    setFacing((current) => (current === "environment" ? "user" : "environment"));
  }, []);

  const capture = useCallback(async (sticker?: CaptureStickerOptions): Promise<File | null> => {
    const video = videoRef.current;
    if (video === null || video.videoWidth === 0 || video.videoHeight === 0) {
      return null;
    }
    // Canvas na resolução DO STREAM (§4): seguro no iOS — sem upscale e
    // longe do limite de área de canvas do Safari.
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext("2d");
    if (context === null) {
      return null;
    }
    context.drawImage(video, 0, 0);
    // Texto livre (efeito tipo sticker): desenhado no canvas da captura —
    // vira parte da cena e o preset do servidor tinge junto. Custo de
    // cliente ~zero (um fillText); sem tocar no contrato da foto.
    if (sticker?.polaroid) {
      // Moldura polaroid: redesenha o canvas inteiro (recorte + moldura);
      // o texto vira a legenda manuscrita da base, não o sticker flutuante.
      const drawn = drawPolaroidCapture(
        context,
        { source: video, width: video.videoWidth, height: video.videoHeight },
        {
          pan: sticker.polaroid,
          caption: sticker.text
            ? {
                text: sticker.text,
                color: sticker.color ?? "#14172b",
                sizePercent: sticker.sizePercent ?? 5.5,
              }
            : undefined,
        },
      );
      if (!drawn) {
        return null;
      }
    } else if (sticker?.text) {
      drawTextSticker(context, {
        text: sticker.text,
        color: sticker.color ?? "#ffffff",
        sizePercent: sticker.sizePercent ?? 5.5,
        centerXFraction: sticker.centerXFraction,
        centerYFraction: sticker.centerYFraction,
      });
    }
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, "image/jpeg", 0.92),
    );
    if (blob === null) {
      return null;
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    return new File([blob], `foto-camera-${stamp}.jpg`, { type: "image/jpeg" });
  }, []);

  return { status, error, facing, stream, videoRef, start, stop, flip, capture };
}
