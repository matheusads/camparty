import { describe, expect, it } from "vitest";
import {
  DEFAULT_STICKER_COLOR,
  drawTextSticker,
  MAX_STICKER_TEXT_LENGTH,
  normalizeStickerText,
  STICKER_SIZE_DEFAULT_PERCENT,
  stickerLayout,
  TEXT_STICKER_COLORS,
} from "./textSticker";

describe("normalizeStickerText", () => {
  it("trim + espaços colapsados", () => {
    expect(normalizeStickerText("  Campinas,   2027  ")).toBe("Campinas, 2027");
  });

  it("vazio/só espaços → vazio (sem sticker)", () => {
    expect(normalizeStickerText("   ")).toBe("");
    expect(normalizeStickerText("")).toBe("");
  });

  it("respeita o teto de tamanho", () => {
    expect(normalizeStickerText("x".repeat(100))).toHaveLength(MAX_STICKER_TEXT_LENGTH);
  });
});

describe("stickerLayout — geometria no canvas", () => {
  it("texto curto: fonte cheia, caixa centrada e ancorada na base", () => {
    const layout = stickerLayout({
      canvasWidth: 1000,
      canvasHeight: 2000,
      sizePercent: 5,
      measuredWidth: 300,
    });
    expect(layout.fontPx).toBe(50); // 5% de 1000
    expect(layout.boxX).toBeCloseTo((1000 - layout.boxWidth) / 2);
    expect(layout.boxY + layout.boxHeight).toBeCloseTo(2000 - 2000 * 0.06);
    expect(layout.textX).toBe(500);
  });

  it("texto longo: fonte encolhe para caber em 86% da largura", () => {
    const layout = stickerLayout({
      canvasWidth: 1000,
      canvasHeight: 1000,
      sizePercent: 10, // base 100px
      measuredWidth: 2000, // precisaria de 200% → encolhe p/ 860px de texto
    });
    expect(layout.fontPx).toBeCloseTo(43); // 100 * (860/2000)
    expect(layout.boxWidth).toBeLessThanOrEqual(1000);
  });

  it("measuredWidth 0 (medição indisponível) não quebra nem zera a fonte", () => {
    const layout = stickerLayout({
      canvasWidth: 800,
      canvasHeight: 600,
      sizePercent: 5,
      measuredWidth: 0,
    });
    expect(layout.fontPx).toBe(40);
  });

  it("centro customizado (arraste) posiciona a caixa e respeita as bordas", () => {
    const meio = stickerLayout({
      canvasWidth: 1000,
      canvasHeight: 2000,
      sizePercent: 5,
      measuredWidth: 300,
      centerXFraction: 0.25,
      centerYFraction: 0.25,
    });
    expect(meio.textX).toBe(250);
    expect(meio.textY).toBe(500);

    const canto = stickerLayout({
      canvasWidth: 1000,
      canvasHeight: 2000,
      sizePercent: 5,
      measuredWidth: 300,
      centerXFraction: 0,
      centerYFraction: 0,
    });
    expect(canto.boxX).toBeGreaterThanOrEqual(0);
    expect(canto.boxY).toBeGreaterThanOrEqual(0);

    const oposto = stickerLayout({
      canvasWidth: 1000,
      canvasHeight: 2000,
      sizePercent: 5,
      measuredWidth: 300,
      centerXFraction: 1,
      centerYFraction: 1,
    });
    expect(oposto.boxX + oposto.boxWidth).toBeLessThanOrEqual(1000);
    expect(oposto.boxY + oposto.boxHeight).toBeLessThanOrEqual(2000);
  });
});

describe("drawTextSticker — desenho no canvas (ctx fake)", () => {
  function fakeCtx(canvasWidth = 1000, canvasHeight = 2000) {
    const calls: string[] = [];
    const ctx = {
      canvas: { width: canvasWidth, height: canvasHeight },
      font: "",
      fillStyle: "",
      strokeStyle: "",
      lineWidth: 0,
      textAlign: "",
      textBaseline: "",
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetY: 0,
      save: () => calls.push("save"),
      restore: () => calls.push("restore"),
      beginPath: () => calls.push("beginPath"),
      roundRect: (...args: unknown[]) => calls.push(`roundRect:${args.join(",")}`),
      stroke: () => calls.push("stroke"),
      fillText: (text: string) => calls.push(`fillText:${text}`),
      measureText: (text: string) => {
        // largura fictícia: ~0,6em por caractere no tamanho-base do font atual
        const match = /(\d+(?:\.\d+)?)px/.exec(ctx.font);
        const px = match ? Number(match[1]) : 0;
        return { width: text.length * px * 0.6 };
      },
    };
    return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
  }

  it("desenha borda + texto e devolve true", () => {
    const { ctx, calls } = fakeCtx();
    expect(drawTextSticker(ctx, { text: "Campinas", color: "#ffffff", sizePercent: 5 })).toBe(true);
    expect(calls.some((c) => c === "fillText:Campinas")).toBe(true);
    expect(calls.some((c) => c.startsWith("roundRect:"))).toBe(true);
    expect(calls).toContain("stroke");
  });

  it("texto vazio não desenha nada e devolve false", () => {
    const { ctx, calls } = fakeCtx();
    expect(drawTextSticker(ctx, { text: "   ", color: "#ffffff", sizePercent: 5 })).toBe(false);
    expect(calls).toEqual([]);
  });
});

describe("paleta/tamanho padrão", () => {
  it("cor padrão é a primeira da paleta; tamanho padrão dentro da faixa", () => {
    expect(DEFAULT_STICKER_COLOR).toBe(TEXT_STICKER_COLORS[0].value);
    expect(STICKER_SIZE_DEFAULT_PERCENT).toBeGreaterThanOrEqual(3);
    expect(STICKER_SIZE_DEFAULT_PERCENT).toBeLessThanOrEqual(10);
  });
});
