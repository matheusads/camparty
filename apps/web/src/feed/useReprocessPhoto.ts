import { getFunctions, httpsCallable } from "firebase/functions";
import { useCallback, useRef, useState } from "react";
import { app } from "../lib/firebase";
import type { PresetId } from "../presets";
import {
  buildReprocessPayload,
  pendingForFilter,
  pendingForRetry,
  REPROCESS_FUNCTION_NAME,
  REPROCESS_REGION,
  type ReprocessCallableResult,
  type ReprocessPayload,
  type ReprocessPending,
  reprocessErrorMessage,
} from "../reprocess/reprocess";

const reprocessCallable = httpsCallable<ReprocessPayload, ReprocessCallableResult>(
  getFunctions(app, REPROCESS_REGION),
  REPROCESS_FUNCTION_NAME,
);

export interface UseReprocessPhotoResult {
  /** Operação em andamento por photoId (desabilita seletor/botão). */
  pending: Record<string, ReprocessPending>;
  /** Última mensagem amigável de erro por photoId. */
  errors: Record<string, string>;
  /**
   * Chama `reprocessPhoto({ photoId, presetId? })`. Sem `presetId` =
   * retry/re-render com o preset atual do doc. Devolve true se a callable
   * aceitou; a UI reflete o resultado pelo listener do feed (onSnapshot).
   */
  reprocess: (photoId: string, presetId?: PresetId) => Promise<boolean>;
}

function withoutKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) {
    return record;
  }
  const next = { ...record };
  delete next[key];
  return next;
}

/**
 * Ponte da UI (E7b) com a callable `reprocessPhoto` (E7a): UMA chamada por
 * foto em andamento (guard ref síncrono — clique duplo no mobile não
 * re-renderiza antes do guard), estado ocupado/erro por foto. Não mexe no
 * doc localmente: o listener compartilhado do evento é que atualiza
 * `presetId`/`derivatives` e faz a URL nova aparecer sozinha.
 */
export function useReprocessPhoto(): UseReprocessPhotoResult {
  const [pending, setPending] = useState<Record<string, ReprocessPending>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const inFlight = useRef<Set<string>>(new Set());

  const reprocess = useCallback(async (photoId: string, presetId?: PresetId): Promise<boolean> => {
    if (inFlight.current.has(photoId)) {
      return false;
    }
    const built = buildReprocessPayload(photoId, presetId);
    if (!built.ok) {
      setErrors((prev) => ({ ...prev, [photoId]: built.error }));
      return false;
    }
    inFlight.current.add(photoId);
    setPending((prev) => ({
      ...prev,
      [photoId]: presetId === undefined ? pendingForRetry() : pendingForFilter(presetId),
    }));
    setErrors((prev) => withoutKey(prev, photoId));
    try {
      await reprocessCallable(built.payload);
      return true;
    } catch (err) {
      setErrors((prev) => ({ ...prev, [photoId]: reprocessErrorMessage(err) }));
      return false;
    } finally {
      inFlight.current.delete(photoId);
      setPending((prev) => withoutKey(prev, photoId));
    }
  }, []);

  return { pending, errors, reprocess };
}
