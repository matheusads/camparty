import { describe, expect, it } from "vitest";
import { isAdminEmail, parseAdminEmails } from "./admin-claims";

describe("parseAdminEmails", () => {
  it("parseia CSV com espaços e case mistos", () => {
    expect(parseAdminEmails(" A@B.com , c@d.com ")).toEqual(new Set(["a@b.com", "c@d.com"]));
  });

  it("descarta entradas vazias e deduplica (case-insensitive)", () => {
    expect(parseAdminEmails("a@b.com,, , A@B.COM,")).toEqual(new Set(["a@b.com"]));
  });

  it("retorna set vazio para string vazia ou undefined", () => {
    expect(parseAdminEmails("")).toEqual(new Set());
    expect(parseAdminEmails(undefined)).toEqual(new Set());
  });
});

describe("isAdminEmail", () => {
  const admins = parseAdminEmails("Matheus@Example.com, other@example.com");

  it("casa ignorando case e espaços nas pontas", () => {
    expect(isAdminEmail("matheus@example.com", admins)).toBe(true);
    expect(isAdminEmail("  MATHEUS@example.COM ", admins)).toBe(true);
  });

  it("rejeita e-mail fora da lista", () => {
    expect(isAdminEmail("convidado@example.com", admins)).toBe(false);
  });

  it("rejeita e-mail ausente e lista vazia (anônimo / sem env)", () => {
    expect(isAdminEmail(undefined, admins)).toBe(false);
    expect(isAdminEmail(null, admins)).toBe(false);
    expect(isAdminEmail("", admins)).toBe(false);
    expect(isAdminEmail("matheus@example.com", new Set())).toBe(false);
  });
});
