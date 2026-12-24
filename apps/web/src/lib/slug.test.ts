import { describe, expect, it } from "vitest";
import {
  generateEventSlug,
  isValidSlug,
  parseEventSlug,
  randomSlugSuffix,
  SLUG_MAX_LENGTH,
  SLUG_SUFFIX_LENGTH,
  slugify,
} from "./slug";

describe("parseEventSlug", () => {
  it("extrai o slug de uma URL completa (com query e hash)", () => {
    expect(parseEventSlug("https://camparty-staging.web.app/e/meu-casamento-k3x9?utm=ig")).toBe(
      "meu-casamento-k3x9",
    );
    expect(parseEventSlug("https://camparty.web.app/e/festa-julia-9x2k#topo")).toBe(
      "festa-julia-9x2k",
    );
  });

  it("extrai o slug de um pathname puro", () => {
    expect(parseEventSlug("/e/meu-casamento-k3x9")).toBe("meu-casamento-k3x9");
  });

  it("extrai o slug de um caminho relativo (sem barra)", () => {
    expect(parseEventSlug("e/meu-casamento-k3x9")).toBe("meu-casamento-k3x9");
  });

  it("ignora espaços nas pontas", () => {
    expect(parseEventSlug("   /e/meu-casamento-k3x9\n")).toBe("meu-casamento-k3x9");
  });

  it("decodifica percent-encoding", () => {
    expect(parseEventSlug("/e/casamento%20k3x9")).toBe("casamento k3x9");
  });

  it("retorna null para caminhos que não são de evento", () => {
    expect(parseEventSlug("https://camparty.web.app/admin")).toBeNull();
    expect(parseEventSlug("/")).toBeNull();
    expect(parseEventSlug("/e")).toBeNull();
    expect(parseEventSlug("/e/")).toBeNull();
    expect(parseEventSlug("/e/a/extra")).toBe("a"); // pega o 1º segmento
  });

  it("retorna null para entrada vazia", () => {
    expect(parseEventSlug("")).toBeNull();
    expect(parseEventSlug("    ")).toBeNull();
  });
});

describe("isValidSlug", () => {
  it.each([
    ["meu-casamento-k3x9", true],
    ["festa-julia-9x2k", true],
    ["a", true],
    ["k3x9", true],
    ["a-b-c", true],
    ["Meu-Casamento", false], // maiúsculas
    ["-leading", false], // hífen no início
    ["trailing-", false], // hífen no fim
    ["duplo--hifen", false], // hífen duplicado
    ["espaco no meio", false], // espaço
    ["abraço-do-joão", false], // acento
    ["under_score", false], // underscore
    ["", false],
    ["x".repeat(SLUG_MAX_LENGTH), true],
    ["x".repeat(SLUG_MAX_LENGTH + 1), false],
  ])("isValidSlug(%j) → %s", (slug, expected) => {
    expect(isValidSlug(slug)).toBe(expected);
  });
});

describe("slugify — base do slug a partir do nome", () => {
  it.each([
    ["Casamento da Julia", "casamento-da-julia"],
    ["Casamento do João & Maria", "casamento-do-joao-maria"],
    ["  Festa   2027!! ", "festa-2027"],
    ["São João — edição 2", "sao-joao-edicao-2"],
    ["ÁÉÍÓÚ àèìòù çÇ", "aeiou-aeiou-cc"],
    ["😍🎉", ""],
    ["", ""],
    ["   ", ""],
    ["--__--", ""],
  ])("slugify(%j) → %j", (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });
});

describe("generateEventSlug — nome + sufixo aleatório curto", () => {
  it("base do nome + sufixo injetado", () => {
    expect(generateEventSlug("Casamento da Julia", "k3x9")).toBe("casamento-da-julia-k3x9");
    expect(generateEventSlug("Festa Beta", "9x2k")).toBe("festa-beta-9x2k");
  });

  it("nome que não gera base → slug é só o sufixo (ainda válido)", () => {
    expect(generateEventSlug("😍🎉", "k3x9")).toBe("k3x9");
    expect(generateEventSlug("", "k3x9")).toBe("k3x9");
    expect(isValidSlug(generateEventSlug("😍🎉", "k3x9"))).toBe(true);
  });

  it("sem sufixo injetado → sufixo aleatório novo a cada chamada", () => {
    const first = generateEventSlug("Casamento da Julia");
    expect(first).toMatch(/^casamento-da-julia-[a-z0-9]{4}$/);
    expect(generateEventSlug("Casamento da Julia")).not.toBe(first);
  });

  it("resultado é sempre um slug válido", () => {
    expect(isValidSlug(generateEventSlug("Casamento da Julia", "k3x9"))).toBe(true);
    expect(isValidSlug(generateEventSlug("Festa 2027", "9x2k"))).toBe(true);
  });

  it("nome comprido: base truncada para caber em SLUG_MAX_LENGTH", () => {
    const slug = generateEventSlug("x".repeat(120), "k3x9");
    expect(slug).toBe(`${"x".repeat(SLUG_MAX_LENGTH - 5)}-k3x9`);
    expect(slug.length).toBeLessThanOrEqual(SLUG_MAX_LENGTH);
    expect(isValidSlug(slug)).toBe(true);
  });

  it("truncar a base não deixa hífen sobrando no fim", () => {
    // base de 65 chars: o corte cai exatamente depois de um hífen
    const name = `${"a".repeat(54)}-${"b".repeat(10)}`;
    const slug = generateEventSlug(name, "k3x9");
    expect(slug).toBe(`${"a".repeat(54)}-k3x9`);
    expect(isValidSlug(slug)).toBe(true);
  });
});

describe("randomSlugSuffix", () => {
  it("tamanho default e alfabeto sem caracteres ambíguos", () => {
    for (let i = 0; i < 50; i++) {
      const suffix = randomSlugSuffix();
      expect(suffix).toHaveLength(SLUG_SUFFIX_LENGTH);
      expect(suffix).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{4}$/);
    }
  });

  it("tamanho injetável", () => {
    expect(randomSlugSuffix(6)).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{6}$/);
  });

  it("chamadas seguidas geram sufixos diferentes", () => {
    const suffixes = new Set(Array.from({ length: 20 }, () => randomSlugSuffix()));
    expect(suffixes.size).toBeGreaterThan(1);
  });
});
