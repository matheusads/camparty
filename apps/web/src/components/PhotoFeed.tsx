import { type FeedPhoto, feedMediaPath } from "../feed/feedPhotos";
import { initialOf, uidColor } from "../feed/highlights";
import { relativeTime } from "../feed/relativeTime";
import { canReprocessPhoto } from "../reprocess/reprocess";
import { FeedImage } from "./FeedImage";
import { CameraIcon, FilmIcon } from "./Icons";
import { type AlbumReprocessProps, PhotoFilterControl } from "./PhotoFilterControl";

/**
 * Feed do álbum (E6, §4 "UI do evento"): stream full-width estilo
 * Instagram/flashei — header com avatar/autor/tempo ACIMA da foto grande
 * (`filtered ?? feed`). E7b: fotos do autor (ou admin) ganham seletor de
 * filtro no rodapé.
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
    return (
      <div className="feed-empty">
        <span className="feed-empty-icon" aria-hidden="true">
          <CameraIcon size={24} />
        </span>
        <p>{emptyHint ?? "Ainda sem fotos por aqui."}</p>
      </div>
    );
  }
  const now = Date.now();
  const viewer = { uid: reprocess.viewerUid, isAdmin: reprocess.isAdmin };
  return (
    <div className="photo-feed">
      {photos.map((photo) => {
        const canChangeFilter = canReprocessPhoto(photo, viewer);
        return (
          <figure key={photo.photoId} className="feed-card">
            <figcaption className="feed-card-header">
              <span
                className="feed-author-avatar"
                style={{ backgroundColor: uidColor(photo.uid) }}
                aria-hidden="true"
              >
                {initialOf(photo.authorName)}
              </span>
              <span className="feed-author-meta">
                <span className="feed-author-name">{photo.authorName}</span>
                <span className="feed-time">{relativeTime(photo.createdAt, now)}</span>
              </span>
            </figcaption>
            <FeedImage
              photoId={photo.photoId}
              path={feedMediaPath(photo)}
              variant="card"
              alt={`Foto por ${photo.authorName}`}
            />
            {canChangeFilter && (
              <div className="feed-card-footer">
                <span className="feed-card-footer-label">
                  <FilmIcon size={14} />
                  Filme
                </span>
                <PhotoFilterControl
                  photoId={photo.photoId}
                  presetId={photo.presetId}
                  pending={reprocess.pending[photo.photoId]}
                  error={reprocess.errors[photo.photoId]}
                  onSelect={reprocess.onReprocess}
                />
              </div>
            )}
          </figure>
        );
      })}
    </div>
  );
}
