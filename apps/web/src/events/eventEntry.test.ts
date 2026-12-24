import { describe, expect, it } from "vitest";
import {
  canAttemptJoin,
  deriveEventView,
  type EventAuthStatus,
  type EventLookup,
  eventRoute,
  eventSummaryFromDoc,
  type MembershipStatus,
} from "./eventEntry";

const EVENT = {
  eventId: "festa-beta-x7k2",
  name: "Festa Beta",
  photoCount: 3,
  photographerCount: 2,
} as const;

const found = (): EventLookup => ({ status: "found", event: { ...EVENT } });

describe("deriveEventView — decisões de estado da entrada por link", () => {
  it.each([
    // slug inválido vence tudo, qualquer estado de auth/membership
    [
      "invalid-slug, deslogado",
      { status: "invalid-slug" },
      "signed-out",
      "unknown",
      "invalid-slug",
    ],
    [
      "invalid-slug, logado membro",
      { status: "invalid-slug" },
      "signed-in",
      "member",
      "invalid-slug",
    ],
    // resolução do link
    ["carregando link", { status: "loading" }, "signed-in", "member", "loading"],
    ["erro na resolução", { status: "error" }, "signed-in", "member", "error"],
    ["link não achou a festa", { status: "not-found" }, "signed-out", "unknown", "not-found"],
    ["não achou, mesmo logado", { status: "not-found" }, "signed-in", "member", "not-found"],
    // achou + login
    ["achou, auth carregando", found(), "loading", "member", "loading"],
    ["achou, deslogado", found(), "signed-out", "unknown", "login-required"],
    // achou + logado + membership
    ["achou, membership checando", found(), "signed-in", "unknown", "loading"],
    ["achou, join em andamento", found(), "signed-in", "not-member", "joining"],
    ["achou, já é membro", found(), "signed-in", "member", "member"],
    ["achou, join falhou", found(), "signed-in", "join-failed", "join-failed"],
  ] as Array<[string, EventLookup, EventAuthStatus, MembershipStatus, string]>)(
    "%s → view %s",
    (_label, lookup, auth, membership, expected) => {
      expect(deriveEventView(lookup, auth, membership).view).toBe(expected);
    },
  );

  it("devolve o evento nas views que precisam dele", () => {
    const view = deriveEventView(found(), "signed-out", "unknown");
    expect(view.view).toBe("login-required");
    if (view.view === "login-required") {
      expect(view.event).toEqual(EVENT);
    }
  });
});

describe("eventSummaryFromDoc — mapeia o doc com defaults defensivos", () => {
  it("extrai campos presentes", () => {
    expect(
      eventSummaryFromDoc("festa-beta-x7k2", {
        name: "Casamento da Julia",
        photoCount: 12,
        photographerCount: 5,
      }),
    ).toEqual({
      eventId: "festa-beta-x7k2",
      name: "Casamento da Julia",
      photoCount: 12,
      photographerCount: 5,
    });
  });

  it("evento recém-criado sem contadores → zeros", () => {
    expect(eventSummaryFromDoc("x-k1a2", { name: "X" })).toEqual({
      eventId: "x-k1a2",
      name: "X",
      photoCount: 0,
      photographerCount: 0,
    });
  });

  it("name ausente/vazio → 'Festa'; contadores inválidos → 0", () => {
    expect(eventSummaryFromDoc("x-k1a2", {})).toEqual({
      eventId: "x-k1a2",
      name: "Festa",
      photoCount: 0,
      photographerCount: 0,
    });
    expect(
      eventSummaryFromDoc("x-k1a2", { name: "   ", photoCount: -3, photographerCount: "5" })
        .photoCount,
    ).toBe(0);
  });
});

describe("eventRoute — derivação da rota a partir do slug (eventId = slug)", () => {
  it("slug válido → /e/{slug}", () => {
    expect(eventRoute("festa-beta-x7k2")).toBe("/e/festa-beta-x7k2");
    expect(eventRoute("meu-casamento-k3x9")).toBe("/e/meu-casamento-k3x9");
  });

  it("slug inválido → null (home mostra erro antes de navegar)", () => {
    expect(eventRoute("Inválido")).toBeNull();
    expect(eventRoute("")).toBeNull();
    expect(eventRoute("trailing-")).toBeNull();
  });
});

describe("canAttemptJoin — gate do join por perfil pronto", () => {
  it("anônimo com displayName pode entrar (nome gravado no member)", () => {
    expect(canAttemptJoin({ isAnonymous: true, displayName: "Tia Márcia" })).toBe(true);
  });

  it("anônimo sem displayName espera (corrida do updateProfile)", () => {
    expect(canAttemptJoin({ isAnonymous: true, displayName: null })).toBe(false);
    expect(canAttemptJoin({ isAnonymous: true, displayName: undefined })).toBe(false);
  });

  it("Google entra mesmo sem displayName (fallback 'Convidado')", () => {
    expect(canAttemptJoin({ isAnonymous: false, displayName: null })).toBe(true);
  });
});
