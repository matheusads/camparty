import { describe, expect, it, vi } from "vitest";
import {
  type AdminAuthStatus,
  type AdminClaimStatus,
  adminEventFromDoc,
  createEventWithUniqueSlug,
  deriveAdminView,
  eventCoreData,
  eventUpdateData,
  formatEventDate,
  hasAdminClaim,
  inviteLink,
  MAX_EVENT_DESCRIPTION_LENGTH,
  MAX_EVENT_NAME_LENGTH,
  MAX_SLUG_ATTEMPTS,
  SlugCollisionError,
  validateEventDescription,
  validateEventName,
  whatsappMessage,
  whatsappShareUrl,
} from "./adminPanel";

describe("hasAdminClaim — parse do custom claim do ID token", () => {
  it("claim admin: true (strict boolean, igual à rule)", () => {
    expect(hasAdminClaim({ admin: true })).toBe(true);
    expect(hasAdminClaim({ admin: false })).toBe(false);
    expect(hasAdminClaim({ admin: "true" })).toBe(false);
    expect(hasAdminClaim({})).toBe(false);
    expect(hasAdminClaim(undefined)).toBe(false);
    expect(hasAdminClaim(null)).toBe(false);
  });
});

describe("deriveAdminView — gate do /admin (auth > claim)", () => {
  it.each([
    ["auth carregando", "loading", "admin", "loading"],
    ["auth carregando, sem claim lido", "loading", "checking", "loading"],
    ["deslogado", "signed-out", "checking", "login"],
    ["deslogado (claim irrelevante)", "signed-out", "admin", "login"],
    ["logado, claim checando", "signed-in", "checking", "loading"],
    ["logado admin", "signed-in", "admin", "panel"],
    ["logado não-admin", "signed-in", "not-admin", "denied"],
  ] as Array<[string, AdminAuthStatus, AdminClaimStatus, string]>)(
    "%s → view %s",
    (_label, auth, claim, expected) => {
      expect(deriveAdminView(auth, claim).view).toBe(expected);
    },
  );
});

describe("validateEventName — validação do form de criação", () => {
  it("trim + espaços colapsados", () => {
    expect(validateEventName("  Casamento da   Julia  ")).toEqual({
      ok: true,
      value: "Casamento da Julia",
    });
  });

  it("vazio → erro com dica", () => {
    expect(validateEventName("").ok).toBe(false);
    expect(validateEventName("   ").ok).toBe(false);
  });

  it("limite de tamanho", () => {
    expect(validateEventName("x".repeat(MAX_EVENT_NAME_LENGTH)).ok).toBe(true);
    const tooLong = validateEventName(`x`.repeat(MAX_EVENT_NAME_LENGTH + 1));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.error).toContain(String(MAX_EVENT_NAME_LENGTH));
    }
  });
});

describe("validateEventDescription — bio opcional do evento", () => {
  it("vazia → null (campo omitido do doc)", () => {
    expect(validateEventDescription("")).toEqual({ ok: true, value: null });
    expect(validateEventDescription("   \n ")).toEqual({ ok: true, value: null });
  });

  it("trim + CRLF normalizado, quebras simples preservadas", () => {
    expect(validateEventDescription("  Nosso dia\r\nEspaço Jardim  ")).toEqual({
      ok: true,
      value: "Nosso dia\nEspaço Jardim",
    });
  });

  it("limite de tamanho", () => {
    expect(validateEventDescription("x".repeat(MAX_EVENT_DESCRIPTION_LENGTH)).ok).toBe(true);
    const tooLong = validateEventDescription("x".repeat(MAX_EVENT_DESCRIPTION_LENGTH + 1));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) {
      expect(tooLong.error).toContain(String(MAX_EVENT_DESCRIPTION_LENGTH));
    }
  });
});

describe("eventCoreData — doc events/{slug} no create (§3.1)", () => {
  it("campos do create: name, inviteSlug == slug, contadores 0, createdBy", () => {
    expect(eventCoreData("Festa Beta", "festa-beta-9x2k", "uid-admin")).toEqual({
      name: "Festa Beta",
      inviteSlug: "festa-beta-9x2k",
      photoCount: 0,
      photographerCount: 0,
      createdBy: "uid-admin",
    });
  });

  it("descrição preenchida entra no doc; vazia é omitida", () => {
    expect(
      eventCoreData("Festa Beta", "festa-beta-9x2k", "uid-admin", "  Nossa festa  "),
    ).toMatchObject({ description: "Nossa festa" });
    expect(eventCoreData("Festa Beta", "festa-beta-9x2k", "uid-admin", "  ")).not.toHaveProperty(
      "description",
    );
    expect(eventCoreData("Festa Beta", "festa-beta-9x2k", "uid-admin", null)).not.toHaveProperty(
      "description",
    );
  });
});

describe("eventUpdateData — payload da edição (nome/bio, nunca o link)", () => {
  it("monta só name + description (sem slug/link)", () => {
    const data = eventUpdateData("Festa Renomeada", "  Nova bio  ");
    expect(data).toEqual({ name: "Festa Renomeada", description: "Nova bio" });
    expect(Object.keys(data).sort()).toEqual(["description", "name"]);
  });

  it("descrição vazia vira null (a camada de escrita remove o campo)", () => {
    expect(eventUpdateData("Festa", "   ")).toEqual({ name: "Festa", description: null });
    expect(eventUpdateData("Festa", null)).toEqual({ name: "Festa", description: null });
  });
});

describe("inviteLink — origin-relativo", () => {
  it("origin de staging gera link de staging; produção, de produção", () => {
    expect(inviteLink("https://camparty-staging.web.app", "festa-k3x9")).toBe(
      "https://camparty-staging.web.app/e/festa-k3x9",
    );
    expect(inviteLink("https://camparty.web.app", "festa-k3x9")).toBe(
      "https://camparty.web.app/e/festa-k3x9",
    );
  });

  it("dev server local e barra final a mais não quebram o link", () => {
    expect(inviteLink("http://localhost:5173", "festa-k3x9")).toBe(
      "http://localhost:5173/e/festa-k3x9",
    );
    expect(inviteLink("http://localhost:5173/", "festa-k3x9")).toBe(
      "http://localhost:5173/e/festa-k3x9",
    );
    expect(inviteLink("http://localhost:5173//", "festa-k3x9")).toBe(
      "http://localhost:5173/e/festa-k3x9",
    );
  });
});

describe("whatsappMessage / whatsappShareUrl — convite pronto (pt-BR)", () => {
  const link = "https://camparty-staging.web.app/e/festa-beta-9x2k";

  it("mensagem abre com o gancho e traz nome + link", () => {
    const message = whatsappMessage("Festa Beta", link);
    expect(message).toBe(
      '📷 A câmera da festa chegou!\nEntre no álbum "Festa Beta" e mande suas fotos — elas aparecem na hora para todo mundo:\n' +
        `${link}\n\n— CamParty`,
    );
  });

  it("URL wa.me com a mensagem encodada (compartilhar sem nº fixo)", () => {
    const url = whatsappShareUrl(whatsappMessage("Festa Beta", link));
    expect(url).toBe(
      `https://wa.me/?text=${encodeURIComponent(whatsappMessage("Festa Beta", link))}`,
    );
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
  });
});

describe("formatEventDate — 'criado em' pt-BR", () => {
  it("null (serverTimestamp pendente) → em dash", () => {
    expect(formatEventDate(null)).toBe("—");
  });

  it("data formatada em pt-BR", () => {
    // meio-dia UTC: mesmo dia civil em qualquer fuso entre UTC-12 e UTC+12
    expect(formatEventDate(Date.UTC(2026, 11, 25, 12, 0, 0))).toContain("25 de dezembro de 2026");
  });
});

describe("adminEventFromDoc — mapeia o doc para a listagem", () => {
  const createdAt = { toDate: () => new Date(Date.UTC(2026, 11, 25, 12, 0, 0)) };

  it("campos completos", () => {
    expect(
      adminEventFromDoc("festa-beta-9x2k", {
        name: "Festa Beta",
        description: "Nossa festa",
        deletedAt: { toMillis: () => Date.UTC(2026, 11, 26) },
        photoCount: 12,
        photographerCount: 5,
        eventDate: { toMillis: () => Date.UTC(2027, 0, 8) },
        createdAt,
      }),
    ).toEqual({
      eventId: "festa-beta-9x2k",
      name: "Festa Beta",
      description: "Nossa festa",
      deletedAt: Date.UTC(2026, 11, 26),
      photoCount: 12,
      photographerCount: 5,
      eventDate: Date.UTC(2027, 0, 8),
      createdAtMs: Date.UTC(2026, 11, 25, 12, 0, 0),
    });
  });

  it("defaults defensivos: contadores 0, createdAt null, nome vazio → 'Festa'", () => {
    expect(adminEventFromDoc("x-k1a2", {})).toEqual({
      eventId: "x-k1a2",
      name: "Festa",
      description: null,
      deletedAt: null,
      photoCount: 0,
      photographerCount: 0,
      eventDate: null,
      createdAtMs: null,
    });
    expect(
      adminEventFromDoc("x-k1a2", {
        name: "  ",
        photoCount: -1,
        photographerCount: "5",
        createdAt: 123,
      }).createdAtMs,
    ).toBe(null);
  });
});

describe("createEventWithUniqueSlug — colisão regenera o sufixo", () => {
  it("cria de primeira e devolve o slug", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const slug = await createEventWithUniqueSlug("Festa Beta", {
      newSlug: () => "festa-beta-9x2k",
      create,
    });
    expect(slug).toBe("festa-beta-9x2k");
    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith("festa-beta-9x2k");
  });

  it("firstSlug (o slug do preview) é a primeira tentativa", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const newSlug = vi.fn();
    const slug = await createEventWithUniqueSlug("Festa Beta", {
      firstSlug: "festa-beta-9x2k",
      newSlug,
      create,
    });
    expect(slug).toBe("festa-beta-9x2k"); // criado com o slug que o admin viu
    expect(create).toHaveBeenCalledWith("festa-beta-9x2k");
    expect(newSlug).not.toHaveBeenCalled();
  });

  it("colisão → novo sufixo e tenta de novo (nunca sobrescreve)", async () => {
    const calls: string[] = [];
    const create = vi.fn(async (slug: string) => {
      calls.push(slug);
      // as duas primeiras tentativas colidem (slug já existe)
      if (calls.length < 3) {
        throw new SlugCollisionError(slug);
      }
      return undefined;
    });
    const newSlug = vi
      .fn()
      .mockReturnValueOnce("festa-beta-a1b2")
      .mockReturnValueOnce("festa-beta-c3d4");

    const slug = await createEventWithUniqueSlug("Festa Beta", {
      firstSlug: "festa-beta-9x2k",
      newSlug,
      create,
    });
    expect(slug).toBe("festa-beta-c3d4");
    expect(calls).toEqual(["festa-beta-9x2k", "festa-beta-a1b2", "festa-beta-c3d4"]);
    expect(newSlug).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("erro que não é colisão sobe direto (sem retry)", async () => {
    const create = vi.fn().mockRejectedValue(new Error("permission-denied"));
    await expect(
      createEventWithUniqueSlug("Festa Beta", {
        newSlug: () => "festa-beta-9x2k",
        create,
      }),
    ).rejects.toThrow("permission-denied");
    expect(create).toHaveBeenCalledTimes(1);
  });

  it(`colide ${MAX_SLUG_ATTEMPTS}x → desiste com erro claro`, async () => {
    const create = vi.fn().mockRejectedValue(new SlugCollisionError("festa-beta-9x2k"));
    await expect(
      createEventWithUniqueSlug("Festa Beta", {
        newSlug: () => "festa-beta-9x2k",
        create,
      }),
    ).rejects.toThrow(`${MAX_SLUG_ATTEMPTS} tentativas`);
    expect(create).toHaveBeenCalledTimes(MAX_SLUG_ATTEMPTS);
  });

  it("slug gerado inválido → erro imediato (defensa contra bug)", async () => {
    const create = vi.fn();
    await expect(
      createEventWithUniqueSlug("Festa", {
        newSlug: () => "Inválido!",
        create,
      }),
    ).rejects.toThrow("inválido");
    expect(create).not.toHaveBeenCalled();
  });

  it("usa generateEventSlug (sufixo aleatório) quando newSlug não vem", async () => {
    const create = vi.fn().mockResolvedValue(undefined);
    const slug = await createEventWithUniqueSlug("Casamento da Julia", { create });
    expect(slug).toMatch(/^casamento-da-julia-[a-z0-9]{4}$/);
  });
});
