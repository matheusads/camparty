/**
 * Lógica pura do custom claim de admin (AGENTS.md §4) — separada do trigger
 * para ser testada sem emular o Auth. A lista vem do env `ADMIN_EMAILS`
 * (CSV escrito pelo CI a partir de um secret; nunca hardcoded no repo).
 */

/**
 * CSV (ex.: `"A@B.com, c@d.com"`) → set de e-mails normalizados.
 * Trim + lowercase por entrada; entradas vazias e duplicatas caem.
 */
export function parseAdminEmails(csv: string | undefined): Set<string> {
  if (!csv) {
    return new Set();
  }
  return new Set(
    csv
      .split(",")
      .map((entry) => entry.trim().toLowerCase())
      .filter((entry) => entry.length > 0),
  );
}

/**
 * `true` se o e-mail do usuário casa com um admin da lista
 * (case-insensitive, com trim). E-mail ausente/undefined (anônimo) é false.
 */
export function isAdminEmail(email: string | null | undefined, adminEmails: Set<string>): boolean {
  if (!email) {
    return false;
  }
  return adminEmails.has(email.trim().toLowerCase());
}
