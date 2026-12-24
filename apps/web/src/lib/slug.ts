/**
 * Slug do evento usado no link privado: `https://<pid>.web.app/e/{slug}`
 * (slug escolhido pelo admin + sufixo aleatório curto — AGENTS.md §4).
 */

export const SLUG_MAX_LENGTH = 60;

/** Sufixo aleatório curto que fecha o slug (o `k3x9` de `meu-casamento-k3x9`). */
export const SLUG_SUFFIX_LENGTH = 4;

/** Sem caracteres ambíguos (0/o, 1/l, i) — link digitado à mão sem confusão. */
const SLUG_SUFFIX_ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";

/**
 * Formato esperado: minúsculas, números e hífens (sem hífen no início/fim
 * nem duplicado). Ex.: `meu-casamento-k3x9`.
 */
export function isValidSlug(slug: string): boolean {
  return (
    slug.length > 0 && slug.length <= SLUG_MAX_LENGTH && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)
  );
}

/**
 * Extrai o slug de um link de evento colado pelo usuário (E3) ou de um
 * pathname puro. Aceita:
 *   - URL completa: `https://camparty.web.app/e/meu-casamento-k3x9?x=1`
 *   - Path: `/e/meu-casamento-k3x9`
 *   - Relativo: `e/meu-casamento-k3x9`
 * Retorna o slug decodificado ou null se não casar com `/e/{slug}`.
 * Não valida o formato — use isValidSlug em seguida.
 */
export function parseEventSlug(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) {
    return null;
  }

  let pathname: string;
  try {
    pathname = new URL(trimmed).pathname;
  } catch {
    // Não é URL absoluta — trata como path relativo (completa com "/").
    pathname = trimmed.startsWith("/") ? trimmed : `/${trimmed}`;
  }

  const match = /^\/e\/([^/?#]+)/.exec(pathname);
  if (!match) {
    return null;
  }
  try {
    return decodeURIComponent(match[1]);
  } catch {
    // Sequência % malformada — devolve cru.
    return match[1];
  }
}

/**
 * Converte texto livre (nome do evento) na base do slug: minúsculas sem
 * acento, com hífens entre "palavras" (qualquer run que não é [a-z0-9] vira
 * um hífen; hífens de borda caem). Texto sem nada aproveitável → "".
 */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+/, "")
    .replace(/-+$/, "");
}

/** Sufixo aleatório do tamanho pedido (default SLUG_SUFFIX_LENGTH). */
export function randomSlugSuffix(length: number = SLUG_SUFFIX_LENGTH): string {
  let suffix = "";
  for (let i = 0; i < length; i++) {
    suffix += SLUG_SUFFIX_ALPHABET[Math.floor(Math.random() * SLUG_SUFFIX_ALPHABET.length)];
  }
  return suffix;
}

/**
 * Slug completo do evento a partir do nome: `slugify(nome) + sufixo`
 * (ex.: "Casamento da Julia" → `casamento-da-julia-k3x9`). O sufixo é
 * gerado aqui apenas se não vier injetado (preview estável / testes).
 * Nome que não gera base (só símbolos) → slug é só o sufixo. A base é
 * truncada para o total caber em SLUG_MAX_LENGTH.
 */
export function generateEventSlug(name: string, suffix: string = randomSlugSuffix()): string {
  const maxBase = SLUG_MAX_LENGTH - suffix.length - 1;
  let base = slugify(name);
  if (base.length > maxBase) {
    base = base.slice(0, maxBase).replace(/-+$/, "");
  }
  return base ? `${base}-${suffix}` : suffix;
}
