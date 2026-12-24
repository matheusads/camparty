import type { FeedPhoto } from "../feed/feedPhotos";
import { FeedImage } from "./FeedImage";

/** Grid mínimo em tempo real (E4): thumbs das fotos `ready` do evento. */
export function PhotoGrid({ photos }: { photos: FeedPhoto[] }) {
  if (photos.length === 0) {
    return (
      <p className="hint">
        Ainda sem fotos prontas — as primeiras do evento aparecem aqui em tempo real.
      </p>
    );
  }
  return (
    <div className="photo-grid">
      {photos.map((photo) => (
        <figure key={photo.photoId} className="photo-tile">
          <FeedImage
            photoId={photo.photoId}
            path={photo.thumbPath}
            alt={`Foto por ${photo.authorName}`}
          />
          <figcaption className="tile-caption">📸 por {photo.authorName}</figcaption>
        </figure>
      ))}
    </div>
  );
}
