import { describe, expect, it } from "vitest";
import { capImageSize } from "./editPhoto";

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
