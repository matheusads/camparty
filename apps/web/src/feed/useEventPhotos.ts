import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { useEffect, useRef, useState } from "react";
import { db } from "../lib/firebase";
import { e4log } from "../upload/e4log";
import { getUploadQueue } from "../upload/uploadQueue";
import {
  FEED_LIMIT,
  type FeedPhoto,
  feedPhotoFromDoc,
  LISTENER_STATUSES,
  sortFeedNewestFirst,
} from "./feedPhotos";

export interface UseEventPhotosResult {
  /** null = carregando; [] = listener ligado, nada na janela ainda. */
  photos: FeedPhoto[] | null;
  error: string | null;
}

/**
 * Listener em tempo real do evento (E4): UM query compartilhado (ver
 * feedPhotos.ts) alimenta o grid (ready) e o widget da fila (meus docs —
 * uploading/processing/failed). Índice coberto pelo existente; re-avaliação
 * do listener cacheia o exists() de membership (docs/data-model.md §5.4).
 */
export function useEventPhotos(
  eventId: string | undefined,
  myUid: string | null,
): UseEventPhotosResult {
  const [photos, setPhotos] = useState<FeedPhoto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const firstSnapshot = useRef(true);

  useEffect(() => {
    if (!eventId) {
      return;
    }
    firstSnapshot.current = true;
    setPhotos(null);
    setError(null);

    const q = query(
      collection(db, "photos"),
      where("eventId", "==", eventId),
      where("status", "in", LISTENER_STATUSES),
      orderBy("createdAt", "desc"),
      limit(FEED_LIMIT),
    );

    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const mapped: FeedPhoto[] = [];
        for (const docSnap of snap.docs) {
          const photo = feedPhotoFromDoc(docSnap.id, docSnap.data());
          if (photo) {
            mapped.push(photo);
          }
        }
        if (firstSnapshot.current) {
          e4log("listener-snapshot", undefined, `${snap.size} foto(s) na janela inicial`);
          firstSnapshot.current = false;
        } else {
          for (const change of snap.docChanges()) {
            e4log(
              "remote-status",
              change.doc.id,
              `${change.type}: ${String(change.doc.data().status ?? "?")}`,
            );
          }
        }
        setPhotos(sortFeedNewestFirst(mapped));

        // Ponte com a fila: minhas fotos que viraram ready saem da fila local.
        if (myUid) {
          const queue = getUploadQueue();
          for (const photo of mapped) {
            if (photo.uid === myUid && photo.status === "ready") {
              queue.markRemoteReady(photo.photoId);
            }
          }
        }
      },
      (err) => {
        e4log("listener-error", undefined, err instanceof Error ? err.message : String(err));
        setError("Não foi possível carregar as fotos agora.");
      },
    );

    return unsubscribe;
  }, [eventId, myUid]);

  return { photos, error };
}
