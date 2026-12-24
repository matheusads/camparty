import { useEffect } from "react";
import { useDownloadUrl } from "../feed/useDownloadUrl";
import { e4log } from "../upload/e4log";

const loggedTiles = new Set<string>();

/**
 * Tile do grid: resolve a download URL (token — decisão Q6) do thumb 400px
 * WebP. `tile-visible` marca o fim da linha do tempo E2E da foto.
 */
export function FeedImage({
  photoId,
  path,
  alt,
}: {
  photoId: string;
  path: string | null;
  alt: string;
}) {
  const { url, failed } = useDownloadUrl(path);

  useEffect(() => {
    if (url !== null && !loggedTiles.has(photoId)) {
      loggedTiles.add(photoId);
      e4log("tile-visible", photoId, "thumb renderizado no grid");
    }
  }, [url, photoId]);

  if (failed) {
    return (
      <div className="tile-placeholder tile-failed" role="img" aria-label="Foto indisponível">
        ⚠️
      </div>
    );
  }
  if (url === null) {
    return <div className="tile-placeholder" role="img" aria-label="Carregando foto" />;
  }
  return <img className="tile-img" src={url} alt={alt} loading="lazy" />;
}
