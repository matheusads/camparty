import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { getMetadata, ref, uploadBytes } from "firebase/storage";
import { db, storage } from "../lib/firebase";
import { normalizePresetId } from "../presets";
import { e4log } from "./e4log";
import { openQueueDb, type QueueDb } from "./idb";
import { acceptFile, originalPath } from "./paths";
import {
  MAX_UPLOAD_ATTEMPTS,
  mergedQueueEntries,
  newPhotoId,
  photoDocForCreate,
  planAfterUploadError,
  type QueueEntry,
  type QueueItem,
  type QueueItemStatus,
  type RemotePhoto,
  selectStartable,
  type UploadSource,
} from "./queueCore";

export interface EnqueueMeta {
  eventId: string;
  uid: string;
  authorName: string;
  source?: UploadSource;
  /**
   * Preset escolhido na captura/upload (E6) — o render final é a Function.
   * Inválido/ausente vira 'normal' (espelha a normalização da E5).
   */
  presetId?: string;
}

export interface EnqueueResult {
  accepted: number;
  rejected: Array<{ fileName: string; reason: string }>;
}

type Listener = (items: QueueItem[]) => void;

const OBJECT_NOT_FOUND = "storage/object-not-found";

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function errorCode(err: unknown): string | null {
  const code = (err as { code?: unknown })?.code;
  return typeof code === "string" ? code : null;
}

const VALID_STATUSES: ReadonlySet<QueueItemStatus> = new Set([
  "queued",
  "uploading",
  "uploaded",
  "upload-failed",
  "ready",
]);

/**
 * Fila de upload (E4) — singleton por aba (ver getUploadQueue).
 *
 * Protocolo idempotente por foto (AGENTS.md §4, rules create-only):
 * 1. create `photos/{photoId}` (status uploading) — no retry, doc já
 *    existe: update é admin-only, o setDoc falha e o getDoc confirma;
 * 2. getMetadata ANTES de subir — objeto já existe ⇒ upload concluído
 *    (reload no meio, outra aba, reentrega): nunca sobrescreve;
 * 3. uploadBytes com o contentType validado (rules: image/*, < 25 MB).
 *
 * Duas abas podem disputar a mesma foto: create-only + getMetadata tornam
 * o resultado correto (o perdedor da corrida vê o objeto e trata como
 * concluído) — só desperdiça banda, nunca dado.
 */
export class UploadQueue {
  private items = new Map<string, QueueItem>();
  private running = new Set<string>();
  private listeners = new Set<Listener>();
  private db: QueueDb | null = null;
  private dbLoaded = false;
  private authorized = false;
  private persistedBlobs = new Set<string>();
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    if (typeof window !== "undefined") {
      // Rede voltou (modo avião metrô→festa): acorda o pump.
      window.addEventListener("online", () => this.pump());
    }
  }

  itemsSnapshot(): QueueItem[] {
    return [...this.items.values()].sort((a, b) => a.createdAt - b.createdAt);
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.itemsSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const snapshot = this.itemsSnapshot();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  /**
   * Gate de auth: as rules exigem membership (sign-in) — sem token o pump
   * não roda (evita queimar tentativas com permission-denied). Primeira
   * autorização carrega a fila persistida.
   */
  async setAuthorized(ok: boolean): Promise<void> {
    this.authorized = ok;
    if (ok && !this.dbLoaded) {
      this.dbLoaded = true;
      await this.loadFromDb();
    }
    if (ok) {
      this.pump();
    }
  }

  private async loadFromDb(): Promise<void> {
    this.db = await openQueueDb();
    if (!this.db) {
      e4log("idb-unavailable", undefined, "fila não sobrevive a reload neste navegador");
      return;
    }
    const loaded = await this.db.loadAll();
    for (const stored of loaded) {
      if (stored.status === "ready") {
        // resíduo (delete falhou antes) — limpa e segue
        void this.db.deleteItem(stored.photoId);
        continue;
      }
      let status: QueueItemStatus =
        stored.status === "uploading" || !VALID_STATUSES.has(stored.status)
          ? "queued" // crash/reload no meio do upload → protocolo idempotente
          : stored.status;
      let lastError = stored.lastError;
      if (stored.blob === null) {
        status = "upload-failed";
        lastError = "arquivo não está mais salvo no aparelho (armazenamento evictado)";
      }
      const item: QueueItem = { ...stored, status, lastError, blob: stored.blob ?? new Blob() };
      this.items.set(item.photoId, item);
      if (item.status !== stored.status || item.lastError !== stored.lastError) {
        await this.persist(item);
      }
    }
    if (loaded.length > 0) {
      e4log("queue-restored", undefined, `${loaded.length} foto(s) recuperadas da fila local`);
      this.notify();
    }
  }

  async enqueue(files: readonly File[], meta: EnqueueMeta): Promise<EnqueueResult> {
    const rejected: EnqueueResult["rejected"] = [];
    let accepted = 0;
    for (const file of files) {
      const check = acceptFile(file);
      if (!check.ok) {
        rejected.push({ fileName: file.name || "foto", reason: check.reason });
        continue;
      }
      const photoId = newPhotoId();
      const item: QueueItem = {
        photoId,
        eventId: meta.eventId,
        uid: meta.uid,
        authorName: meta.authorName,
        presetId: normalizePresetId(meta.presetId), // escolha da E6 (câmera/galeria)
        source: meta.source ?? "gallery",
        originalPath: originalPath({
          eventId: meta.eventId,
          uid: meta.uid,
          photoId,
          ext: check.ext,
        }),
        fileName: file.name || `foto.${check.ext}`,
        contentType: check.contentType,
        size: file.size,
        status: "queued",
        attempts: 0,
        nextAttemptAt: null,
        lastError: null,
        createdAt: Date.now(),
        blob: file,
      };
      this.items.set(photoId, item);
      accepted += 1;
      e4log(
        "enqueued",
        photoId,
        `${item.fileName} · ${(item.size / 1024).toFixed(0)} KB · ${item.contentType}`,
      );
      await this.persist(item);
    }
    if (accepted > 0) {
      this.notify();
      this.pump();
    }
    return { accepted, rejected };
  }

  /** Retry manual das falhas de envio (botão do widget). */
  async retryFailed(): Promise<void> {
    for (const item of this.itemsSnapshot()) {
      if (item.status !== "upload-failed") {
        continue;
      }
      await this.update(item.photoId, {
        status: "queued",
        attempts: 0,
        nextAttemptAt: null,
        lastError: null,
      });
    }
    this.pump();
  }

  /**
   * Ponte com o listener do evento: doc viu `ready` (derivados prontos) —
   * foto no álbum, sai da fila local (IDB limpo; memória mantém p/ contagem
   * da sessão).
   */
  markRemoteReady(photoId: string): void {
    const item = this.items.get(photoId);
    if (!item || item.status === "ready") {
      return;
    }
    const next: QueueItem = { ...item, status: "ready", nextAttemptAt: null, lastError: null };
    this.items.set(photoId, next);
    this.notify();
    e4log("photo-ready", photoId, "derivados prontos — no feed");
    if (this.db) {
      void this.db
        .deleteItem(photoId)
        .catch(() => {})
        .finally(() => {
          this.persistedBlobs.delete(photoId);
        });
    }
  }

  /** Entradas per-foto do widget (merge fila local × docs remotos meus). */
  widgetEntries(myRemotes: readonly RemotePhoto[]): QueueEntry[] {
    return mergedQueueEntries(this.itemsSnapshot(), myRemotes);
  }

  private pump(): void {
    if (!this.authorized) {
      return;
    }
    const now = Date.now();
    for (const item of selectStartable(this.itemsSnapshot(), now, this.running.size)) {
      void this.processItem(item.photoId);
    }
    this.scheduleRetryTick();
  }

  private scheduleRetryTick(): void {
    const pending = this.itemsSnapshot().filter(
      (item): item is QueueItem & { nextAttemptAt: number } =>
        item.status === "queued" && item.nextAttemptAt !== null,
    );
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (pending.length === 0) {
      return;
    }
    const earliest = Math.min(...pending.map((item) => item.nextAttemptAt));
    const delay = Math.max(0, earliest - Date.now()) + 50;
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.pump();
    }, delay);
  }

  private async processItem(photoId: string): Promise<void> {
    const item = this.items.get(photoId);
    if (item?.status !== "queued" || this.running.has(photoId)) {
      return;
    }
    this.running.add(photoId);
    try {
      await this.update(photoId, { status: "uploading" });
      e4log("upload-start", photoId, `${(item.size / 1024).toFixed(0)} KB`);

      // 1) doc ANTES do arquivo (§4) — idempotente no retry.
      await this.ensureDoc(item);

      // 2) retry nunca sobrescreve: objeto já existe ⇒ upload concluído.
      if (await this.objectExists(item)) {
        e4log("upload-skip-exists", photoId, "objeto já no Storage — tratado como concluído");
        await this.finish(photoId);
        return;
      }

      // 3) upload direto (tipo/tamanho já validados no enqueue).
      try {
        await uploadBytes(ref(storage, item.originalPath), item.blob, {
          contentType: item.contentType,
        });
      } catch (uploadErr) {
        // Corrida (outra aba completou): create-only nega o overwrite —
        // o objeto existe ⇒ concluído por outrem, não é erro meu.
        let exists = false;
        try {
          exists = await this.objectExists(item);
        } catch {
          exists = false;
        }
        if (exists) {
          e4log("upload-race-exists", photoId, "outra sessão completou este upload");
          await this.finish(photoId);
          return;
        }
        throw uploadErr;
      }
      e4log("upload-end", photoId, "original no Storage");
      await this.finish(photoId);
    } catch (err) {
      await this.fail(photoId, err);
    } finally {
      this.running.delete(photoId);
      this.pump();
    }
  }

  private async ensureDoc(item: QueueItem): Promise<void> {
    const docRef = doc(db, "photos", item.photoId);
    try {
      await setDoc(docRef, photoDocForCreate(item, serverTimestamp()));
      e4log("doc-created", item.photoId, `photos/${item.photoId} (uploading)`);
    } catch (err) {
      // Retry: doc já existe → update é admin-only (rules R3) e falha; o
      // getDoc confirma que o contrato já foi cumprido — segue pro arquivo.
      const snap = await getDoc(docRef).catch(() => null);
      if (snap?.exists()) {
        e4log("doc-exists", item.photoId, "doc já criado (retry)");
        return;
      }
      throw err;
    }
  }

  private async objectExists(item: QueueItem): Promise<boolean> {
    try {
      await getMetadata(ref(storage, item.originalPath));
      return true;
    } catch (err) {
      if (errorCode(err) === OBJECT_NOT_FOUND) {
        return false;
      }
      throw err; // rede/auth desconhecida — vira retry do fluxo normal
    }
  }

  private async finish(photoId: string): Promise<void> {
    await this.update(photoId, { status: "uploaded", nextAttemptAt: null, lastError: null });
    e4log("photo-safe", photoId, "upload concluído — a foto está segura (§4)");
  }

  private async fail(photoId: string, err: unknown): Promise<void> {
    const item = this.items.get(photoId);
    if (!item) {
      return;
    }
    const attempts = item.attempts + 1;
    const plan = planAfterUploadError(attempts);
    if (plan.action === "retry") {
      e4log(
        "upload-retry",
        photoId,
        `tentativa ${attempts}/${MAX_UPLOAD_ATTEMPTS} falhou (${errorMessage(err)}) — de novo em ${Math.round(plan.delayMs / 1000)}s`,
      );
      await this.update(photoId, {
        attempts,
        status: "queued",
        nextAttemptAt: Date.now() + plan.delayMs,
        lastError: errorMessage(err),
      });
    } else {
      e4log("upload-failed", photoId, `${attempts} tentativas esgotadas: ${errorMessage(err)}`);
      await this.update(photoId, {
        attempts,
        status: "upload-failed",
        nextAttemptAt: null,
        lastError: errorMessage(err),
      });
    }
  }

  private async update(photoId: string, patch: Partial<QueueItem>): Promise<void> {
    const item = this.items.get(photoId);
    if (!item) {
      return;
    }
    const next: QueueItem = { ...item, ...patch };
    this.items.set(photoId, next);
    this.notify();
    await this.persist(next);
  }

  private async persist(item: QueueItem): Promise<void> {
    if (!this.db) {
      return;
    }
    const { blob, ...stored } = item;
    await this.db.putItem(stored);
    if (!this.persistedBlobs.has(item.photoId)) {
      await this.db.putBlob(item.photoId, blob);
      this.persistedBlobs.add(item.photoId);
    }
  }
}

let singleton: UploadQueue | null = null;

/** Singleton por aba: a fila continua uploads mesmo trocando de página. */
export function getUploadQueue(): UploadQueue {
  singleton ??= new UploadQueue();
  return singleton;
}
