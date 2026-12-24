import { describe, expect, it } from "vitest";
import { relativeTime } from "./relativeTime";

const NOW = Date.UTC(2027, 0, 8, 23, 0, 0); // 08/01/2027 23:00 UTC — a festa

const ago = (ms: number) => NOW - ms;

describe("relativeTime — legenda do feed (pt-BR, estilo Instagram)", () => {
  it("menos de 1 min → 'agora' (inclui clock skew futuro e null)", () => {
    expect(relativeTime(ago(30_000), NOW)).toBe("agora");
    expect(relativeTime(NOW + 5_000, NOW)).toBe("agora");
    expect(relativeTime(null, NOW)).toBe("agora");
    expect(relativeTime(Number.NaN, NOW)).toBe("agora");
  });

  it("minutos e horas", () => {
    expect(relativeTime(ago(5 * 60_000), NOW)).toBe("há 5 min");
    expect(relativeTime(ago(59 * 60_000), NOW)).toBe("há 59 min");
    expect(relativeTime(ago(3 * 3_600_000), NOW)).toBe("há 3 h");
    expect(relativeTime(ago(23 * 3_600_000), NOW)).toBe("há 23 h");
  });

  it("dias até 7; depois vira data curta", () => {
    expect(relativeTime(ago(2 * 86_400_000), NOW)).toBe("há 2 d");
    expect(relativeTime(ago(6 * 86_400_000), NOW)).toBe("há 6 d");
    // 10 dias antes de 08/01/2027 → 29/12/2026 (UTC, determinístico)
    expect(relativeTime(ago(10 * 86_400_000), NOW)).toBe("29 de dez");
    expect(relativeTime(ago(40 * 86_400_000), NOW)).toBe("29 de nov");
  });
});
