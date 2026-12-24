import { e4log } from "./e4log";
import type { QueueItem } from "./queueCore";

/**
 * Persistência da fila: IndexedDB "camparty-upload-queue" com dois stores —
 * "items" (metadados, sem o blob) e "blobs" (o arquivo, escrito UMA vez no
 * enqueue). Separados para não re-serializar megabytes de foto a cada
 * mudança de status (queued → uploading → uploaded…).
 *
 * IndexedDB não é garantia (o Safari pode evictar — AGENTS.md §4): a fila em
 * memória é a fonte da sessão; falhas aqui não derrubam o upload, só a
 * sobrevivência a reload (logadas, widget honesto).
 */

export type StoredQueueItem = Omit<QueueItem, "blob">;

export interface LoadedQueueItem extends StoredQueueItem {
  /** null = o armazenamento local perdeu o arquivo (evicção parcial). */
  blob: Blob | null;
}

export interface QueueDb {
  putItem(item: StoredQueueItem): Promise<void>;
  putBlob(photoId: string, blob: Blob): Promise<void>;
  loadAll(): Promise<LoadedQueueItem[]>;
  deleteItem(photoId: string): Promise<void>;
}

const DB_NAME = "camparty-upload-queue";
const DB_VERSION = 1;
const ITEMS = "items";
const BLOBS = "blobs";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function requestAsPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB error"));
  });
}

/**
 * Abre o banco (criando os stores). Resolve `null` em vez de rejeitar —
 * navegador sem IndexedDB (modo privado antigo etc.) roda só em memória.
 */
export function openQueueDb(): Promise<QueueDb | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === "undefined") {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ITEMS)) {
        db.createObjectStore(ITEMS, { keyPath: "photoId" });
      }
      if (!db.objectStoreNames.contains(BLOBS)) {
        db.createObjectStore(BLOBS, { keyPath: "photoId" });
      }
    };
    request.onsuccess = () => resolve(createQueueDb(request.result));
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

/**
 * Wrapper resiliente: a primeira falha "quebra" o banco (e4log) e as demais
 * operações viram no-op — o upload da sessão nunca depende do IndexedDB.
 */
function createQueueDb(db: IDBDatabase): QueueDb {
  let broken = false;

  const guard = async (op: string, run: () => Promise<unknown>): Promise<void> => {
    if (broken) {
      return;
    }
    try {
      await run();
    } catch (err) {
      broken = true;
      e4log("idb-broken", undefined, `${op}: ${errorMessage(err)}`);
    }
  };

  return {
    putItem: (item) =>
      guard("putItem", () =>
        requestAsPromise(db.transaction(ITEMS, "readwrite").objectStore(ITEMS).put(item)),
      ),
    putBlob: (photoId, blob) =>
      guard("putBlob", () =>
        requestAsPromise(
          db.transaction(BLOBS, "readwrite").objectStore(BLOBS).put({ photoId, blob }),
        ),
      ),
    deleteItem: (photoId) =>
      guard("deleteItem", async () => {
        const tx = db.transaction([ITEMS, BLOBS], "readwrite");
        await Promise.all([
          requestAsPromise(tx.objectStore(ITEMS).delete(photoId)),
          requestAsPromise(tx.objectStore(BLOBS).delete(photoId)),
        ]);
      }),
    loadAll: async () => {
      if (broken) {
        return [];
      }
      try {
        const tx = db.transaction([ITEMS, BLOBS], "readonly");
        const [items, blobs] = await Promise.all([
          requestAsPromise(tx.objectStore(ITEMS).getAll()),
          requestAsPromise(tx.objectStore(BLOBS).getAll()),
        ]);
        const blobById = new Map(
          (blobs as Array<{ photoId: string; blob: Blob }>).map((entry) => [
            entry.photoId,
            entry.blob,
          ]),
        );
        return (items as StoredQueueItem[]).map((item) => ({
          ...item,
          blob: blobById.get(item.photoId) ?? null,
        }));
      } catch (err) {
        broken = true;
        e4log("idb-broken", undefined, `loadAll: ${errorMessage(err)}`);
        return [];
      }
    },
  };
}
