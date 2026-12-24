import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { useEffect, useState } from "react";
import { db } from "../lib/firebase";
import { type AdminFailedPhoto, adminFailedPhotosFromDocs } from "../reprocess/reprocess";

/** Teto da visão admin de falhas (evento entre amigos — dezenas, não milhares). */
export const ADMIN_FAILED_LIMIT = 50;

export interface UseFailedPhotosResult {
  /** null = carregando; [] = listener ligado (ou não-admin, sem listener). */
  photos: AdminFailedPhoto[] | null;
  error: string | null;
}

/**
 * Query admin das fotos `failed` do evento (E7b): `eventId == X &&
 * status == 'failed'`, `orderBy createdAt desc` — coberta pelo índice
 * composto já versionado `(eventId, status, createdAt desc)`
 * (firestore.indexes.json). NÃO assina nada para não-admin (a visão não
 * existe para convidados; os failed próprios ficam no widget da fila).
 */
export function useFailedPhotos(
  eventId: string | undefined,
  isAdmin: boolean,
): UseFailedPhotosResult {
  const [photos, setPhotos] = useState<AdminFailedPhoto[] | null>(isAdmin && eventId ? null : []);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAdmin || !eventId) {
      setPhotos([]);
      setError(null);
      return;
    }
    setPhotos(null);
    setError(null);
    const q = query(
      collection(db, "photos"),
      where("eventId", "==", eventId),
      where("status", "==", "failed"),
      orderBy("createdAt", "desc"),
      limit(ADMIN_FAILED_LIMIT),
    );
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const docs = snap.docs.map((docSnap) => ({ id: docSnap.id, data: docSnap.data() }));
        setPhotos(adminFailedPhotosFromDocs(isAdmin, docs));
      },
      () => {
        setError("Não foi possível carregar as fotos com falha.");
      },
    );
    return unsubscribe;
  }, [eventId, isAdmin]);

  return { photos, error };
}
