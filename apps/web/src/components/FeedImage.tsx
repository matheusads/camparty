import { useEffect, useRef, useState } from "react";
import { IMAGE_RETRY_TEXT, IMAGE_UNAVAILABLE_TEXT, nextImageRetryStep } from "../feed/imageRetry";
import { useDownloadUrl } from "../feed/useDownloadUrl";
import { e4log } from "../upload/e4log";
import { WarningIcon } from "./Icons";

const loggedTiles = new Set<string>();

/**
 * Foto do álbum (E4/E6): resolve a download URL (token — decisão Q6) do
 * derivado. `variant="tile"` = quadrado do grid (thumb 400px + CSS do
 * preset); `variant="card"` = foto grande do feed (2048px). O
 * `tile-visible` marca o fim da linha de tempo E2E da foto.
 *
 * Se o navegador falhar ao carregar a imagem (rede instável, token antigo),
 * nunca mostramos o ícone de "imagem quebrada": tentamos de novo, depois
 * renovamos a URL e, persistindo, um placeholder com "tentar de novo".
 */
export function FeedImage({
  photoId,
  path,
  alt,
  variant = "tile",
  filterCss,
}: {
  photoId: string;
  path: string | null;
  alt: string;
  variant?: "tile" | "card";
  filterCss?: string;
}) {
  const { url, failed, refresh } = useDownloadUrl(path);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [recovering, setRecovering] = useState(false);
  const [gaveUp, setGaveUp] = useState(false);
  const failedAttempts = useRef(0);
  const retryTimer = useRef<number | null>(null);

  useEffect(() => {
    if (url !== null && !loggedTiles.has(photoId)) {
      loggedTiles.add(photoId);
      e4log(
        "tile-visible",
        photoId,
        variant === "card" ? "foto renderizada no feed" : "thumb renderizado no grid",
      );
    }
  }, [url, photoId, variant]);

  // URL nova (renovada ou de outra foto): zera a contagem de falhas.
  useEffect(() => {
    if (url === null) {
      return; // ainda sem URL — nada a resetar
    }
    failedAttempts.current = 0;
    setGaveUp(false);
    setRecovering(false);
  }, [url]);

  useEffect(
    () => () => {
      if (retryTimer.current !== null) {
        window.clearTimeout(retryTimer.current);
      }
    },
    [],
  );

  const scheduleRetry = () => {
    failedAttempts.current += 1;
    const step = nextImageRetryStep(failedAttempts.current);
    setRecovering(true); // esconde o ícone de erro do navegador na hora
    if (step.kind === "give-up") {
      setRecovering(false);
      setGaveUp(true);
      return;
    }
    if (step.kind === "refresh-url") {
      refresh();
      setLoadAttempt((n) => n + 1);
      setRecovering(false);
      return;
    }
    retryTimer.current = window.setTimeout(() => {
      retryTimer.current = null;
      setLoadAttempt((n) => n + 1);
      setRecovering(false);
    }, step.delayMs);
  };

  const retryNow = () => {
    failedAttempts.current = 0;
    setGaveUp(false);
    refresh();
    setLoadAttempt((n) => n + 1);
  };

  const baseClass = variant === "card" ? "card-media" : "tile-img";
  const placeholderClass = variant === "card" ? "card-placeholder" : "tile-placeholder";

  if (gaveUp || failed) {
    return (
      <button
        type="button"
        className={`${placeholderClass} tile-failed tile-retry`}
        onClick={retryNow}
        aria-label={`${IMAGE_UNAVAILABLE_TEXT} — ${IMAGE_RETRY_TEXT}`}
      >
        <WarningIcon size={20} />
        <span>{IMAGE_UNAVAILABLE_TEXT}</span>
        <span className="tile-retry-hint">{IMAGE_RETRY_TEXT}</span>
      </button>
    );
  }
  if (url === null || recovering) {
    return (
      <div className={`${placeholderClass} shimmer`} role="img" aria-label="Carregando foto" />
    );
  }
  return (
    <img
      key={loadAttempt}
      className={baseClass}
      src={url}
      alt={alt}
      loading="lazy"
      draggable={false}
      onError={scheduleRetry}
      style={filterCss !== undefined ? { filter: filterCss } : undefined}
    />
  );
}
