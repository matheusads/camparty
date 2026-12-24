import { describe, expect, it } from "vitest";
import { MAX_DISPLAY_NAME_LENGTH, validateDisplayName } from "./name";

describe("validateDisplayName", () => {
  it("aceita nome simples", () => {
    expect(validateDisplayName("Fernanda")).toEqual({ ok: true, value: "Fernanda" });
  });

  it("normaliza espaços nas pontas e internos", () => {
    expect(validateDisplayName("  João   Pedro  ")).toEqual({ ok: true, value: "João Pedro" });
  });

  it("aceita exatamente o máximo de caracteres", () => {
    const name = "a".repeat(MAX_DISPLAY_NAME_LENGTH);
    expect(validateDisplayName(name)).toEqual({ ok: true, value: name });
  });

  it("recusa vazio ou só espaços", () => {
    for (const input of ["", "   ", "\t\n"]) {
      const result = validateDisplayName(input);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error.length).toBeGreaterThan(0);
      }
    }
  });

  it("recusa acima do máximo de caracteres", () => {
    const result = validateDisplayName("a".repeat(MAX_DISPLAY_NAME_LENGTH + 1));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error).toContain(`${MAX_DISPLAY_NAME_LENGTH}`);
    }
  });

  it("mede o tamanho depois de normalizar (trim), não antes", () => {
    // 34 caracteres brutos → 30 após o trim → dentro do limite
    const raw = `  ${"a".repeat(MAX_DISPLAY_NAME_LENGTH)}  `;
    expect(validateDisplayName(raw).ok).toBe(true);
  });
});
