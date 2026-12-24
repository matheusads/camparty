import { describe, expect, it } from "vitest";
import { generateEventSlug, randomSuffix, slugify } from "./slug";

describe("slugify", () => {
  it("normaliza acentos, minúsculas e separadores", () => {
    expect(slugify("Meu Casamento!")).toBe("meu-casamento");
    expect(slugify("Festa do João e Maria")).toBe("festa-do-joao-e-maria");
  });

  it("remove traços das pontas", () => {
    expect(slugify("--Festa--")).toBe("festa");
  });

  it("retorna vazio para entrada sem caracteres válidos", () => {
    expect(slugify("!!!")).toBe("");
  });
});

describe("randomSuffix", () => {
  it("usa apenas o alfabeto seguro", () => {
    expect(randomSuffix(6)).toMatch(/^[a-z0-9]{6}$/);
  });

  it("gera sufixos diferentes entre chamadas", () => {
    expect(randomSuffix()).not.toBe(randomSuffix());
  });
});

describe("generateEventSlug", () => {
  it("combina base slugificada com sufixo aleatório", () => {
    expect(generateEventSlug("Meu Casamento!")).toMatch(/^meu-casamento-[a-z0-9]{4}$/);
  });

  it("usa fallback quando a base não gera slug válido", () => {
    expect(generateEventSlug("!!!")).toMatch(/^evento-[a-z0-9]{4}$/);
  });
});
