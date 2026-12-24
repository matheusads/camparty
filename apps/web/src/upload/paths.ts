/**
 * Paths e metadados do upload (E4) — partes PURAS (sem Firebase).
 *
 * Contrato (AGENTS.md §4 + docs/data-model.md §3.3): o cliente cria o doc
 * ANTES do arquivo e sobe o original UMA única vez para
 * `originals/{eventId}/{uid}/{photoId}.{ext}` (rules create-only). A ext
 * deriva do nome/mime do arquivo — HEIC/HEIF incluídos nativamente no
 * `accept` para o iPhone entregar o original sem transcode.
 */

/** Accept do input file (AGENTS.md §4): HEIC nativo = original sem transcode. */
export const ACCEPT_ATTR = "image/heic,image/heif,image/jpeg,image/png,image/webp";

/** Limite técnico das rules do Storage (storage.rules: size < 25 MB). */
export const MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;

const EXT_BY_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/jpg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/heic": "heic",
  "image/heif": "heif",
};

const MIME_BY_EXT: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  heif: "image/heif",
};

function extFromName(name: string): string | null {
  const dot = name.lastIndexOf(".");
  if (dot <= 0 || dot === name.length - 1) {
    return null; // sem extensão, nome vazio ou ".heic" (nome vazio)
  }
  return name.slice(dot + 1).toLowerCase();
}

/**
 * Ext do arquivo: a do nome quando for de imagem conhecida (preserva
 * "IMG_1234.HEIC"); senão a derivada do MIME; null quando nenhuma das duas
 * identifica uma imagem suportada.
 */
export function extForFile(name: string, type: string): string | null {
  const byName = extFromName(name);
  if (byName !== null && MIME_BY_EXT[byName] !== undefined) {
    return byName;
  }
  if (type.startsWith("image/")) {
    return EXT_BY_MIME[type] ?? null;
  }
  return null;
}

/**
 * contentType gravado no Storage (rules exigem `image/*`): o do próprio
 * arquivo quando já for image/*, senão o derivado da ext — desktops
 * costumam entregar .HEIC sem MIME registrado.
 */
export function contentTypeForFile(name: string, type: string): string | null {
  if (type.startsWith("image/")) {
    return type;
  }
  const byName = extFromName(name);
  return byName !== null ? (MIME_BY_EXT[byName] ?? null) : null;
}

/** `originals/{eventId}/{uid}/{photoId}.{ext}` — caminho do original (§4). */
export function originalPath(parts: {
  eventId: string;
  uid: string;
  photoId: string;
  ext: string;
}): string {
  return `originals/${parts.eventId}/${parts.uid}/${parts.photoId}.${parts.ext}`;
}

export type FileAcceptance =
  { ok: true; ext: string; contentType: string } | { ok: false; reason: string };

/**
 * Validação no enqueue — espelha os guardrails técnicos das rules (§4):
 * tipo de imagem suportado e < 25 MB. Rejeitar aqui poupa um upload
 * furado (o Storage negaria no finalize, depois de subir os bytes).
 */
export function acceptFile(file: { name: string; type: string; size: number }): FileAcceptance {
  const ext = extForFile(file.name, file.type);
  const contentType = contentTypeForFile(file.name, file.type);
  if (ext === null || contentType === null) {
    return {
      ok: false,
      reason: "Formato não suportado — use JPEG, PNG, WebP, HEIC ou HEIF.",
    };
  }
  if (file.size <= 0) {
    return { ok: false, reason: "Arquivo vazio." };
  }
  if (file.size >= MAX_FILE_SIZE_BYTES) {
    // rules: size < 25 MB (estritamente) — 25 MB exatos são negados lá.
    return { ok: false, reason: "Foto grande demais — o máximo é 25 MB." };
  }
  return { ok: true, ext, contentType };
}
