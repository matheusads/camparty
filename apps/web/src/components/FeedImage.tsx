import { useEffect } from "react";
import { useDownloadUrl } from "../feed/useDownloadUrl";
import { e4log } from "../upload/e4log";
import { WarningIcon } from "./Icons";

const loggedTiles = new Set<string>();

/**
 * Foto do álbum (E4/E6): resolve a download URL (token — decisão Q6) do
 * derivado. `variant="tile"` = quadrado do grid (thumb 400px + CSS do
 * preset); `variant="card"` = foto grande do feed (2048px). O
 * `tile-visible` marca o fim da linha do tempo E2E da foto.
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
  const { url, failed } = useDownloadUrl(path);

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

  const baseClass = variant === "card" ? "card-media" : "tile-img";

  if (failed) {
    return (
      <div
        className={`${variant === "card" ? "card-placeholder" : "tile-placeholder"} tile-failed`}
        role="img"
        aria-label="Foto indisponível"
      >
        <WarningIcon size={20} />
        <span>Indisponível</span>
      </div>
    );
  }
  if (url === null) {
    return (
      <div
        className={`${variant === "card" ? "card-placeholder" : "tile-placeholder"} shimmer`}
        role="img"
        aria-label="Carregando foto"
      />
    );
  }
  return (
    <img
      className={baseClass}
      src={url}
      alt={alt}
      loading="lazy"
      draggable={false}
      style={filterCss !== undefined ? { filter: filterCss } : undefined}
    />
  );
}
