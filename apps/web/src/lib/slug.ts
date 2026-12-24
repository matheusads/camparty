/**
 * Slug do evento usado no link privado: `https://<pid>.web.app/e/{slug}`
 * (slug escolhido pelo admin + sufixo aleatório curto — AGENTS.md §4).
 */

export const SLUG_MAX_LENGTH = 60;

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
