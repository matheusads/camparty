/**
 * Moldura polaroid na câmera — matemática PURA do recorte (pan) e do canvas.
 *
 * A moldura é fixa na tela; o usuário arrasta a FOTO dentro dela para
 * enquadrar (como editar um crop). O preview usa `object-fit: cover` +
 * `object-position` (pan em frações 0–1); a captura recorta a mesma fração
 * do frame do vídeo e desenha sobre o canvas polaroid (borda branca, base
 * grossa para a legenda). Manter preview e captura na mesma geometria é o
 * ponto deste módulo.
 */

/** Proporção da janela da foto dentro da moldura (retrato 4:5). */
export const POLAROID_WINDOW_ASPECT = 0.8;

export interface PolaroidPan {
  /** Centro da janela sobre a foto, em fração 0–1 (0.5 = centro). */
  x: number;
  y: number;
}

export const POLAROID_CENTER_PAN: PolaroidPan = { x: 0.5, y: 0.5 };

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export function polaroidPanFromDrag(args: {
  startPan: PolaroidPan;
  deltaXPx: number;
  deltaYPx: number;
  frameWidthPx: number;
  frameHeightPx: number;
  visibleFractionW: number;
  visibleFractionH: number;
}): PolaroidPan {
  const overflowX = 1 - args.visibleFractionW;
  const overflowY = 1 - args.visibleFractionH;
  // Arrastar a foto para a direita revela a esquerda dela: o pan (posição
  // da janela sobre a foto) anda no sentido contrário ao dedo. Sem
  // overflow numa dimensão (foto já cabe inteira), o pan não se move.
  const nextX =
    overflowX <= 0 || args.frameWidthPx <= 0
      ? args.startPan.x
      : clamp01(args.startPan.x - args.deltaXPx / (args.frameWidthPx * overflowX));
  const nextY =
    overflowY <= 0 || args.frameHeightPx <= 0
      ? args.startPan.y
      : clamp01(args.startPan.y - args.deltaYPx / (args.frameHeightPx * overflowY));
  return { x: nextX, y: nextY };
}

/** Fração do vídeo visível na janela (cover): uma dimensão é sempre 1. */
export function polaroidVisibleFraction(
  videoWidth: number,
  videoHeight: number,
  windowAspect: number = POLAROID_WINDOW_ASPECT,
): { w: number; h: number } {
  if (videoWidth <= 0 || videoHeight <= 0) {
    return { w: 1, h: 1 };
  }
  const videoAspect = videoWidth / videoHeight;
  return videoAspect > windowAspect
    ? { w: windowAspect / videoAspect, h: 1 }
    : { w: 1, h: videoAspect / windowAspect };
}

export interface PolaroidSourceRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/** Retângulo-fonte do vídeo que o preview (object-position) está mostrando. */
export function polaroidSourceRect(
  videoWidth: number,
  videoHeight: number,
  pan: PolaroidPan,
  windowAspect: number = POLAROID_WINDOW_ASPECT,
): PolaroidSourceRect {
  const visible = polaroidVisibleFraction(videoWidth, videoHeight, windowAspect);
  const sw = videoWidth * visible.w;
  const sh = videoHeight * visible.h;
  return {
    sx: (videoWidth - sw) * clamp01(pan.x),
    sy: (videoHeight - sh) * clamp01(pan.y),
    sw,
    sh,
  };
}

export interface PolaroidCanvasSize {
  width: number;
  height: number;
  /** Retângulo da foto dentro do canvas polaroid. */
  contentX: number;
  contentY: number;
  contentWidth: number;
  contentHeight: number;
  /** Área da legenda (base grossa clássica). */
  captionY: number;
  captionHeight: number;
}

/**
 * Tamanho do canvas polaroid para um frame de vídeo: a altura do conteúdo
 * é a altura visível da fonte; bordas de 5% dos lados/topo e 22% embaixo.
 */
export function polaroidCanvasSize(
  videoWidth: number,
  videoHeight: number,
  pan: PolaroidPan,
  windowAspect: number = POLAROID_WINDOW_ASPECT,
): PolaroidCanvasSize {
  const source = polaroidSourceRect(videoWidth, videoHeight, pan, windowAspect);
  const contentHeight = Math.round(source.sh);
  const contentWidth = Math.round(contentHeight * windowAspect);
  const borderX = Math.round(contentWidth * 0.05);
  const borderTop = borderX;
  const borderBottom = Math.round(contentWidth * 0.22);
  return {
    width: contentWidth + borderX * 2,
    height: contentHeight + borderTop + borderBottom,
    contentX: borderX,
    contentY: borderTop,
    contentWidth,
    contentHeight,
    captionY: borderTop + contentHeight,
    captionHeight: borderBottom,
  };
}

export interface PolaroidCaption {
  text: string;
  color: string;
  sizePercent: number;
}

export interface PolaroidMediaSource {
  source: CanvasImageSource;
  width: number;
  height: number;
}

/**
 * Desenha a foto polaroid completa no canvas (fundo branco, recorte da foto
 * na janela e legenda manuscrita na base quando há texto). A fonte pode ser
 * o `<video>` da câmera ou uma imagem da galeria já decodificada.
 */
export function drawPolaroidCapture(
  context: CanvasRenderingContext2D,
  media: PolaroidMediaSource,
  args: { pan: PolaroidPan; caption?: PolaroidCaption },
): boolean {
  if (media.width <= 0 || media.height <= 0) {
    return false;
  }
  const canvas = context.canvas;
  const frame = polaroidCanvasSize(media.width, media.height, args.pan);
  canvas.width = frame.width;
  canvas.height = frame.height;
  const source = polaroidSourceRect(media.width, media.height, args.pan);

  context.save();
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, frame.width, frame.height);
  context.drawImage(
    media.source,
    source.sx,
    source.sy,
    source.sw,
    source.sh,
    frame.contentX,
    frame.contentY,
    frame.contentWidth,
    frame.contentHeight,
  );

  const captionText = args.caption?.text.trim();
  if (captionText) {
    const baseFontPx = (frame.width * (args.caption?.sizePercent ?? 5.5)) / 100;
    context.font = `600 ${baseFontPx}px "Segoe Script", "Bradley Hand", cursive`;
    const measured = context.measureText(captionText).width;
    const maxWidth = frame.contentWidth * 0.9;
    const fontPx = measured > maxWidth ? baseFontPx * (maxWidth / measured) : baseFontPx;
    context.font = `600 ${fontPx}px "Segoe Script", "Bradley Hand", cursive`;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillStyle = args.caption?.color ?? "#14172b";
    context.fillText(captionText, frame.width / 2, frame.captionY + frame.captionHeight / 2);
  }
  context.restore();
  return true;
}
