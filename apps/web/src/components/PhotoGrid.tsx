import type { FeedPhoto } from "../feed/feedPhotos";
import { presetCss } from "../presets";
import { canReprocessPhoto } from "../reprocess/reprocess";
import { FeedImage } from "./FeedImage";
import { type AlbumReprocessProps, PhotoFilterControl } from "./PhotoFilterControl";

/**
 * Grid do álbum (E6, §4 "UI do evento"): 3 colunas estilo perfil do
 * Instagram, crop quadrado, lazy. O thumb é o derivado 400px SEM filtro —
 * o CSS do preset aplica o preview ≡ render (docs/data-model.md §3.3:
 * grid = `thumb` + CSS do preset; feed = `filtered ?? feed`).
 * E7b: nas fotos reprocessáveis (próprias/admin) um seletor compacto
 * abaixo do tile troca o filtro — o CSS do thumb acompanha o listener.
 */
export function PhotoGrid({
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
      <p className="hint">
        {emptyHint ??
          "Ainda sem fotos prontas — as primeiras do evento aparecem aqui em tempo real."}
      </p>
    );
  }
  const viewer = { uid: reprocess.viewerUid, isAdmin: reprocess.isAdmin };
  return (
    <div className="photo-grid">
      {photos.map((photo) => {
        const canChangeFilter = canReprocessPhoto(photo, viewer);
        return (
          <figure key={photo.photoId} className="photo-tile">
            <FeedImage
              photoId={photo.photoId}
              path={photo.thumbPath}
              alt={`Foto por ${photo.authorName}`}
              filterCss={presetCss(photo.presetId)}
            />
            {canChangeFilter && (
              <PhotoFilterControl
                photoId={photo.photoId}
                presetId={photo.presetId}
                pending={reprocess.pending[photo.photoId]}
                error={reprocess.errors[photo.photoId]}
                onSelect={reprocess.onReprocess}
              />
            )}
          </figure>
        );
      })}
    </div>
  );
}
