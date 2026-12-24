import { describe, expect, it } from "vitest";
import { isValidSlug, parseEventSlug, SLUG_MAX_LENGTH } from "./slug";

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
