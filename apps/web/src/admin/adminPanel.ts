/**
 * Painel admin (`/admin`, E2b) — partes PURAS (testáveis, sem Firebase):
 * gate por custom claim, validação do form, doc do evento, retry de colisão
 * de slug, link do convite e mensagem do WhatsApp.
 *
 * Contrato do modelo (docs/data-model.md, decisão Q1-b): o eventId É o slug
 * completo — o admin cria o doc `events/{slug}` (id = slug, unicidade
 * estrutural) e o link do convite é `${origin}/e/${slug}` (origin-relativo:
 * staging gera link de staging, produção de produção).
 */

import { type EventSummary, eventSummaryFromDoc } from "../events/eventEntry";
import { generateEventSlug, isValidSlug } from "../lib/slug";

export const MAX_EVENT_NAME_LENGTH = 50;

/** Limite da descrição/bio opcional do evento (header do álbum). */
export const MAX_EVENT_DESCRIPTION_LENGTH = 280;

/** Tentativas de sufixo novo antes de desistir da colisão de slug. */
export const MAX_SLUG_ATTEMPTS = 5;

/** O que a listagem do /admin mostra de cada evento (docs/data-model.md §3.1). */
export interface AdminEvent extends EventSummary {
  /** Criação do evento em ms epoch — null se o serverTimestamp não confirmou. */
  createdAtMs: number | null;
}

/** Estado da checagem do custom claim `admin` no ID token. */
export type AdminClaimStatus = "checking" | "admin" | "not-admin";

/** Estado de auth relevante para o gate (espelha o AuthContext). */
export type AdminAuthStatus = "loading" | "signed-out" | "signed-in";

/** Views da rota /admin (precedência: auth > claim). */
export type AdminView =
  { view: "loading" } | { view: "login" } | { view: "denied" } | { view: "panel" };

/**
 * O custom claim vem como campo do token: `admin: true` (trigger onUserCreate,
 * E2a). Igual à rule `request.auth.token.admin == true` — strict boolean.
 */
export function hasAdminClaim(claims: Record<string, unknown> | null | undefined): boolean {
  return claims?.admin === true;
}

/**
 * Máquina de estados do gate do /admin (pura): auth carregando > login
 * (deslogado) > carregando (claim checando) > panel (admin) / denied.
 */
export function deriveAdminView(auth: AdminAuthStatus, claim: AdminClaimStatus): AdminView {
  if (auth === "loading") {
    return { view: "loading" };
  }
  if (auth === "signed-out") {
    return { view: "login" };
  }
  switch (claim) {
    case "checking":
      return { view: "loading" };
    case "admin":
      return { view: "panel" };
    case "not-admin":
      return { view: "denied" };
  }
}

export type EventNameValidation = { ok: true; value: string } | { ok: false; error: string };

/**
 * Valida e normaliza (trim + espaços colapsados) o nome do evento.
 * Retorna mensagem pronta para a UI — as partes puras não lançam.
 */
export function validateEventName(raw: string): EventNameValidation {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length === 0) {
    return { ok: false, error: "Digite o nome do evento (ex.: Casamento da Julia e Pedro)." };
  }
  if (value.length > MAX_EVENT_NAME_LENGTH) {
    return {
      ok: false,
      error: `Nome muito longo — use até ${MAX_EVENT_NAME_LENGTH} caracteres.`,
    };
  }
  return { ok: true, value };
}

export type EventDescriptionValidation =
  { ok: true; value: string | null } | { ok: false; error: string };

/**
 * Valida e normaliza a descrição/bio opcional. Vazio é válido e vira `null`
 * (o campo é omitido do doc); quebras de linha simples são preservadas.
 */
export function validateEventDescription(raw: string): EventDescriptionValidation {
  const value = raw
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .trim()
    .replace(/\n{3,}/g, "\n\n");
  if (value.length === 0) {
    return { ok: true, value: null };
  }
  if (value.length > MAX_EVENT_DESCRIPTION_LENGTH) {
    return {
      ok: false,
      error: `Descrição muito longa — use até ${MAX_EVENT_DESCRIPTION_LENGTH} caracteres.`,
    };
  }
  return { ok: true, value };
}

/**
 * Campos do doc `events/{slug}` escritos pelo create do admin, sem os que
 * dependem do servidor (§3.1: `createdAt` é serverTimestamp, colado pela
 * camada de Firestore; contadores nascem em 0 e a Function é a escritora
 * autoritária daí em diante). A descrição só entra quando preenchida.
 */
export function eventCoreData(
  name: string,
  slug: string,
  createdBy: string,
  description?: string | null,
) {
  const normalizedDescription = description?.trim();
  return {
    name,
    ...(normalizedDescription ? { description: normalizedDescription } : {}),
    inviteSlug: slug,
    photoCount: 0,
    photographerCount: 0,
    createdBy,
  };
}

/** Dados editáveis de um evento existente (nome + bio). O slug/link NUNCA muda. */
export interface EventUpdateData {
  name: string;
  description: string | null;
}

/**
 * Monta o payload da edição no /admin: só `name` e `description` — nenhum
 * campo de slug/link entra aqui por construção (o link é o doc id).
 */
export function eventUpdateData(name: string, description: string | null): EventUpdateData {
  const normalized = description?.trim();
  return { name, description: normalized ? normalized : null };
}

/**
 * Link do convite — origin-relativo (AGENTS.md §4): o link gerado na UI
 * aponta para o ambiente onde ela mesma roda.
 */
export function inviteLink(origin: string, slug: string): string {
  return `${origin.replace(/\/+$/, "")}/e/${slug}`;
}

/** Mensagem pronta (pt-BR) para mandar o convite no WhatsApp. */
export function whatsappMessage(eventName: string, link: string): string {
  return `📷 A câmera da festa chegou!\nEntre no álbum "${eventName}" e mande suas fotos — elas aparecem na hora para todo mundo:\n${link}\n\n— CamParty`;
}

/** URL de compartilhamento do WhatsApp (abre a lista de conversas). */
export function whatsappShareUrl(message: string): string {
  return `https://wa.me/?text=${encodeURIComponent(message)}`;
}

const DATE_FORMATTER = new Intl.DateTimeFormat("pt-BR", { dateStyle: "long" });

/** "criado em" para a listagem — null enquanto o serverTimestamp pendura. */
export function formatEventDate(createdAtMs: number | null): string {
  return createdAtMs === null ? "—" : DATE_FORMATTER.format(new Date(createdAtMs));
}

/** Timestamp do Firestore ({toDate()}) → ms epoch; qualquer lixo → null. */
function toMillis(value: unknown): number | null {
  if (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { toDate?: unknown }).toDate === "function"
  ) {
    const date = (value as { toDate: () => unknown }).toDate();
    if (date instanceof Date && !Number.isNaN(date.getTime())) {
      return date.getTime();
    }
  }
  return null;
}

/** Mapeia o doc do evento (DocumentData) para a linha da listagem. */
export function adminEventFromDoc(eventId: string, data: Record<string, unknown>): AdminEvent {
  return {
    ...eventSummaryFromDoc(eventId, data),
    createdAtMs: toMillis(data.createdAt),
  };
}

/** Estado da listagem de eventos (useAdminEvents). */
export type AdminEventsState =
  { status: "loading" } | { status: "ready"; events: AdminEvent[] } | { status: "error" };

/** Colisão de slug: o doc `events/{slug}` já existe — nunca sobrescrever. */
export class SlugCollisionError extends Error {
  constructor(slug: string) {
    super(`Slug de evento já existe: ${slug}`);
    this.name = "SlugCollisionError";
  }
}

export interface CreateEventDeps {
  /**
   * Primeira tentativa — o slug exibido no preview do form (o admin viu
   * este link). Se colidir, as seguintes usam `newSlug` (sufixo novo).
   */
  firstSlug?: string;
  /** Gera um slug fresco (sufixo novo) — injetável para testes. */
  newSlug?: (name: string) => string;
  /** Persiste o doc `events/{slug}`; lança SlugCollisionError se o id existir. */
  create: (slug: string) => Promise<void>;
}

/**
 * Cria o evento com slug único (E2b): tenta primeiro o slug do preview e,
 * em colisão de id, regenera o sufixo e tenta de novo — o doc id É o slug,
 * então slug repetido = doc existente (unicidade estrutural, Q1-b). Devolve
 * o slug vencedor. Erros que não são colisão (rede, permissão) sobem
 * direto, sem retry.
 */
export async function createEventWithUniqueSlug(
  name: string,
  deps: CreateEventDeps,
): Promise<string> {
  const newSlug = deps.newSlug ?? ((n: string) => generateEventSlug(n));
  let slug = deps.firstSlug ?? newSlug(name);
  let lastCollision: SlugCollisionError | null = null;

  for (let attempt = 0; attempt < MAX_SLUG_ATTEMPTS; attempt++) {
    if (!isValidSlug(slug)) {
      throw new Error(`Slug gerado é inválido: ${slug}`);
    }
    try {
      await deps.create(slug);
      return slug;
    } catch (err) {
      if (!(err instanceof SlugCollisionError)) {
        throw err;
      }
      lastCollision = err;
      slug = newSlug(name);
    }
  }
  throw new Error(
    `Não foi possível gerar um slug livre após ${MAX_SLUG_ATTEMPTS} tentativas (${lastCollision?.message ?? "todas colidiram"}).`,
  );
}
