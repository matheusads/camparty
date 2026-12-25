import { doc, runTransaction, serverTimestamp } from "firebase/firestore";
import { db } from "../lib/firebase";
import { createEventWithUniqueSlug, eventCoreData, SlugCollisionError } from "./adminPanel";

/**
 * Cria `events/{slug}` (doc id = slug, decisão Q1-b) com `inviteSlug ==
 * eventId` e `createdAt: serverTimestamp()` (§3.1; a rule de create exige o
 * par nome/slug, não o timestamp — R7).
 *
 * A primeira tentativa é o slug do preview do form (o link que o admin viu);
 * transação get→set: o doc **nunca** é sobrescrito — se o slug já existe, o
 * callback lança SlugCollisionError e `createEventWithUniqueSlug` regenera
 * o sufixo e tenta de novo (AGENTS.md §4). Devolve o slug vencedor.
 */
export async function createEvent(
  name: string,
  createdBy: string,
  firstSlug?: string,
  description?: string | null,
): Promise<string> {
  return createEventWithUniqueSlug(name, {
    firstSlug,
    create: async (slug) => {
      const ref = doc(db, "events", slug);
      await runTransaction(db, async (tx) => {
        const existing = await tx.get(ref);
        if (existing.exists()) {
          throw new SlugCollisionError(slug);
        }
        tx.set(ref, {
          ...eventCoreData(name, slug, createdBy, description),
          createdAt: serverTimestamp(),
        });
      });
    },
  });
}
