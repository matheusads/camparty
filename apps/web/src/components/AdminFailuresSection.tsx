import { useFailedPhotos } from "../feed/useFailedPhotos";
import {
  ADMIN_RETRY_BUTTON_TEXT,
  type ReprocessPending,
  reprocessBusyText,
} from "../reprocess/reprocess";
import { WarningIcon } from "./Icons";

/**
 * Visão admin de falhas do evento (E7b): seção compacta (só renderiza
 * para claim `admin`; o hook nem assina a query para não-admin) com
 * miniatura/placeholder + "Reprocessar" por foto — chama a callable
 * `reprocessPhoto({ photoId })` sem presetId (preset atual do doc). É o
 * caminho de reparo das falhas de processamento (inclui docs de reparo da
 * trigger E5, com campos completados pelo Admin SDK).
 */
export function AdminFailuresSection({
  eventId,
  isAdmin,
  pending,
  errors,
  onRetry,
}: {
  eventId: string;
  isAdmin: boolean;
  pending: Record<string, ReprocessPending>;
  errors: Record<string, string>;
  onRetry: (photoId: string) => void;
}) {
  const { photos, error } = useFailedPhotos(eventId, isAdmin);
  if (!isAdmin) {
    return null;
  }

  return (
    <section className="admin-failures" aria-label="Falhas de processamento">
      <h2 className="admin-failures-title">Falhas de processamento</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {photos === null ? (
        <p className="hint">Carregando falhas…</p>
      ) : photos.length === 0 ? (
        <p className="hint">Nenhuma foto com falha no evento.</p>
      ) : (
        <ul className="failure-list">
          {photos.map((photo) => {
            const pendingOp = pending[photo.photoId];
            const retryError = errors[photo.photoId];
            return (
              <li key={photo.photoId} className="failure-item">
                <div className="failure-thumb" role="img" aria-label="Miniatura indisponível">
                  <WarningIcon size={20} />
                </div>
                <div className="failure-info">
                  <span className="failure-author">{photo.authorName}</span>
                  <span className="failure-id">foto {photo.photoId.slice(0, 8)}</span>
                  {photo.error && <span className="failure-error">{photo.error}</span>}
                </div>
                <button
                  type="button"
                  className="button-inline"
                  disabled={pendingOp !== undefined}
                  aria-busy={pendingOp !== undefined}
                  onClick={() => onRetry(photo.photoId)}
                >
                  {pendingOp ? reprocessBusyText(pendingOp) : ADMIN_RETRY_BUTTON_TEXT}
                </button>
                {retryError && (
                  <p role="alert" className="error failure-item-error">
                    {retryError}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
