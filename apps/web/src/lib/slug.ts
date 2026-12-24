const SUFFIX_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const SUFFIX_LENGTH = 4;
const BASE_MAX_LENGTH = 48;

/** Sufixo aleatório que torna o link do evento imprevisível (o link é a credencial). */
export function randomSuffix(length = SUFFIX_LENGTH): string {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => SUFFIX_ALPHABET[b % SUFFIX_ALPHABET.length] ?? "").join("");
}

/** "Meu Casamento!" -> "meu-casamento" (sem acentos, minúsculas, traços). */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, BASE_MAX_LENGTH);
}

/** Slug completo do evento: base escolhida pelo admin + sufixo, ex. "meu-casamento-k3x9". */
export function generateEventSlug(base: string): string {
  const baseSlug = slugify(base) || "evento";
  return `${baseSlug}-${randomSuffix()}`;
}
