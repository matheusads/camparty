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
