/**
 * Validação do nome de exibição de convidados anônimos.
 *
 * O nome é gravado no doc da foto no upload (authorName) e aparece nos
 * destaques do álbum — nunca depender de lookup de usuário (AGENTS.md §4).
 */

export const MAX_DISPLAY_NAME_LENGTH = 30;

export type NameValidation = { ok: true; value: string } | { ok: false; error: string };

/**
 * Valida e normaliza (trim) o nome digitado.
 * Retorna mensagem de erro pronta para a UI — as partes puras não lançam.
 */
export function validateDisplayName(raw: string): NameValidation {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length === 0) {
    return { ok: false, error: "Digite seu nome para entrar." };
  }
  if (value.length > MAX_DISPLAY_NAME_LENGTH) {
    return {
      ok: false,
      error: `Nome muito longo — use até ${MAX_DISPLAY_NAME_LENGTH} caracteres.`,
    };
  }
  return { ok: true, value };
}
