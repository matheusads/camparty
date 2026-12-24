import sharp from "sharp";
import { applyPreset, PRESETS, type PresetId } from "./presets";

/** Derivados (AGENTS.md §4): grid 400px, feed 2048px WebP q85. */
export const THUMB_MAX = 400;
export const FEED_MAX = 2048;
export const FEED_QUALITY = 85;

/** Timeout de cada render sharp — a Function tem 120s no total. */
const RENDER_TIMEOUT_SECONDS = 60;

/**
 * Guarda de memória: 80 MP ≈ 320 MB de RGBA crus — cabe nos 2 GiB da Function
 * com folga para o pipeline. iPhone atual entrega no máximo 48 MP. No HEIC o
 * cap é checado ANTES de decodificar (dims declaradas no header) — um
 * "decode bomb" (dimensões gigantes declaradas para estourar a memória na
 * alocação width×height×4) falha como erro comum, vira `failed` e não derruba
 * a Function.
 */
export const MAX_PIXELS = 80_000_000;

const HEIC_EXTENSIONS = new Set(["heic", "heif"]);
const HEIC_CONTENT_TYPES = new Set([
  "image/heic",
  "image/heif",
  "image/heic-sequence",
  "image/heif-sequence",
]);

/** HEIC/HEIF? — pela extensão do arquivo ou pelo contentType do objeto. */
export function isHeic(fileName?: string, contentType?: string): boolean {
  const ext = fileName?.split(".").pop()?.toLowerCase();
  if (ext !== undefined && fileName !== undefined && HEIC_EXTENSIONS.has(ext)) {
    return true;
  }
  return contentType !== undefined && HEIC_CONTENT_TYPES.has(contentType.toLowerCase());
}

export interface DecodedSource {
  /**
   * Bytes que o sharp consome: o próprio original, ou RGBA cru decodificado
   * de HEIC. Sem re-encode intermediário (§4: máxima fidelidade fim a fim).
   */
  data: Buffer;
  /** Presente só no caminho HEIC — pixels crus já orientados pelo libheif. */
  raw?: { width: number; height: number; channels: 4 };
}

/**
 * Por que uma dep extra para HEIC: os binários prebuilt do sharp não incluem
 * libde265 (HEVC) — decodificar HEIC exigiria libvips global compilada com
 * libheif+libde265 (documentação do sharp, seção "heif"). `heic-decode`
 * empacota o libheif como WASM: mesmo comportamento em macOS/linux/CI/Cloud
 * Functions, sem binário nativo para manter. Devolve RGBA cru que entra no
 * sharp direto — sem JPEG/PNG intermediário (zero perda extra e sem buffer
 * gigante de PNG em memória).
 *
 * Import lazy: só carrega o WASM (~10 MB) quando a foto é HEIC — ping e a
 * scheduled não pagam esse custo no cold start.
 *
 * Anti decode-bomb (review E5): o modo `all` do heic-decode expõe as
 * dimensões do image handle — lidas do header (ispe), SEM decodificar —
 * antes de alocar os pixels (a alocação width×height×4 acontece dentro de
 * decode(), ver lib.js do heic-decode). O cap MAX_PIXELS é checado aí:
 * HEIC com dimensões declaradas gigantes é recusado sem alocar nada.
 */
async function decodeHeic(input: Buffer): Promise<DecodedSource> {
  const { default: heicDecode } = await import("heic-decode");
  const images = await heicDecode.all({ buffer: input });
  try {
    const [main] = images;
    if (!main) {
      throw new Error("HEIF image not found");
    }
    if (main.width * main.height > MAX_PIXELS) {
      throw new Error(`HEIC grande demais para processar: ${main.width}x${main.height} px`);
    }
    const { width, height, data } = await main.decode();
    // `data` é uma view sobre a memória do WASM — copiar para um Buffer próprio.
    return { data: Buffer.from(data), raw: { width, height, channels: 4 } };
  } finally {
    images.dispose(); // libera os image handles do WASM, mesmo em erro
  }
}

/**
 * Normaliza a entrada para o sharp: HEIC/HEIF → RGBA cru; JPEG/PNG/WebP →
 * buffer original intacto.
 */
export async function decodeForPipeline(
  input: Buffer,
  source: { fileName?: string; contentType?: string },
): Promise<DecodedSource> {
  if (isHeic(source.fileName, source.contentType)) {
    return decodeHeic(input);
  }
  return { data: input };
}

function sharpOf(source: DecodedSource): sharp.Sharp {
  // failOn 'truncated' tolera warnings comuns de EXIF/cor, mas rejeita
  // arquivo truncado (§4: nenhuma foto perdida por pedantismo do decoder).
  const options: sharp.SharpOptions = { failOn: "truncated" };
  return source.raw
    ? sharp(source.data, { ...options, raw: source.raw })
    : sharp(source.data, options);
}

function resizeInside(image: sharp.Sharp, max: number): sharp.Sharp {
  // fit 'inside' preserva aspecto; withoutEnlargement nunca upscale.
  return image.resize(max, max, { fit: "inside", withoutEnlargement: true });
}

export interface RenderedDerivatives {
  thumb: Buffer;
  feed: Buffer;
  filtered?: Buffer;
}

const webpTimeout = (image: sharp.Sharp, quality?: number) =>
  image.timeout({ seconds: RENDER_TIMEOUT_SECONDS }).webp(quality ? { quality } : {});

/**
 * Gera os derivados a partir do original (§4): sempre renderizados do
 * original, uma única vez, sem re-compressão intermediária. `.rotate()`
 * aplica a orientação EXIF (no-op para o RGBA do HEIC, já orientado);
 * o default do sharp remove EXIF/GPS/ICC dos outputs (privacidade §4).
 *
 * Ordem por derivado: rotate → resize → preset → webp — o preset é pointwise,
 * então aplicar depois do resize é matematicamente equivalente e mais barato
 * (menos pixels), mantendo preview ≡ render.
 */
export async function renderDerivatives(
  input: Buffer,
  source: { fileName?: string; contentType?: string },
  presetId: PresetId,
): Promise<RenderedDerivatives> {
  const decoded = await decodeForPipeline(input, source);

  const thumb = await webpTimeout(resizeInside(sharpOf(decoded).rotate(), THUMB_MAX)).toBuffer();

  const feed = await webpTimeout(
    resizeInside(sharpOf(decoded).rotate(), FEED_MAX),
    FEED_QUALITY,
  ).toBuffer();

  if (presetId === "normal") {
    return { thumb, feed };
  }

  const filtered = await webpTimeout(
    applyPreset(resizeInside(sharpOf(decoded).rotate(), FEED_MAX), PRESETS[presetId].params),
    FEED_QUALITY,
  ).toBuffer();

  return { thumb, feed, filtered };
}
