import { drawPolaroidCapture, type PolaroidPan } from "./polaroid";
import { drawTextSticker } from "./textSticker";

/**
 * Renderização no cliente das fotos da GALERIA quando o usuário adiciona
 * texto e/ou moldura no editor. Sem efeitos de texto/polaroid o arquivo
 * original vai intocado (o preset é renderizado no servidor, como hoje).
 *
 * O canvas é limitado (long edge + pixels) porque o Safari/iOS derruba
 * canvas acima de ~16,7M px — foto de 48MP da galeria viraria tela preta.
 * O teto fica bem acima do derivado de feed (2048px), então o editor não
 * perde qualidade visível no álbum.
 */
export const EDIT_MAX_LONG_EDGE = 3600;
export const EDIT_MAX_PIXELS = 14_000_000;

export interface CappedSize {
  width: number;
  height: number;
}

/** Tipo real do arquivo pela assinatura de bytes (não pelo nome/MIME). */
export type PickedFileKind = "jpeg" | "png" | "webp" | "heic" | "heif" | "gif" | "unknown";

export interface PickedFileCheck {
  /** Os bytes estão legíveis no navegador (não vazio, acesso ao arquivo ok). */
  readable: boolean;
  size: number;
  kind: PickedFileKind;
}

function detectKind(bytes: Uint8Array): PickedFileKind {
  const text = (start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (text(0, 4) === "\x89PNG") {
    return "png";
  }
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") {
    return "webp";
  }
  if (text(4, 8) === "ftyp") {
    const brand = text(8, 12);
    if (brand === "avif") {
      return "heif";
    }
    if (["heic", "heix", "hevc", "hevx", "heim", "heis", "mif1", "msf1"].includes(brand)) {
      return "heic";
    }
  }
  if (text(0, 4) === "GIF8") {
    return "gif";
  }
  return "unknown";
}

/**
 * Confere o arquivo que o usuário escolheu na galeria ANTES de tentar
 * mostrar/publicar: arquivos de provedores de nuvem podem chegar vazios ou
 * ilegíveis no navegador (prévia quebrada e upload furado). Lê só o começo
 * do arquivo — sem carregar a foto inteira na memória.
 */
export async function inspectPickedFile(file: Blob): Promise<PickedFileCheck> {
  try {
    if (file.size <= 0) {
      return { readable: false, size: file.size, kind: "unknown" };
    }
    const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
    return { readable: head.length > 0, size: file.size, kind: detectKind(head) };
  } catch {
    return { readable: false, size: file.size, kind: "unknown" };
  }
}

/** O servidor decodifica estes formatos (pipeline sharp/libheif). */
export function isServerSupportedKind(kind: PickedFileKind): boolean {
  return kind === "jpeg" || kind === "png" || kind === "webp" || kind === "heic" || kind === "heif";
}

/** Quanto esperar a prévia antes de assumir que o aparelho não vai exibi-la. */
export const PREVIEW_TIMEOUT_MS = 8000;

export type PreviewNotice =
  | { kind: "none" }
  | { kind: "publishable"; title: string; detail: string }
  | { kind: "blocked"; title: string; detail: string };

/**
 * O que dizer quando a prévia do editor não apareceu (erro ao decodificar
 * ou demora além do limite). Arquivo legível em formato que o servidor
 * decodifica → ainda dá para publicar o original; senão, explicar e pedir
 * outra foto. Nunca deixar o usuário diante de um ícone quebrado.
 */
export function previewNotice(args: {
  previewUnavailable: boolean;
  timedOut: boolean;
  fileCheck: PickedFileCheck | null;
}): PreviewNotice {
  if (!args.previewUnavailable) {
    return { kind: "none" };
  }
  const check = args.fileCheck;
  if (check?.readable === true && isServerSupportedKind(check.kind)) {
    const detail = "Sem problema: dá para publicá-la normalmente, só sem texto ou moldura.";
    if (check.kind === "heic" || check.kind === "heif") {
      return {
        kind: "publishable",
        title: "Este aparelho não consegue mostrar esta foto no navegador (formato HEIF).",
        detail,
      };
    }
    return {
      kind: "publishable",
      title: args.timedOut
        ? "A prévia desta foto está demorando neste aparelho."
        : "Este aparelho não conseguiu mostrar a prévia desta foto.",
      detail,
    };
  }
  return {
    kind: "blocked",
    title: "Não foi possível abrir esta foto neste aparelho.",
    detail:
      "Escolha de novo pela galeria. Se a foto estiver só na nuvem, baixe-a no aparelho antes.",
  };
}

export function capImageSize(
  width: number,
  height: number,
  maxLongEdge: number = EDIT_MAX_LONG_EDGE,
  maxPixels: number = EDIT_MAX_PIXELS,
): CappedSize {
  if (width <= 0 || height <= 0) {
    return { width: 1, height: 1 };
  }
  const scale = Math.min(
    1,
    maxLongEdge / Math.max(width, height),
    Math.sqrt(maxPixels / (width * height)),
  );
  return {
    width: Math.max(1, Math.floor(width * scale)),
    height: Math.max(1, Math.floor(height * scale)),
  };
}

export interface RenderEditedPhotoOptions {
  text?: string;
  color?: string;
  sizePercent?: number;
  centerXFraction?: number;
  centerYFraction?: number;
  polaroidPan?: PolaroidPan;
}

/** Desenha a imagem (com teto) + efeitos no canvas e devolve o JPEG. */
export async function renderEditedPhoto(
  image: HTMLImageElement,
  options: RenderEditedPhotoOptions,
): Promise<Blob | null> {
  const capped = capImageSize(image.naturalWidth, image.naturalHeight);
  const sourceCanvas = document.createElement("canvas");
  sourceCanvas.width = capped.width;
  sourceCanvas.height = capped.height;
  const sourceContext = sourceCanvas.getContext("2d");
  if (sourceContext === null) {
    return null;
  }
  sourceContext.drawImage(image, 0, 0, capped.width, capped.height);

  let canvas: HTMLCanvasElement = sourceCanvas;
  let context: CanvasRenderingContext2D = sourceContext;
  if (options.polaroidPan) {
    const target = document.createElement("canvas");
    const targetContext = target.getContext("2d");
    if (targetContext === null) {
      return null;
    }
    const drawn = drawPolaroidCapture(
      targetContext,
      { source: sourceCanvas, width: capped.width, height: capped.height },
      {
        pan: options.polaroidPan,
        caption: options.text
          ? {
              text: options.text,
              color: options.color ?? "#14172b",
              sizePercent: options.sizePercent ?? 5.5,
            }
          : undefined,
      },
    );
    if (!drawn) {
      return null;
    }
    canvas = target;
    context = targetContext;
  } else if (options.text) {
    drawTextSticker(context, {
      text: options.text,
      color: options.color ?? "#ffffff",
      sizePercent: options.sizePercent ?? 5.5,
      centerXFraction: options.centerXFraction,
      centerYFraction: options.centerYFraction,
    });
  }

  return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
}
