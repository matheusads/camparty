/**
 * Núcleo da fila de upload (E4) — PURO (sem Firebase/IndexedDB/DOM).
 *
 * Máquina de estados por foto (a parte local — o lado remoto vive no doc
 * `photos/{photoId}`, escrito pela E5):
 *
 *   queued ──→ uploading ──→ uploaded ──→ ready (viu o doc ready via listener)
 *     ↑           │
 *     └── backoff ┴──→ upload-failed (tentativas esgotadas; retry manual)
 *
 * `uploaded` = doc criado + original no Storage: a foto está SEGURA (§4) —
 * dali por diante a E5 processa sozinha, reiniciando do original se precisar.
 */

export type UploadSource = "gallery" | "camera";

export type QueueItemStatus = "queued" | "uploading" | "uploaded" | "upload-failed" | "ready";

export interface QueueItem {
  photoId: string;
  eventId: string;
  uid: string;
  authorName: string;
  /** Preset escolhido no upload/captura (E6) — render final na Function; troca depois é E7. */
  presetId: string;
  source: UploadSource;
  originalPath: string;
  fileName: string;
  contentType: string;
  size: number;
  status: QueueItemStatus;
  /** Tentativas de upload já falhas (backoff + limite). */
  attempts: number;
  /** Epoch ms da próxima tentativa (null = pode tentar já). */
  nextAttemptAt: number | null;
  lastError: string | null;
  /** Epoch ms — ordem FIFO local da fila. */
  createdAt: number;
  /** O arquivo em si — persistido à parte no IndexedDB (store "blobs"). */
  blob: Blob;
}

/**
 * Paralelismo (AGENTS.md §4: "2–3"). 2: gentil com o wifi compartilhado da
 * festa (rajada de 15 convidados ao mesmo tempo) e com cold starts da
 * Function (1 upload = 1 trigger potencialmente nova instância).
 */
export const MAX_CONCURRENT_UPLOADS = 2;

/** Backoff exponencial: 2s, 4s, 8s, 16s, 32s (cap 60s) — 5 tentativas. */
export const MAX_UPLOAD_ATTEMPTS = 5;
export const RETRY_BASE_DELAY_MS = 2000;
export const RETRY_MAX_DELAY_MS = 60_000;

export function retryDelayMs(failedAttempts: number): number {
  const exp = Math.max(0, failedAttempts - 1);
  return Math.min(RETRY_BASE_DELAY_MS * 2 ** exp, RETRY_MAX_DELAY_MS);
}

export type RetryPlan = { action: "retry"; delayMs: number } | { action: "fail" };

/** Depois de uma falha de upload: backoff até esgotar as tentativas. */
export function planAfterUploadError(failedAttempts: number): RetryPlan {
  if (failedAttempts >= MAX_UPLOAD_ATTEMPTS) {
    return { action: "fail" };
  }
  return { action: "retry", delayMs: retryDelayMs(failedAttempts) };
}

/** Próximos itens a iniciar: FIFO por createdAt, respeitando slots e backoff. */
export function selectStartable(
  items: readonly QueueItem[],
  now: number,
  running: number,
): QueueItem[] {
  const free = MAX_CONCURRENT_UPLOADS - running;
  if (free <= 0) {
    return [];
  }
  return items
    .filter((item) => item.status === "queued")
    .filter((item) => item.nextAttemptAt === null || item.nextAttemptAt <= now)
    .sort((a, b) => a.createdAt - b.createdAt)
    .slice(0, free);
}

export interface QueueCounts {
  queued: number;
  uploading: number;
  sent: number;
  ready: number;
  failed: number;
}

export function queueCounts(items: readonly QueueItem[]): QueueCounts {
  const counts: QueueCounts = { queued: 0, uploading: 0, sent: 0, ready: 0, failed: 0 };
  for (const item of items) {
    switch (item.status) {
      case "queued":
        counts.queued += 1;
        break;
      case "uploading":
        counts.uploading += 1;
        break;
      case "uploaded":
        counts.sent += 1;
        break;
      case "ready":
        counts.ready += 1;
        break;
      case "upload-failed":
        counts.failed += 1;
        break;
    }
  }
  return counts;
}

// ---------------------------------------------------------------------------
// Contrato do doc (rules `hasOnly`, R4 — docs/data-model.md §3.3)
// ---------------------------------------------------------------------------

/** Contrato congelado do create — o teste guarda as chaves exatas. */
export const PHOTO_CREATE_FIELDS = [
  "uid",
  "authorName",
  "eventId",
  "status",
  "presetId",
  "createdAt",
  "source",
  "originalPath",
] as const;

export type PhotoCreateDoc = Record<(typeof PHOTO_CREATE_FIELDS)[number], unknown>;

/** Doc do create: EXATAMENTE estes 8 campos (hasOnly das rules). */
export function photoDocForCreate(
  item: Pick<QueueItem, "uid" | "authorName" | "eventId" | "presetId" | "source" | "originalPath">,
  createdAt: unknown, // serverTimestamp() — injetado pelo caller (Firebase)
): PhotoCreateDoc {
  return {
    uid: item.uid,
    authorName: item.authorName,
    eventId: item.eventId,
    status: "uploading",
    presetId: item.presetId,
    createdAt,
    source: item.source,
    originalPath: item.originalPath,
  };
}

// ---------------------------------------------------------------------------
// Merge fila local × docs remotos (listener compartilhado do evento)
// ---------------------------------------------------------------------------

export type RemotePhotoStatus = "uploading" | "processing" | "ready" | "failed";

export interface RemotePhoto {
  photoId: string;
  status: RemotePhotoStatus;
}

export type ItemDisplayState =
  "queued" | "uploading" | "sent" | "processing" | "ready" | "upload-failed" | "process-failed";

/**
 * Estado de exibição de UMA foto minha: local (fila) × remoto (doc).
 * O doc vence no processamento (ready/processing/failed são da E5); a fila
 * vence no envio (upload-failed é actionável pelo botão de retry).
 */
export function displayState(
  item: QueueItem | undefined,
  remote: RemotePhoto | undefined,
): ItemDisplayState | null {
  if (remote?.status === "ready" || item?.status === "ready") {
    return "ready";
  }
  if (remote?.status === "failed") {
    return "process-failed";
  }
  if (item?.status === "upload-failed") {
    return "upload-failed";
  }
  if (remote?.status === "processing") {
    return "processing";
  }
  if (item?.status === "uploading" || remote?.status === "uploading") {
    return "uploading";
  }
  if (item?.status === "uploaded") {
    return "sent";
  }
  if (item?.status === "queued") {
    return "queued";
  }
  return null;
}

export const ITEM_STATE_TEXT: Record<ItemDisplayState, string> = {
  queued: "na fila",
  uploading: "subindo",
  sent: "enviada (segura)",
  processing: "processando",
  ready: "no álbum ✓",
  "upload-failed": "falhou o envio",
  "process-failed": "falhou o processamento",
};

export interface QueueEntry {
  photoId: string;
  label: string;
  state: ItemDisplayState;
  detail: string | null;
}

function entryDetail(item: QueueItem, state: ItemDisplayState, now: number): string | null {
  if (state === "upload-failed" && item.lastError !== null) {
    return `${item.lastError} (tentativa ${item.attempts}/${MAX_UPLOAD_ATTEMPTS})`;
  }
  if (state === "queued" && item.nextAttemptAt !== null) {
    const seconds = Math.max(1, Math.round((item.nextAttemptAt - now) / 1000));
    return `nova tentativa em ~${seconds}s (falhas: ${item.attempts}/${MAX_UPLOAD_ATTEMPTS})`;
  }
  return null;
}

/**
 * Lista per-foto para o widget: itens locais (FIFO) + remotos meus sem item
 * local (outra aba/convidado de sessão anterior — o doc é a fonte que
 * sobrevive até à evicção do IndexedDB).
 */
export function mergedQueueEntries(
  items: readonly QueueItem[],
  myRemotes: readonly RemotePhoto[],
  now: number = Date.now(),
): QueueEntry[] {
  const remoteById = new Map(myRemotes.map((remote) => [remote.photoId, remote]));
  const entries: QueueEntry[] = [];
  const seen = new Set<string>();

  for (const item of [...items].sort((a, b) => a.createdAt - b.createdAt)) {
    seen.add(item.photoId);
    const state = displayState(item, remoteById.get(item.photoId));
    if (state === null) {
      continue;
    }
    entries.push({
      photoId: item.photoId,
      label: item.fileName,
      state,
      detail: entryDetail(item, state, now),
    });
  }

  for (const remote of myRemotes) {
    if (seen.has(remote.photoId)) {
      continue;
    }
    const state = displayState(undefined, remote);
    if (state === null || state === "ready") {
      continue; // ready sem item local: só o feed mostra
    }
    entries.push({
      photoId: remote.photoId,
      label: `foto ${remote.photoId.slice(0, 8)}`,
      state,
      detail: null,
    });
  }
  return entries;
}

// ---------------------------------------------------------------------------
// photoId — UUID v4 gerado no cliente (docs/data-model.md §1.5)
// ---------------------------------------------------------------------------

/** Formata 16 bytes como UUID v4 (fallback p/ browsers sem randomUUID). */
export function uuidFromBytes(bytes: Uint8Array): string {
  const b = bytes.slice();
  b[6] = (b[6] & 0x0f) | 0x40; // versão 4
  b[8] = (b[8] & 0x3f) | 0x80; // variante RFC 4122
  const hex = Array.from(b, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function newPhotoId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return uuidFromBytes(crypto.getRandomValues(new Uint8Array(16)));
}
