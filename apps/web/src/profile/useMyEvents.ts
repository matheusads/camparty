import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import { type AdminEvent, adminEventFromDoc } from "../admin/adminPanel";
import { db } from "../lib/firebase";
import { countPhotosByEvent, MY_EVENTS_PHOTO_LIMIT } from "./myEvents";

/** Um evento da lista do perfil + quantas fotos o usuário mandou nele. */
export interface MyEventEntry {
  event: AdminEvent;
  myPhotoCount: number;
}

export type MyEventsState =
  { status: "loading" } | { status: "ready"; events: MyEventEntry[] } | { status: "error" };

export interface UseMyEventsResult {
  state: MyEventsState;
  reload: () => void;
}

/**
 * Festas do usuário a partir das fotos dele: UMA query `photos where
 * uid == eu` (índice de campo único), agrupamento no cliente e um
 * `getDoc` por evento distinto. Soft-deletadas somem; inexistentes
 * (doc removido) também. Ordena pela criação do evento (mais nova antes).
 */
export function useMyEvents(uid: string | null): UseMyEventsResult {
  const [state, setState] = useState<MyEventsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt é o tick de reload — força re-execução intencional
  useEffect(() => {
    if (uid === null) {
      setState({ status: "ready", events: [] });
      return;
    }
    let cancelled = false;
    setState({ status: "loading" });
    (async () => {
      const snap = await getDocs(
        query(collection(db, "photos"), where("uid", "==", uid), limit(MY_EVENTS_PHOTO_LIMIT)),
      );
      const counts = countPhotosByEvent(
        snap.docs
          .map((photoDoc) => photoDoc.data().eventId)
          .filter(
            (eventId): eventId is string => typeof eventId === "string" && eventId.length > 0,
          ),
      );
      const entries = await Promise.all(
        counts.map(async ({ eventId, photoCount }) => {
          const eventSnap = await getDoc(doc(db, "events", eventId));
          if (!eventSnap.exists()) {
            return null;
          }
          const event = adminEventFromDoc(eventId, eventSnap.data());
          return event.deletedAt == null ? { event, myPhotoCount: photoCount } : null;
        }),
      );
      if (!cancelled) {
        setState({
          status: "ready",
          events: entries
            .filter((entry): entry is MyEventEntry => entry !== null)
            .sort((a, b) => (b.event.createdAtMs ?? 0) - (a.event.createdAtMs ?? 0)),
        });
      }
    })().catch(() => {
      if (!cancelled) {
        setState({ status: "error" });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [uid, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, reload };
}
