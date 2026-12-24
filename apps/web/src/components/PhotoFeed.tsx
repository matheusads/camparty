import { type FeedPhoto, feedMediaPath } from "../feed/feedPhotos";
import { relativeTime } from "../feed/relativeTime";
import { canReprocessPhoto } from "../reprocess/reprocess";
import { FeedImage } from "./FeedImage";
import { type AlbumReprocessProps, PhotoFilterControl } from "./PhotoFilterControl";

/**
 * Feed do álbum (E6, §4 "UI do evento"): cartões full-width estilo
 * Instagram — foto grande (`filtered ?? feed`, contrato E5) com legenda
 * "📸 por {autor} · hora relativa". Mobile-first, visual próprio limpo.
 * E7b: fotos do autor (ou qualquer uma para o admin) ganham o seletor de
 * filtro no rodapé do cartão; a URL filtrada nova chega pelo listener.
 */
export function PhotoFeed({
  photos,
  emptyHint,
  reprocess,
}: {
  photos: FeedPhoto[];
  emptyHint?: string;
  reprocess: AlbumReprocessProps;
}) {
  if (photos.length === 0) {
    return <p className="hint">{emptyHint ?? "Ainda sem fotos por aqui."}</p>;
  }
  const now = Date.now();
  const viewer = { uid: reprocess.viewerUid, isAdmin: reprocess.isAdmin };
  return (
    <div className="photo-feed">
      {photos.map((photo) => {
        const canChangeFilter = canReprocessPhoto(photo, viewer);
        return (
          <figure key={photo.photoId} className="feed-card">
            <FeedImage
              photoId={photo.photoId}
              path={feedMediaPath(photo)}
              variant="card"
              alt={`Foto por ${photo.authorName}`}
            />
            <figcaption className="feed-caption">
              <span>
                📸 por <strong>{photo.authorName}</strong>
                <span className="feed-time"> · {relativeTime(photo.createdAt, now)}</span>
              </span>
              {canChangeFilter && (
                <PhotoFilterControl
                  photoId={photo.photoId}
                  presetId={photo.presetId}
                  pending={reprocess.pending[photo.photoId]}
                  error={reprocess.errors[photo.photoId]}
                  onSelect={reprocess.onReprocess}
                />
              )}
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}
