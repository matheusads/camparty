import {
  ITEM_STATE_TEXT,
  mergedQueueEntries,
  type QueueItem,
  queueCounts,
  type RemotePhoto,
} from "../upload/queueCore";

/**
 * Widget de status da fila (E4) — a UI honesta do §4: por foto, a máquina
 * de estados inteira (na fila → subindo → enviada/segura → processando →
 * no álbum), merge da fila local com os docs do listener compartilhado.
 * "Enviada (segura)" é o momento em que a foto não se perde mais.
 */
export function QueueStatusWidget({
  items,
  myRemotes,
  onRetryFailed,
}: {
  items: QueueItem[];
  myRemotes: RemotePhoto[];
  onRetryFailed: () => void;
}) {
  const entries = mergedQueueEntries(items, myRemotes);
  const counts = queueCounts(items);
  const inFlight = counts.queued + counts.uploading;
  const canRetry = counts.failed > 0;

  const parts: string[] = [];
  if (counts.queued > 0) parts.push(`na fila: ${counts.queued}`);
  if (counts.uploading > 0) parts.push(`subindo: ${counts.uploading}`);
  if (counts.sent > 0) parts.push(`enviadas (seguras): ${counts.sent}`);
  if (counts.ready > 0) parts.push(`no álbum: ${counts.ready}`);
  if (counts.failed > 0) parts.push(`falhas: ${counts.failed}`);
  if (parts.length === 0 && entries.length === 0) {
    return null;
  }

  return (
    <section className="queue-widget" aria-label="Status das suas fotos">
      <p className="queue-counts">{parts.join(" · ")}</p>
      {inFlight > 0 && (
        <p className="queue-warning" role="status">
          ⚠️ Uma foto só está segura quando o upload termina — não feche o navegador enquanto houver
          fotos subindo.
        </p>
      )}
      <ul className="queue-list">
        {entries.slice(0, 12).map((entry) => (
          <li key={entry.photoId} className="queue-item">
            <span className="queue-file">{entry.label}</span>
            <span className={`state-chip state-${entry.state}`}>
              {ITEM_STATE_TEXT[entry.state]}
            </span>
            {entry.detail && <span className="queue-detail">{entry.detail}</span>}
          </li>
        ))}
      </ul>
      {entries.length > 12 && <p className="hint">… e mais {entries.length - 12}</p>}
      {canRetry && (
        <button type="button" className="button" onClick={onRetryFailed}>
          Tentar envio de novo
        </button>
      )}
    </section>
  );
}
