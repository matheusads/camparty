import { describe, expect, it } from "vitest";
import { isOrphaned, ORPHAN_TTL_HOURS, orphanCutoff } from "./orphans";

const HOUR = 3_600_000;

describe("orphanCutoff", () => {
  it("devolve o limite de 48h atrás", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    expect(orphanCutoff(now).getTime()).toBe(now.getTime() - 48 * HOUR);
    expect(ORPHAN_TTL_HOURS).toBe(48);
  });

  it("aceita TTL customizado", () => {
    const now = new Date("2026-12-24T04:00:00Z");
    expect(orphanCutoff(now, 24).getTime()).toBe(now.getTime() - 24 * HOUR);
  });
});

describe("isOrphaned", () => {
  const now = new Date("2026-12-24T04:00:00Z");

  it("false para upload recente (47h atrás)", () => {
    expect(isOrphaned(new Date(now.getTime() - 47 * HOUR), now)).toBe(false);
  });

  it("false exatamente no limite de 48h (só >48h é órfão)", () => {
    expect(isOrphaned(new Date(now.getTime() - 48 * HOUR), now)).toBe(false);
  });

  it("true depois de 48h", () => {
    expect(isOrphaned(new Date(now.getTime() - 48 * HOUR - 1), now)).toBe(true);
    expect(isOrphaned(new Date(now.getTime() - 3 * 24 * HOUR), now)).toBe(true);
  });

  it("true para createdAt ausente ou inválido — não dá para provar que é recente", () => {
    expect(isOrphaned(undefined, now)).toBe(true);
    expect(isOrphaned(null, now)).toBe(true);
    expect(isOrphaned(new Date("não é data"), now)).toBe(true);
  });
});
