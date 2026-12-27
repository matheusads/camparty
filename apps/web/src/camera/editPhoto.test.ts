import { describe, expect, it } from "vitest";
import { capImageSize, inspectPickedFile, isServerSupportedKind } from "./editPhoto";

describe("inspectPickedFile — arquivo escolhido na galeria", () => {
  const blob = (bytes: number[]) => new Blob([new Uint8Array(bytes)]);
  const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));

  it("reconhece JPEG, PNG e WebP pela assinatura", async () => {
    expect((await inspectPickedFile(blob([0xff, 0xd8, 0xff, 0xe0, 0, 0]))).kind).toBe("jpeg");
    expect((await inspectPickedFile(blob([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]))).kind).toBe("png");
    const webp = ascii("RIFF").concat([0, 0, 0, 0], ascii("WEBP"));
    expect((await inspectPickedFile(blob(webp))).kind).toBe("webp");
  });

  it("reconhece HEIC/HEIF (iPhone e câmeras em alta eficiência)", async () => {
    const ftyp = [0, 0, 0, 0x18, ...ascii("ftyp")];
    expect((await inspectPickedFile(blob(ftyp.concat(ascii("heic"))))).kind).toBe("heic");
    expect((await inspectPickedFile(blob(ftyp.concat(ascii("avif"))))).kind).toBe("heif");
  });

  it("arquivo vazio é ilegível; conteúdo desconhecido não quebra", async () => {
    expect(await inspectPickedFile(new Blob([]))).toEqual({
      readable: false,
      size: 0,
      kind: "unknown",
    });
    const check = await inspectPickedFile(blob([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]));
    expect(check).toMatchObject({ readable: true, kind: "unknown" });
  });

  it("o servidor aceita os formatos de foto, mas não GIF/desconhecido", () => {
    expect(isServerSupportedKind("jpeg")).toBe(true);
    expect(isServerSupportedKind("heic")).toBe(true);
    expect(isServerSupportedKind("gif")).toBe(false);
    expect(isServerSupportedKind("unknown")).toBe(false);
  });
});

describe("capImageSize — teto seguro de canvas para o editor", () => {
  it("imagem pequena fica intacta", () => {
    expect(capImageSize(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("foto 48MP paisagem reduz pelo lado maior (3600)", () => {
    const capped = capImageSize(8000, 6000);
    expect(Math.max(capped.width, capped.height)).toBe(3600);
    expect(capped.width * capped.height).toBeLessThanOrEqual(14_000_000);
  });

  it("quadrada grande reduz pelo teto de pixels, não estoura o canvas do iOS", () => {
    const capped = capImageSize(6000, 6000);
    expect(capped.width * capped.height).toBeLessThanOrEqual(14_000_000);
    expect(capped.width).toBe(capped.height);
  });

  it("dimensões inválidas viram 1×1 (nunca 0)", () => {
    expect(capImageSize(0, 0)).toEqual({ width: 1, height: 1 });
  });
});
