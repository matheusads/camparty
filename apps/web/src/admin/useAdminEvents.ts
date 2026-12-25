import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import { db } from "../lib/firebase";
import { type AdminEventsState, adminEventFromDoc } from "./adminPanel";

export interface UseAdminEventsResult {
  state: AdminEventsState;
  /** Recarrega a lista (após criar um evento ou pelo botão "tentar de novo"). */
  reload: () => void;
}

/**
 * Lista de eventos do admin (E2b): `events` ordenado por criação (mais
 * recente primeiro). Rules v3 liberam `list` só para admin — o gate do
 * /admin já garantiu o claim antes desta query rodar. Índice de campo
 * único (automático), nada novo no firestore.indexes.json.
 */
export function useAdminEvents(): UseAdminEventsResult {
  const [state, setState] = useState<AdminEventsState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt é o tick de reload — força re-execução intencional
  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    getDocs(query(collection(db, "events"), orderBy("createdAt", "desc")))
      .then((snap) => {
        if (cancelled) {
          return;
        }
        setState({
          status: "ready",
          // Soft delete: festa excluída pelo admin some da listagem (o doc
          // continua existindo — o slug/link segue reservado para sempre).
          events: snap.docs
            .map((d) => adminEventFromDoc(d.id, d.data()))
            .filter((event) => event.deletedAt == null),
        });
      })
      .catch(() => {
        if (!cancelled) {
          setState({ status: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { state, reload };
}
