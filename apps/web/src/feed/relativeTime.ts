/**
 * Hora relativa das legendas do feed (estilo Instagram, pt-BR) — PURO.
 * `now` sempre injetado (testável; a UI passa Date.now()).
 */

const MINUTE = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

const SHORT_MONTHS = [
  "jan",
  "fev",
  "mar",
  "abr",
  "mai",
  "jun",
  "jul",
  "ago",
  "set",
  "out",
  "nov",
  "dez",
] as const;

/** Data curta "8 de jan" (UTC — determinístico entre aparelhos/fusos). */
function shortDate(ms: number): string {
  const date = new Date(ms);
  return `${date.getUTCDate()} de ${SHORT_MONTHS[date.getUTCMonth()]}`;
}

/**
 * "agora" (<1 min) · "há X min" (<1 h) · "há X h" (<24 h) · "há X d"
 * (<7 d) · "8 de jan" (mais antigo — o álbum é do evento, data basta).
 * null/NaN/futuro levemente à frente (clock skew) → "agora".
 */
export function relativeTime(createdAtMs: number | null, now: number): string {
  if (createdAtMs === null || !Number.isFinite(createdAtMs)) {
    return "agora";
  }
  const elapsed = now - createdAtMs;
  if (elapsed < MINUTE) {
    return "agora";
  }
  if (elapsed < HOUR) {
    return `há ${Math.floor(elapsed / MINUTE)} min`;
  }
  if (elapsed < DAY) {
    return `há ${Math.floor(elapsed / HOUR)} h`;
  }
  if (elapsed < 7 * DAY) {
    return `há ${Math.floor(elapsed / DAY)} d`;
  }
  return shortDate(createdAtMs);
}
