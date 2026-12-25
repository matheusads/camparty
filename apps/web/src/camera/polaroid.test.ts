import { describe, expect, it } from "vitest";
import {
  drawPolaroidCapture,
  POLAROID_CENTER_PAN,
  polaroidCanvasSize,
  polaroidPanFromDrag,
  polaroidSourceRect,
  polaroidVisibleFraction,
} from "./polaroid";

describe("polaroidVisibleFraction — cover na janela 4:5", () => {
  it("vídeo paisagem (16:9): mostra faixa central vertical", () => {
    const visible = polaroidVisibleFraction(3840, 2160);
    expect(visible.h).toBe(1);
    expect(visible.w).toBeCloseTo(0.8 / (3840 / 2160));
  });

  it("vídeo retrato (3:4): mostra faixa horizontal quase inteira", () => {
    const visible = polaroidVisibleFraction(1080, 1440);
    expect(visible.w).toBe(1);
    expect(visible.h).toBeCloseTo(0.75 / 0.8);
  });

  it("dimensões inválidas não quebram", () => {
    expect(polaroidVisibleFraction(0, 0)).toEqual({ w: 1, h: 1 });
  });
});

describe("polaroidSourceRect — mesma geometria do object-position", () => {
  it("pan centro (0.5, 0.5) recorta o centro da paisagem", () => {
    const rect = polaroidSourceRect(3840, 2160, POLAROID_CENTER_PAN);
    expect(rect.sh).toBe(2160);
    expect(rect.sx).toBeCloseTo((3840 - rect.sw) / 2);
    expect(rect.sy).toBe(0);
  });

  it("pan nos cantos encosta nas bordas sem sair da foto", () => {
    const left = polaroidSourceRect(3840, 2160, { x: 0, y: 0.5 });
    expect(left.sx).toBe(0);
    const right = polaroidSourceRect(3840, 2160, { x: 1, y: 0.5 });
    expect(right.sx + right.sw).toBeCloseTo(3840);
  });
});

describe("polaroidPanFromDrag — arrastar a foto dentro da moldura fixa", () => {
  const visible = polaroidVisibleFraction(3840, 2160); // w≈0.45, h=1

  it("arrastar para a direita move a janela para a esquerda da foto", () => {
    const overflowPx = 400 * (1 - visible.w);
    const pan = polaroidPanFromDrag({
      startPan: POLAROID_CENTER_PAN,
      deltaXPx: overflowPx * 0.25,
      deltaYPx: 0,
      frameWidthPx: 400,
      frameHeightPx: 500,
      visibleFractionW: visible.w,
      visibleFractionH: visible.h,
    });
    expect(pan.x).toBeCloseTo(0.25);
    expect(pan.y).toBe(0.5); // sem overflow vertical: não se move
  });

  it("arrastar além do limite prende no canto (clamp)", () => {
    const pan = polaroidPanFromDrag({
      startPan: POLAROID_CENTER_PAN,
      deltaXPx: 100000,
      deltaYPx: -100000,
      frameWidthPx: 400,
      frameHeightPx: 500,
      visibleFractionW: 0.45,
      visibleFractionH: 0.9,
    });
    expect(pan.x).toBe(0);
    expect(pan.y).toBe(1);
  });
});

describe("polaroidCanvasSize — canvas final com bordas", () => {
  it("base grossa maior que as laterais; proporção final ~0,72", () => {
    const size = polaroidCanvasSize(3840, 2160, POLAROID_CENTER_PAN);
    expect(size.contentWidth).toBe(1728); // 2160 * 0.8
    expect(size.contentHeight).toBe(2160);
    expect(size.captionHeight).toBeGreaterThan(size.contentX);
    expect(size.width).toBe(size.contentWidth + size.contentX * 2);
    expect(size.width / size.height).toBeCloseTo(0.72, 1);
  });
});

describe("drawPolaroidCapture — desenho com ctx fake", () => {
  function fakeCtx() {
    const calls: string[] = [];
    const ctx = {
      canvas: { width: 0, height: 0 },
      font: "",
      fillStyle: "",
      textAlign: "",
      textBaseline: "",
      save: () => calls.push("save"),
      restore: () => calls.push("restore"),
      fillRect: (...args: unknown[]) => calls.push(`fillRect:${args.join(",")}`),
      drawImage: (...args: unknown[]) => calls.push(`drawImage:${args.length}`),
      fillText: (text: string) => calls.push(`fillText:${text}`),
      measureText: (text: string) => {
        const match = /(\d+(?:\.\d+)?)px/.exec(ctx.font);
        const px = match ? Number(match[1]) : 0;
        return { width: text.length * px * 0.5 };
      },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }

  const fakeVideo = {
    source: {} as CanvasImageSource,
    width: 3840,
    height: 2160,
  };

  it("pinta o branco, recorta a foto e escreve a legenda na base", () => {
    const { ctx, calls } = fakeCtx();
    const ok = drawPolaroidCapture(ctx, fakeVideo, {
      pan: { x: 0.25, y: 0.5 },
      caption: { text: "Campinas, 2027", color: "#ff5f26", sizePercent: 5.5 },
    });
    expect(ok).toBe(true);
    expect(ctx.canvas.width).toBeGreaterThan(0);
    expect(calls.some((c) => c.startsWith("fillRect:0,0"))).toBe(true);
    expect(calls.some((c) => c.startsWith("drawImage:9"))).toBe(true);
    expect(calls).toContain("fillText:Campinas, 2027");
  });

  it("sem legenda e sem vídeo válido não quebra", () => {
    const { ctx, calls } = fakeCtx();
    expect(drawPolaroidCapture(ctx, fakeVideo, { pan: POLAROID_CENTER_PAN })).toBe(true);
    expect(calls.some((c) => c.startsWith("fillText"))).toBe(false);
    expect(
      drawPolaroidCapture(
        ctx,
        { source: {} as CanvasImageSource, width: 0, height: 0 },
        {
          pan: POLAROID_CENTER_PAN,
        },
      ),
    ).toBe(false);
  });
});
