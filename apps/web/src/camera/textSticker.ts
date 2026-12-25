/**
 * Texto livre sobre a foto na câmera ao vivo (efeito tipo sticker de
 * localização do Instagram, mas com texto livre) — partes PURAS.
 *
 * O desenho acontece no canvas DA CAPTURA (cliente): um `fillText` a mais
 * sobre o frame já desenhado — custo zero de rede/servidor, e o texto vira
 * parte da cena (o render final do preset no servidor aplica o filme sobre
 * ele como sobre o resto da foto). O preview na tela espelha tamanho/cor
 * via CSS (`cqw` do frame ≈ % da largura no canvas).
 */

export const MAX_STICKER_TEXT_LENGTH = 40;

/** Tamanho do texto como % da largura da imagem (slider da UI). */
export const STICKER_SIZE_MIN_PERCENT = 3;
export const STICKER_SIZE_MAX_PERCENT = 10;
export const STICKER_SIZE_DEFAULT_PERCENT = 5.5;

/** Paleta rápida do sticker (amostra + reforço de leitura sobre qualquer foto). */
export const TEXT_STICKER_COLORS = [
  { id: "branco", label: "Branco", value: "#ffffff" },
  { id: "preto", label: "Preto", value: "#14172b" },
  { id: "laranja", label: "Laranja CamParty", value: "#ff5f26" },
  { id: "dourado", label: "Dourado", value: "#d9a441" },
  { id: "rosa", label: "Rosa", value: "#f472b6" },
] as const;

export const DEFAULT_STICKER_COLOR = TEXT_STICKER_COLORS[0].value;

/** Normaliza o texto digitado: trim + espaços colapsados + teto de tamanho. */
export function normalizeStickerText(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").slice(0, MAX_STICKER_TEXT_LENGTH);
}

export interface StickerLayout {
  /** Fonte final (px no canvas) já encolhida para caber na largura. */
  fontPx: number;
  /** Caixa do sticker (borda arredondada ao redor do texto). */
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  /** Centro do texto (alinhamento middle/center no desenho). */
  textX: number;
  textY: number;
}

/**
 * Geometria do sticker a partir da largura medida do texto no tamanho-base:
 * encolhe a fonte até o texto caber em 86% da largura; caixa centrada na
 * horizontal e ancorada a 6% da base (como o sticker de localização).
 */
export function stickerLayout(args: {
  canvasWidth: number;
  canvasHeight: number;
  sizePercent: number;
  measuredWidth: number;
  /** Centro do sticker como fração da largura (0–1); ausente = centrado. */
  centerXFraction?: number;
  /** Centro do sticker como fração da altura; ausente = ancorado na base (6%). */
  centerYFraction?: number;
}): StickerLayout {
  const { canvasWidth, canvasHeight, sizePercent, measuredWidth } = args;
  const baseFontPx = (canvasWidth * sizePercent) / 100;
  const maxTextWidth = canvasWidth * 0.86;
  const scale = measuredWidth > 0 ? Math.min(1, maxTextWidth / measuredWidth) : 1;
  const fontPx = Math.max(baseFontPx * scale, baseFontPx * 0.3);
  const textWidth = measuredWidth * scale;
  const paddingX = fontPx * 0.7;
  const paddingY = fontPx * 0.45;
  const boxWidth = textWidth + paddingX * 2;
  const boxHeight = fontPx + paddingY * 2;
  const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), Math.max(min, max));
  const centerX =
    args.centerXFraction == null
      ? canvasWidth / 2
      : clamp(args.centerXFraction, 0, 1) * canvasWidth;
  const boxX = clamp(centerX - boxWidth / 2, 0, canvasWidth - boxWidth);
  const boxY =
    args.centerYFraction == null
      ? canvasHeight - boxHeight - canvasHeight * 0.06
      : clamp(args.centerYFraction * canvasHeight - boxHeight / 2, 0, canvasHeight - boxHeight);
  return {
    fontPx,
    boxX,
    boxY,
    boxWidth,
    boxHeight,
    textX: boxX + boxWidth / 2,
    textY: boxY + boxHeight / 2,
  };
}

/** Desenha o sticker (borda + texto) sobre o contexto já com o frame. */
export function drawTextSticker(
  context: CanvasRenderingContext2D,
  args: {
    text: string;
    color: string;
    sizePercent: number;
    centerXFraction?: number;
    centerYFraction?: number;
  },
): boolean {
  const text = normalizeStickerText(args.text);
  if (text.length === 0) {
    return false;
  }
  const { canvas } = context;
  const baseFontPx = (canvas.width * args.sizePercent) / 100;
  context.save();
  context.font = `700 ${baseFontPx}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const measuredWidth = context.measureText(text).width;
  const layout = stickerLayout({
    canvasWidth: canvas.width,
    canvasHeight: canvas.height,
    sizePercent: args.sizePercent,
    measuredWidth,
    centerXFraction: args.centerXFraction,
    centerYFraction: args.centerYFraction,
  });
  context.font = `700 ${layout.fontPx}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.shadowColor = "rgba(0, 0, 0, 0.35)";
  context.shadowBlur = layout.fontPx * 0.12;
  context.shadowOffsetY = layout.fontPx * 0.06;
  context.strokeStyle = args.color;
  context.fillStyle = args.color;
  context.lineWidth = Math.max(2, layout.fontPx * 0.06);
  context.beginPath();
  context.roundRect(
    layout.boxX,
    layout.boxY,
    layout.boxWidth,
    layout.boxHeight,
    layout.fontPx * 0.18,
  );
  context.stroke();
  context.fillText(text, layout.textX, layout.textY);
  context.restore();
  return true;
}
