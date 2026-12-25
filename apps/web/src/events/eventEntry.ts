/**
 * Entrada por link (`/e/:slug`) — partes PURAS (testáveis, sem Firebase).
 *
 * Contrato do modelo (docs/data-model.md v2, decisão Q1-b): o eventId É o
 * slug completo — o link `https://<pid>.web.app/e/{slug}` resolve direto no
 * doc `events/{slug}` via GET público por id (list é negado).
 */

import { isValidSlug } from "../lib/slug";

/** Campos do evento que a página do evento usa (docs/data-model.md §3.1). */
export interface EventSummary {
  /** = slug completo (decisão Q1-b: doc id é o próprio slug). */
  eventId: string;
  name: string;
  /** Bio opcional exibida no header do álbum; ausente/null em eventos antigos. */
  description?: string | null;
  /** Soft delete: timestamp em ms quando excluído pelo admin; null/ausente = vivo. */
  deletedAt?: number | null;
  photoCount: number;
  photographerCount: number;
  /** Epoch ms — null quando o evento não tem data (campo opcional, Q8). */
  eventDate: number | null;
}

/** Subtítulo padrão do álbum quando o evento não tem descrição/bio. */
export const DEFAULT_EVENT_BIO = "Álbum colaborativo ao vivo · cada foto, de um convidado";

/** Texto da bio do header: descrição do evento ou o fallback padrão. */
export function eventBioText(event: Pick<EventSummary, "description">): string {
  const description = event.description?.trim();
  return description ? description : DEFAULT_EVENT_BIO;
}

/** Resultado da resolução do link (GET público `events/{slug}`). */
export type EventLookup =
  | { status: "invalid-slug" }
  | { status: "loading" }
  | { status: "not-found" }
  | { status: "found"; event: EventSummary }
  | { status: "error" };

/** Situação da membership do usuário atual neste evento. */
export type MembershipStatus =
  | "unknown" // ainda checando (ou aguardando o displayName do anônimo)
  | "member" // já tem events/{slug}/members/{uid}
  | "not-member" // não tem — o join (create) vai acontecer
  | "join-failed"; // o create falhou (não é corrida com outra aba)

/** Estado final que a página `/e/:slug` renderiza. */
export type EventView =
  | { view: "invalid-slug" }
  | { view: "loading" }
  | { view: "not-found" }
  | { view: "error" }
  | { view: "login-required"; event: EventSummary }
  | { view: "joining"; event: EventSummary }
  | { view: "member"; event: EventSummary }
  | { view: "join-failed"; event: EventSummary };

export type EventAuthStatus = "loading" | "signed-out" | "signed-in";

function toCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.floor(value) : 0;
}

function toDescription(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const description = value.replace(/\r\n?/g, "\n").trim();
  return description.length > 0 ? description : null;
}

function toMillis(value: unknown): number | null {
  // Firestore Timestamp expõe toMillis(); qualquer outra coisa → null.
  return typeof (value as { toMillis?: unknown })?.toMillis === "function"
    ? (value as { toMillis: () => number }).toMillis()
    : null;
}

const LONG_MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
] as const;

/** Data longa do header: "8 de janeiro de 2027" (UTC — determinístico). */
export function eventDateText(eventDate: number | null): string | null {
  if (eventDate === null || !Number.isFinite(eventDate)) {
    return null;
  }
  const date = new Date(eventDate);
  return `${date.getUTCDate()} de ${LONG_MONTHS[date.getUTCMonth()]} de ${date.getUTCFullYear()}`;
}

/**
 * Mapeia o doc do evento (DocumentData) para o resumo da UI. Campos
 * obrigatórios com default defensivo: contadores vêm da Function (podem
 * ainda não existir num evento recém-criado).
 */
export function eventSummaryFromDoc(eventId: string, data: Record<string, unknown>): EventSummary {
  const name = typeof data.name === "string" ? data.name.trim() : "";
  return {
    eventId,
    name: name.length > 0 ? name : "Festa",
    description: toDescription(data.description),
    deletedAt: toMillis(data.deletedAt),
    photoCount: toCount(data.photoCount),
    photographerCount: toCount(data.photographerCount),
    eventDate: toMillis(data.eventDate),
  };
}

/**
 * Máquina de estados da página do evento (pura — decisões de estado
 * testadas). Ordem de precedência: slug inválido > resolução do link >
 * login > membership.
 */
export function deriveEventView(
  lookup: EventLookup,
  auth: EventAuthStatus,
  membership: MembershipStatus,
): EventView {
  switch (lookup.status) {
    case "invalid-slug":
      return { view: "invalid-slug" };
    case "loading":
      return { view: "loading" };
    case "error":
      return { view: "error" };
    case "not-found":
      return { view: "not-found" };
    case "found": {
      // Soft delete: festa excluída pelo admin comporta-se como inexistente
      // para todo mundo (o doc continua existindo — o slug segue reservado).
      if (lookup.event.deletedAt != null) {
        return { view: "not-found" };
      }
      if (auth === "loading") {
        return { view: "loading" };
      }
      if (auth === "signed-out") {
        return { view: "login-required", event: lookup.event };
      }
      switch (membership) {
        case "member":
          return { view: "member", event: lookup.event };
        case "not-member":
          return { view: "joining", event: lookup.event };
        case "join-failed":
          return { view: "join-failed", event: lookup.event };
        case "unknown":
          return { view: "loading" };
      }
    }
  }
}

/** Rota do evento a partir do slug — null se o formato for inválido. */
export function eventRoute(slug: string): string | null {
  return isValidSlug(slug) ? `/e/${slug}` : null;
}

/** O gate de join: anônimo aguarda o displayName (evita gravar "Convidado"). */
export function canAttemptJoin(user: {
  isAnonymous: boolean;
  displayName?: string | null;
}): boolean {
  return !user.isAnonymous || (user.displayName ?? null) !== null;
}
