import { describe, expect, it } from "vitest";
import {
  IMAGE_RETRY_TEXT,
  IMAGE_SAME_URL_RETRY_DELAYS_MS,
  IMAGE_UNAVAILABLE_TEXT,
  nextImageRetryStep,
} from "./imageRetry";

describe("nextImageRetryStep — retries antes de desistir da foto", () => {
  it("primeiras falhas repetem a mesma URL com espera crescente", () => {
    expect(nextImageRetryStep(1)).toEqual({
      kind: "same-url",
      delayMs: IMAGE_SAME_URL_RETRY_DELAYS_MS[0],
    });
    expect(nextImageRetryStep(2)).toEqual({
      kind: "same-url",
      delayMs: IMAGE_SAME_URL_RETRY_DELAYS_MS[1],
    });
  });

  it("na falha seguinte renova a URL (token pode ter mudado)", () => {
    expect(nextImageRetryStep(IMAGE_SAME_URL_RETRY_DELAYS_MS.length + 1)).toEqual({
      kind: "refresh-url",
    });
  });

  it("depois de renovar e falhar de novo, desiste com placeholder", () => {
    expect(nextImageRetryStep(IMAGE_SAME_URL_RETRY_DELAYS_MS.length + 2)).toEqual({
      kind: "give-up",
    });
    expect(nextImageRetryStep(99)).toEqual({ kind: "give-up" });
  });

  it("esperas são curtas e crescentes (não travam a grade)", () => {
    const delays = [...IMAGE_SAME_URL_RETRY_DELAYS_MS];
    expect(delays.length).toBeGreaterThanOrEqual(2);
    for (let i = 1; i < delays.length; i++) {
      expect(delays[i]).toBeGreaterThan(delays[i - 1]);
    }
    expect(Math.max(...delays)).toBeLessThanOrEqual(3000);
  });

  it("textos do placeholder são amigáveis", () => {
    expect(IMAGE_UNAVAILABLE_TEXT.length).toBeGreaterThan(5);
    expect(IMAGE_RETRY_TEXT.toLowerCase()).toContain("tentar");
  });
});
