import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { decodeForPipeline, isHeic, renderDerivatives } from "./pipeline.js";

/** JPEG com pixels reais e dimensões conhecidas, gerado em runtime com sharp. */
async function jpegFixture(
  width: number,
  height: number,
  options: { orientation?: number; gps?: boolean } = {},
): Promise<Buffer> {
  let image = sharp({
    create: { width, height, channels: 3, background: { r: 190, g: 110, b: 60 } },
  }).jpeg({ quality: 92 });
  if (options.gps) {
    image = image.withExif({
      IFD3: {
        GPSLatitudeRef: "N",
        GPSLatitude: "22/1 54/1 4300/100",
        GPSLongitudeRef: "W",
        GPSLongitude: "0/1 7/1 4366/100",
      },
    });
  }
  if (options.orientation) {
    image = image.withMetadata({ orientation: options.orientation });
  }
  return image.toBuffer();
}

async function meta(buffer: Buffer) {
  return sharp(buffer).metadata();
}

async function stats(buffer: Buffer) {
  return sharp(buffer).stats();
}

describe("isHeic", () => {
  it("detecta pela extensão ou pelo contentType", () => {
    expect(isHeic("p.heic")).toBe(true);
    expect(isHeic("p.HEIF")).toBe(true);
    expect(isHeic("p.jpg", "image/jpeg")).toBe(false);
    expect(isHeic(undefined, "image/heic")).toBe(true);
    expect(isHeic(undefined, "image/heif")).toBe(true);
    expect(isHeic("semextensao", undefined)).toBe(false);
    expect(isHeic(undefined, undefined)).toBe(false);
  });
});

describe("decodeForPipeline", () => {
  it("não copia o original quando não é HEIC (zero re-encode no caminho comum)", async () => {
    const input = await jpegFixture(64, 48);
    const decoded = await decodeForPipeline(input, { fileName: "p.jpg" });
    expect(decoded.data).toBe(input);
    expect(decoded.raw).toBeUndefined();
  });
});

describe("renderDerivatives — dimensões e formato", () => {
  it("thumb 400px e feed 2048px no lado maior, ambos WebP", async () => {
    const input = await jpegFixture(3000, 2000);
    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "normal");

    const thumb = await meta(out.thumb);
    expect(thumb.format).toBe("webp");
    expect(thumb.width).toBe(400);
    expect(thumb.height).toBe(267);

    const feed = await meta(out.feed);
    expect(feed.format).toBe("webp");
    expect(feed.width).toBe(2048);
    expect(feed.height).toBe(1365);
  });

  it("withoutEnlargement: original menor que o alvo não é ampliado", async () => {
    const input = await jpegFixture(300, 200);
    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "normal");

    expect(await meta(out.thumb)).toMatchObject({ width: 300, height: 200, format: "webp" });
    expect(await meta(out.feed)).toMatchObject({ width: 300, height: 200, format: "webp" });
  });

  it("rotação EXIF: orientation 6 (90° CW) vira a imagem antes do resize", async () => {
    const input = await jpegFixture(3000, 2000, { orientation: 6 });
    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "normal");

    // 3000x2000 girada 90° = 2000x3000 (paisagem → retrato)
    expect(await meta(out.thumb)).toMatchObject({ width: 267, height: 400 });
    expect(await meta(out.feed)).toMatchObject({ width: 1365, height: 2048 });
  });
});

describe("renderDerivatives — privacidade (§4)", () => {
  it("remove EXIF/GPS dos derivados", async () => {
    const input = await jpegFixture(3000, 2000, { gps: true });

    // sanity do fixture: o original TEM EXIF com GPS (tag GPSInfo 0x8825 no IFD0)
    const original = await meta(input);
    expect(original.exif).toBeTruthy();
    expect(original.exif?.includes(Buffer.from([0x25, 0x88]))).toBe(true);

    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "normal");
    expect((await meta(out.thumb)).exif).toBeUndefined();
    expect((await meta(out.feed)).exif).toBeUndefined();
  });
});

describe("renderDerivatives — presets", () => {
  it("normal não gera versão filtrada", async () => {
    const input = await jpegFixture(3000, 2000);
    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "normal");
    expect(out.filtered).toBeUndefined();
  });

  it("preset != normal renderiza a versão filtrada nas dimensões do feed", async () => {
    const input = await jpegFixture(3000, 2000);
    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "dourado");

    expect(out.filtered).toBeDefined();
    const filtered = await meta(out.filtered as Buffer);
    expect(filtered).toMatchObject({ format: "webp", width: 2048, height: 1365 });
    // e é de fato diferente do feed sem filtro
    expect(out.filtered?.equals(out.feed)).toBe(false);
  });

  it("P&B sai com canais iguais (grayscale de verdade)", async () => {
    const input = await jpegFixture(3000, 2000);
    const out = await renderDerivatives(input, { fileName: "p.jpg" }, "pb");
    expect(out.filtered).toBeDefined();

    const pb = await stats(out.filtered as Buffer);
    const [r, g, b] = pb.channels;
    expect(Math.abs(r.mean - g.mean)).toBeLessThan(1);
    expect(Math.abs(g.mean - b.mean)).toBeLessThan(1);

    // contraste do fixture original: RGB 190/110/60 — canais bem diferentes
    const base = await stats(out.feed);
    expect(base.channels[0].mean - base.channels[2].mean).toBeGreaterThan(20);
  });
});

describe("renderDerivatives — HEIC", () => {
  // Gerado com o sips do macOS (HEVC real em container HEIF, 1200x800) —
  // decodificado pelo mesmo libheif WASM que roda na Cloud Function.
  const heic = readFileSync(new URL("./fixtures/sample.heic", import.meta.url));

  it("decodifica HEIC via libheif e gera derivados WebP", async () => {
    const out = await renderDerivatives(heic, { fileName: "p.heic" }, "normal");

    expect(await meta(out.thumb)).toMatchObject({ format: "webp", width: 400, height: 267 });
    // 1200px < 2048px: withoutEnlargement mantém o tamanho original no feed
    expect(await meta(out.feed)).toMatchObject({ format: "webp", width: 1200, height: 800 });
  });

  it("detecta HEIC pelo contentType mesmo sem extensão, com preset", async () => {
    const out = await renderDerivatives(heic, { contentType: "image/heic" }, "pb");
    expect(out.filtered).toBeDefined();
    expect(await meta(out.thumb)).toMatchObject({ format: "webp", width: 400, height: 267 });
  });

  it("HEIC não-HEVC (bytes aleatórios) falha com erro claro, não silenciosamente", async () => {
    const garbage = Buffer.from("isto nao e um heic de verdade");
    await expect(renderDerivatives(garbage, { fileName: "p.heic" }, "normal")).rejects.toThrow();
  });
});
