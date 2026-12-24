import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import type { QueueItem } from "./queueCore";
import {
  type EnqueueMeta,
  type EnqueueResult,
  getUploadQueue,
  type UploadQueue,
} from "./uploadQueue";

export interface UseUploadQueue {
  items: QueueItem[];
  enqueue: (files: readonly File[], meta: EnqueueMeta) => Promise<EnqueueResult>;
  retryFailed: () => Promise<void>;
}

/**
 * A fila na UI (E4): assina o singleton (uploads seguem mesmo trocando de
 * página) e faz o gate de auth — sem sign-in o pump não roda (as rules
 * exigem membership e queimar tentativas com permission-denied é ruído).
 */
export function useUploadQueue(): UseUploadQueue {
  const queue = getUploadQueue();
  const { state } = useAuth();
  const [items, setItems] = useState<QueueItem[]>([]);

  useEffect(() => {
    const unsubscribe = queue.subscribe(setItems);
    return unsubscribe;
  }, [queue]);

  useEffect(() => {
    void queue.setAuthorized(state.status === "authenticated");
  }, [state.status, queue]);

  return {
    items,
    enqueue: (files, meta) => queue.enqueue(files, meta),
    retryFailed: () => queue.retryFailed(),
  };
}

export type { UploadQueue };
