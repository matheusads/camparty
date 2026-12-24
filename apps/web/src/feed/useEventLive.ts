import { doc, onSnapshot } from "firebase/firestore";
import { useEffect, useState } from "react";
import type { EventSummary } from "../events/eventEntry";
import { eventSummaryFromDoc } from "../events/eventEntry";
import { db } from "../lib/firebase";

/**
 * Doc do evento AO VIVO (E6, §4 "UI do evento"): `onSnapshot` em
 * `events/{slug}` mantém os contadores do header exatos — a Function
 * incrementa `photoCount`/`photographerCount` na transição →ready, então
 * os stats reagem na hora, sem polling. O resumo inicial (GET da entrada,
 * E3) é o fallback enquanto o listener não chega ou se ele falha.
 */
export function useEventLive(eventId: string, fallback: EventSummary): EventSummary {
  const [live, setLive] = useState<EventSummary | null>(null);

  useEffect(() => {
    setLive(null); // troca de evento: volta ao fallback até o 1º snapshot
    const unsubscribe = onSnapshot(
      doc(db, "events", eventId),
      (snap) => {
        if (snap.exists()) {
          setLive(eventSummaryFromDoc(eventId, snap.data()));
        }
      },
      () => {
        // Rede caiu — mantém o último resumo bom; o listener de fotos
        // segue independente e os stats voltam quando reconectar.
      },
    );
    return unsubscribe;
  }, [eventId]);

  return live ?? fallback;
}
