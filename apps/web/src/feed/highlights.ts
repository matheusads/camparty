import type { FeedPhoto } from "./feedPhotos";

/**
 * Destaques por fotógrafo (AGENTS.md §4, "UI do evento") — PURO.
 *
 * Derivados **no cliente** dos photos docs carregados pelo listener
 * compartilhado (sem query/índice extra por uid no V1): linha de círculos
 * estilo perfil do Instagram, com "Meu rolo" sempre primeiro. Clicar
 * filtra o álbum por fotógrafo; clicar de novo desfaz.
 */

/** Chave do destaque especial "Meu rolo" (fotos do próprio uid). */
export const MY_ROLL_KEY = "me";

export interface PhotographerHighlight {
  /** Identifica no filtro: "me" ou o uid do fotógrafo. */
  key: string;
  /** uid do fotógrafo ("me" = meu uid também — o filtro é por uid). */
  uid: string;
  /** Texto sob o círculo ("Meu rolo" ou o nome do fotógrafo). */
  label: string;
  /** Inicial do nome, exibida dentro do círculo. */
  initial: string;
  /** Cor de fundo do círculo — determinística, derivada do uid. */
  color: string;
  /** Fotos `ready` do fotógrafo na janela do listener. */
  photoCount: number;
}

/**
 * Cor determinística do uid (FNV-1a → hue): o mesmo convidado tem sempre
 * a mesma cor em qualquer aparelho, sem guardar nada. Saturação/luz fixas
 * para contraste com a inicial branca.
 */
export function uidColor(uid: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < uid.length; i++) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `hsl(${hash % 360} 62% 42%)`;
}

/** Primeiro caractere (unicode-safe) do nome, maiúsculo. */
export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0] ?? "?";
  return first.toUpperCase();
}

interface AuthorGroup {
  uid: string;
  authorName: string;
  count: number;
  latestAt: number | null;
}

/** Agrupa fotos ready por uid; nome = o do doc mais recente (congelado no upload). */
function groupByAuthor(photos: readonly FeedPhoto[]): AuthorGroup[] {
  const groups = new Map<string, AuthorGroup>();
  for (const photo of photos) {
    const existing = groups.get(photo.uid);
    if (existing === undefined) {
      groups.set(photo.uid, {
        uid: photo.uid,
        authorName: photo.authorName,
        count: 1,
        latestAt: photo.createdAt,
      });
      continue;
    }
    existing.count += 1;
    // O doc mais recente vence (nome congelado por upload; troca de
    // aparelho com novo nome raro, mas o último é o mais atual).
    if ((photo.createdAt ?? -1) >= (existing.latestAt ?? -1)) {
      existing.authorName = photo.authorName;
      existing.latestAt = photo.createdAt;
    }
  }
  return [...groups.values()];
}

/**
 * Ordem dos destaques (além do "Meu rolo", sempre primeiro): quem tem
 * mais fotos primeiro; empate → foto mais recente primeiro; empate → uid
 * (determinismo total para testes e re-renders).
 */
function compareAuthors(a: AuthorGroup, b: AuthorGroup): number {
  if (b.count !== a.count) {
    return b.count - a.count;
  }
  const aLatest = a.latestAt ?? -1;
  const bLatest = b.latestAt ?? -1;
  if (bLatest !== aLatest) {
    return bLatest - aLatest;
  }
  return a.uid.localeCompare(b.uid);
}

/**
 * Destaques do álbum: "Meu rolo" sempre primeiro (mesmo sem fotos — vazio
 * convida a tirar a primeira), seguido dos DEMAIS fotógrafos com ≥1 foto
 * ready na janela do listener. O próprio círculo de fotógrafo não se
 * duplica: quem sou eu já está coberto por "Meu rolo" (para os outros
 * convidados, o meu círculo aparece normalmente).
 */
export function highlightsFor(
  photos: readonly FeedPhoto[],
  myUid: string | null,
  myName?: string | null,
): PhotographerHighlight[] {
  const highlights: PhotographerHighlight[] = [];
  if (myUid !== null) {
    const mine = photos.filter((photo) => photo.uid === myUid);
    const name = typeof myName === "string" && myName.trim().length > 0 ? myName : "Eu";
    highlights.push({
      key: MY_ROLL_KEY,
      uid: myUid,
      label: "Meu rolo",
      initial: initialOf(name),
      color: uidColor(myUid),
      photoCount: mine.length,
    });
  }
  for (const group of groupByAuthor(photos).sort(compareAuthors)) {
    if (group.uid === myUid) {
      continue; // minhas fotos já estão em "Meu rolo"
    }
    highlights.push({
      key: group.uid,
      uid: group.uid,
      label: group.authorName,
      initial: initialOf(group.authorName),
      color: uidColor(group.uid),
      photoCount: group.count,
    });
  }
  return highlights;
}

/** uid filtrado a partir da chave do destaque ativo (null = sem filtro). */
export function uidForHighlightKey(
  highlights: readonly PhotographerHighlight[],
  key: string | null,
): string | null {
  if (key === null) {
    return null;
  }
  return highlights.find((highlight) => highlight.key === key)?.uid ?? null;
}

/** O álbum filtrado por fotógrafo (uid null = todas as fotos). */
export function photosByAuthor(photos: readonly FeedPhoto[], uid: string | null): FeedPhoto[] {
  return uid === null ? [...photos] : photos.filter((photo) => photo.uid === uid);
}
