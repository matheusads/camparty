import { doc, getDoc, serverTimestamp, setDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { db } from "../lib/firebase";
import { isValidSlug } from "../lib/slug";
import {
  canAttemptJoin,
  deriveEventView,
  type EventLookup,
  type EventView,
  eventSummaryFromDoc,
  type MembershipStatus,
} from "./eventEntry";

export interface UseEventEntryResult {
  view: EventView;
  /** Re-tenta a resolução do link + membership (botão "tentar de novo"). */
  retry: () => void;
}

/**
 * Orquestra a entrada por link (E3):
 * 1. GET público `events/{slug}` (rules v2: get por id é público; list negado).
 * 2. Achou + deslogado → login (slug preservado na rota; o redirect do Google
 *    volta para esta mesma URL).
 * 3. Achou + logado → membership: lê o próprio doc; se não existe, cria
 *    `events/{slug}/members/{uid}` com `slug == eventId` (comparação da rule).
 */
export function useEventEntry(slugParam: string | undefined): UseEventEntryResult {
  const { state: authState } = useAuth();
  const [lookup, setLookup] = useState<EventLookup>({ status: "loading" });
  const [membership, setMembership] = useState<MembershipStatus>("unknown");
  const [attempt, setAttempt] = useState(0);

  const slug = slugParam?.trim() ?? "";
  const slugValid = slug.length > 0 && isValidSlug(slug);

  // 1) Resolução do link — GET público por id.
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt é o tick de retry — força re-execução intencional
  useEffect(() => {
    if (!slugValid) {
      setLookup({ status: "invalid-slug" });
      return;
    }
    let cancelled = false;
    setLookup({ status: "loading" });
    getDoc(doc(db, "events", slug))
      .then((snap) => {
        if (cancelled) {
          return;
        }
        setLookup(
          snap.exists()
            ? { status: "found", event: eventSummaryFromDoc(slug, snap.data()) }
            : { status: "not-found" },
        );
      })
      .catch(() => {
        if (!cancelled) {
          setLookup({ status: "error" });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [slug, slugValid, attempt]);

  // 2) Membership — auto-entrada: o link é a credencial (AGENTS.md §4).
  // biome-ignore lint/correctness/useExhaustiveDependencies: attempt é o tick de retry — força re-execução intencional
  useEffect(() => {
    setMembership("unknown");
    if (lookup.status !== "found" || authState.status !== "authenticated") {
      return;
    }
    const user = authState.user;
    const eventId = lookup.event.eventId;
    // Anônimo aguarda o displayName (updateProfile da E1b) para não gravar
    // "Convidado" por corrida; Google sem displayName usa o fallback.
    if (!canAttemptJoin(user)) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const own = await getDoc(doc(db, "events", eventId, "members", user.uid));
        if (cancelled) {
          return;
        }
        if (own.exists()) {
          setMembership("member");
          return;
        }
        setMembership("not-member");
        await setDoc(doc(db, "events", eventId, "members", user.uid), {
          slug: eventId,
          name: user.displayName ?? "Convidado",
          provider: user.isAnonymous ? "anonymous" : "google",
          joinedAt: serverTimestamp(),
        });
        if (!cancelled) {
          setMembership("member");
        }
      } catch {
        // Corrida (outra aba criou entre o get e o set) → re-checa: se o doc
        // apareceu, é membro; senão o join falhou de verdade.
        try {
          const again = await getDoc(doc(db, "events", eventId, "members", user.uid));
          if (!cancelled) {
            setMembership(again.exists() ? "member" : "join-failed");
          }
        } catch {
          if (!cancelled) {
            setMembership("join-failed");
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lookup, authState, attempt]);

  const authStatus =
    authState.status === "authenticated"
      ? ("signed-in" as const)
      : authState.status === "unauthenticated"
        ? ("signed-out" as const)
        : ("loading" as const);

  const view = deriveEventView(lookup, authStatus, membership);
  return { view, retry: () => setAttempt((n) => n + 1) };
}
