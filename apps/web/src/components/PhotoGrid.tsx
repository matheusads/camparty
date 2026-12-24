import type { FeedPhoto } from "../feed/feedPhotos";
import { presetCss } from "../presets";
import { FeedImage } from "./FeedImage";

/**
 * Grid do álbum (E6, §4 "UI do evento"): 3 colunas estilo perfil do
 * Instagram, crop quadrado, lazy. O thumb é o derivado 400px SEM filtro —
 * o CSS do preset aplica o preview ≡ render (docs/data-model.md §3.3:
 * grid = `thumb` + CSS do preset; feed = `filtered ?? feed`).
 */
export function PhotoGrid({ photos, emptyHint }: { photos: FeedPhoto[]; emptyHint?: string }) {
  if (photos.length === 0) {
    return (
      <p className="hint">
        {emptyHint ??
          "Ainda sem fotos prontas — as primeiras do evento aparecem aqui em tempo real."}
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
            filterCss={presetCss(photo.presetId)}
          />
        </figure>
      ))}
    </div>
  );
}
