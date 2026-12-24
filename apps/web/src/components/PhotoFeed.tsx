import { type FeedPhoto, feedMediaPath } from "../feed/feedPhotos";
import { relativeTime } from "../feed/relativeTime";
import { FeedImage } from "./FeedImage";

/**
 * Feed do álbum (E6, §4 "UI do evento"): cartões full-width estilo
 * Instagram — foto grande (`filtered ?? feed`, contrato E5) com legenda
 * "📸 por {autor} · hora relativa". Mobile-first, visual próprio limpo.
 */
export function PhotoFeed({ photos, emptyHint }: { photos: FeedPhoto[]; emptyHint?: string }) {
  if (photos.length === 0) {
    return <p className="hint">{emptyHint ?? "Ainda sem fotos por aqui."}</p>;
  }
  const now = Date.now();
  return (
    <div className="photo-feed">
      {photos.map((photo) => (
        <figure key={photo.photoId} className="feed-card">
          <FeedImage
            photoId={photo.photoId}
            path={feedMediaPath(photo)}
            variant="card"
            alt={`Foto por ${photo.authorName}`}
          />
          <figcaption className="feed-caption">
            📸 por <strong>{photo.authorName}</strong>
            <span className="feed-time"> · {relativeTime(photo.createdAt, now)}</span>
          </figcaption>
        </figure>
      ))}
    </div>
  );
}
