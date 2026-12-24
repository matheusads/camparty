import { beforeEach, describe, expect, it, vi } from "vitest";
import { decodeForPipeline, MAX_PIXELS } from "./pipeline";

/**
 * Guarda HEIC anti decode-bomb (review E5), com heic-decode mockado: o modo
 * `all` expõe width/height do header sem decodificar — o teste controla as
 * dims declaradas e espia decode(), provando que o cap é checado ANTES de
 * alocar pixels. O caminho real (libheif WASM) é coberto em pipeline.test.mts.
 */
const heic = vi.hoisted(() => {
  const state = { width: 1200, height: 800 };
  const decode = vi.fn(async () => ({
    width: state.width,
    height: state.height,
    data: new Uint8Array(4),
  }));
  const dispose = vi.fn();
  return { state, decode, dispose };
});

vi.mock("heic-decode", () => {
  // Interop igual ao real: module.exports = one; module.exports.all = all.
  const decoder = Object.assign(
    vi.fn(async () => {
      throw new Error("modo one não é mais usado pelo pipeline");
    }),
    {
      all: vi.fn(async () =>
        Object.assign(
          [{ width: heic.state.width, height: heic.state.height, decode: heic.decode }],
          { dispose: heic.dispose },
        ),
      ),
    },
  );
  return { default: decoder, all: decoder.all };
});

/** Buffer qualquer — o mock de `all` não parseia bytes (o real sim). */
const fakeHeicBuffer = () => Buffer.from("bytes heic de mentira");

describe("decodeForPipeline — HEIC anti decode-bomb", () => {
  beforeEach(() => {
    heic.state.width = 1200;
    heic.state.height = 800;
    heic.decode.mockClear();
    heic.dispose.mockClear();
  });

  it("dims declaradas acima do cap: falha ANTES de decodificar/alocar", async () => {
    heic.state.width = 20_000;
    heic.state.height = 20_000; // 400 MP > 80 MP
    await expect(decodeForPipeline(fakeHeicBuffer(), { fileName: "p.heic" })).rejects.toThrow(
      /grande demais/,
    );
    expect(heic.decode).not.toHaveBeenCalled(); // pixels nunca alocados
    expect(heic.dispose).toHaveBeenCalledTimes(1); // handles liberados mesmo em erro
  });

  it("dims dentro do cap: decodifica e devolve raw RGBA para o sharp", async () => {
    const decoded = await decodeForPipeline(fakeHeicBuffer(), { fileName: "p.heic" });
    expect(heic.decode).toHaveBeenCalledTimes(1);
    expect(decoded.raw).toEqual({ width: 1200, height: 800, channels: 4 });
    expect(Buffer.isBuffer(decoded.data)).toBe(true);
    expect(heic.dispose).toHaveBeenCalledTimes(1);
  });

  it("exatamente no cap (80 MP) passa — o limite é >, não ≥", async () => {
    heic.state.width = 8_000;
    heic.state.height = MAX_PIXELS / 8_000; // 10.000 → 80 MP exatos
    const decoded = await decodeForPipeline(fakeHeicBuffer(), { fileName: "p.heic" });
    expect(heic.decode).toHaveBeenCalledTimes(1);
    expect(decoded.raw?.width).toBe(8_000);
  });
});
