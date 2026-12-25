import { describe, expect, it } from "vitest";
import { normalizePresetId, PRESET_IDS } from "../presets";
import {
  ADMIN_RETRY_BUTTON_TEXT,
  AUTHOR_RETRY_BUTTON_TEXT,
  adminFailedPhotosFromDocs,
  buildReprocessPayload,
  canReprocessPhoto,
  FILTER_BUSY_TEXT,
  failedPhotosForAuthor,
  filterControlState,
  MAX_PHOTO_ID_LENGTH,
  pendingForFilter,
  pendingForRetry,
  REPROCESS_FUNCTION_NAME,
  REPROCESS_REGION,
  RETRY_BUSY_TEXT,
  reprocessBusyText,
  reprocessErrorMessage,
  shouldShowAdminFailures,
} from "./reprocess";

describe("canReprocessPhoto — própria ou admin (espelha a callable E7a)", () => {
  const photo = { uid: "autora-1" };

  it("autor pode na própria foto", () => {
    expect(canReprocessPhoto(photo, { uid: "autora-1", isAdmin: false })).toBe(true);
  });

  it("outro convidado não pode tocar foto alheia", () => {
    expect(canReprocessPhoto(photo, { uid: "outro-2", isAdmin: false })).toBe(false);
  });

  it("admin pode em qualquer foto (mesmo não sendo o autor)", () => {
    expect(canReprocessPhoto(photo, { uid: "admin-9", isAdmin: true })).toBe(true);
    expect(canReprocessPhoto({ uid: "" }, { uid: null, isAdmin: true })).toBe(true);
  });

  it("sem sessão ou doc sem uid não vira autor por acidente", () => {
    expect(canReprocessPhoto(photo, { uid: null, isAdmin: false })).toBe(false);
    expect(canReprocessPhoto({ uid: "" }, { uid: "", isAdmin: false })).toBe(false);
  });
});

describe("estado do seletor de filtro / labels de ocupado", () => {
  it("labels pt-BR da UI (botões e status)", () => {
    expect(FILTER_BUSY_TEXT).toBe("Aplicando filtro…");
    expect(RETRY_BUSY_TEXT).toBe("Reprocessando…");
    expect(AUTHOR_RETRY_BUTTON_TEXT).toBe("Tentar novamente");
    expect(ADMIN_RETRY_BUTTON_TEXT).toBe("Reprocessar");
  });

  it("ocioso: preset atual selecionado, habilitado, sem texto de ocupado", () => {
    expect(filterControlState("dourado", undefined)).toEqual({
      selected: "dourado",
      disabled: false,
      busyText: null,
    });
  });

  it("preset desconhecido no doc normaliza para normal", () => {
    expect(filterControlState("inexistente", undefined).selected).toBe("normal");
    expect(filterControlState("", undefined).selected).toBe("normal");
  });

  it("troca de filtro em andamento: mostra o alvo, desabilita e diz 'Aplicando filtro…'", () => {
    const pending = pendingForFilter("pb");
    expect(filterControlState("normal", pending)).toEqual({
      selected: "pb",
      disabled: true,
      busyText: "Aplicando filtro…",
    });
    expect(reprocessBusyText(pending)).toBe(FILTER_BUSY_TEXT);
  });

  it("retry em andamento: mantém o preset atual, desabilita e diz 'Reprocessando…'", () => {
    const pending = pendingForRetry();
    expect(filterControlState("anos90", pending)).toEqual({
      selected: "anos90",
      disabled: true,
      busyText: "Reprocessando…",
    });
    expect(reprocessBusyText(pending)).toBe(RETRY_BUSY_TEXT);
  });

  it("erro/ fim da chamada: volta ao preset ATUAL do doc (o antigo é mantido)", () => {
    // Enquanto pendente o alvo aparece; se a callable falhar, o doc não
    // mudou e o estado sem pending volta ao preset antigo.
    expect(filterControlState("noite", pendingForFilter("dourado")).selected).toBe("dourado");
    expect(filterControlState("noite", undefined)).toEqual({
      selected: "noite",
      disabled: false,
      busyText: null,
    });
  });
});

describe("buildReprocessPayload — validação antes de chamar a callable", () => {
  it("sem presetId = retry/re-render com o preset atual (payload só photoId)", () => {
    expect(buildReprocessPayload("foto-123")).toEqual({
      ok: true,
      payload: { photoId: "foto-123" },
    });
  });

  it("com presetId válido envia os dois campos (os 5 presets aceitos)", () => {
    for (const presetId of PRESET_IDS) {
      expect(buildReprocessPayload("foto-123", presetId)).toEqual({
        ok: true,
        payload: { photoId: "foto-123", presetId },
      });
    }
  });

  it("photoId inválido: vazio, não-string, com barra ou longo demais", () => {
    for (const photoId of ["", null, undefined, 123, "a/b", "x".repeat(MAX_PHOTO_ID_LENGTH + 1)]) {
      const result = buildReprocessPayload(photoId);
      expect(result.ok).toBe(false);
    }
    expect(buildReprocessPayload("x".repeat(MAX_PHOTO_ID_LENGTH)).ok).toBe(true);
  });

  it("presetId inválido é rejeitado (nunca manda lixo para o servidor)", () => {
    for (const presetId of ["", "fancy", null, 7, {}]) {
      const result = buildReprocessPayload("foto-123", presetId);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.error).toContain("Filtro");
      }
    }
  });

  it("sem chave presetId quando não pedido (undefined não é serializado)", () => {
    const result = buildReprocessPayload("foto-123");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(Object.keys(result.payload)).toEqual(["photoId"]);
    }
  });

  it("nome e região da callable são explícitos (us-central1)", () => {
    expect(REPROCESS_FUNCTION_NAME).toBe("reprocessPhoto");
    expect(REPROCESS_REGION).toBe("us-central1");
  });
});

function photoDoc(id: string, data: Record<string, unknown>) {
  return { id, data };
}

describe("adminFailedPhotosFromDocs — visão de falhas só para admin", () => {
  const docs = [
    photoDoc("p-antiga", {
      status: "failed",
      uid: "u1",
      authorName: "Tia Márcia",
      error: "decode falhou",
      createdAt: { toMillis: () => 1000 },
    }),
    photoDoc("p-ready", {
      status: "ready",
      uid: "u2",
      authorName: "João",
      createdAt: { toMillis: () => 5000 },
    }),
    photoDoc("p-nova", {
      status: "failed",
      uid: "u3",
      authorName: null,
      createdAt: { toMillis: () => 3000 },
    }),
    photoDoc("p-up", { status: "uploading", uid: "u1" }),
  ];

  it("não-admin recebe lista vazia mesmo com docs failed (nada vaza)", () => {
    expect(adminFailedPhotosFromDocs(false, docs)).toEqual([]);
    expect(adminFailedPhotosFromDocs(false, [docs[0]])).toEqual([]);
  });

  it("admin recebe só failed, mais novo primeiro, com defaults defensivos", () => {
    expect(adminFailedPhotosFromDocs(true, docs)).toEqual([
      {
        photoId: "p-nova",
        uid: "u3",
        authorName: "Fotógrafo desconhecido",
        error: null,
        createdAt: 3000,
      },
      {
        photoId: "p-antiga",
        uid: "u1",
        authorName: "Tia Márcia",
        error: "decode falhou",
        createdAt: 1000,
      },
    ]);
  });

  it("doc failed sem campos opcionais e sem timestamp não quebra", () => {
    expect(adminFailedPhotosFromDocs(true, [photoDoc("p-x", { status: "failed" })])).toEqual([
      {
        photoId: "p-x",
        uid: "",
        authorName: "Fotógrafo desconhecido",
        error: null,
        createdAt: null,
      },
    ]);
  });

  it("empate de timestamp/ausente ordena por photoId (determinístico)", () => {
    const result = adminFailedPhotosFromDocs(true, [
      photoDoc("b", { status: "failed" }),
      photoDoc("a", { status: "failed" }),
      photoDoc("c", { status: "failed", createdAt: { toMillis: () => 100 } }),
    ]);
    expect(result.map((photo) => photo.photoId)).toEqual(["c", "a", "b"]);
  });
});

describe("shouldShowAdminFailures — seção só aparece com algo acionável", () => {
  const falha = {
    photoId: "p1",
    uid: "u1",
    authorName: "Tia Márcia",
    error: null,
    createdAt: 1000,
  };

  it("admin sem falhas (e durante o carregamento) não vê a seção", () => {
    expect(shouldShowAdminFailures(true, [], null)).toBe(false);
    expect(shouldShowAdminFailures(true, null, null)).toBe(false);
  });

  it("admin vê a seção com falhas ou com erro de carregamento", () => {
    expect(shouldShowAdminFailures(true, [falha], null)).toBe(true);
    expect(shouldShowAdminFailures(true, [], "falhou ao carregar")).toBe(true);
    expect(shouldShowAdminFailures(true, null, "falhou ao carregar")).toBe(true);
  });

  it("não-admin nunca vê, mesmo com falhas ou erro", () => {
    expect(shouldShowAdminFailures(false, [falha], null)).toBe(false);
    expect(shouldShowAdminFailures(false, [], "falhou ao carregar")).toBe(false);
  });
});

describe("failedPhotosForAuthor — retry do autor no widget da fila", () => {
  const photos = [
    { photoId: "minha-falha", uid: "eu", status: "failed" },
    { photoId: "minha-ready", uid: "eu", status: "ready" },
    { photoId: "falha-alheia", uid: "outro", status: "failed" },
    { photoId: "minha-up", uid: "eu", status: "uploading" },
  ];

  it("só as MINHAS fotos failed", () => {
    expect(failedPhotosForAuthor(photos, "eu").map((photo) => photo.photoId)).toEqual([
      "minha-falha",
    ]);
  });

  it("sem sessão → nenhuma (não vaza falha de ninguém)", () => {
    expect(failedPhotosForAuthor(photos, null)).toEqual([]);
  });
});

describe("reprocessErrorMessage — erro da callable vira mensagem amigável", () => {
  it("mapeia códigos com prefixo functions/ e sem prefixo", () => {
    expect(reprocessErrorMessage({ code: "functions/unauthenticated" })).toContain("sessão");
    expect(reprocessErrorMessage({ code: "permission-denied" })).toContain("permissão");
    expect(reprocessErrorMessage({ code: "functions/not-found" })).toContain("não encontrada");
    expect(reprocessErrorMessage({ code: "invalid-argument" })).toContain("dados inválidos");
  });

  it("failed-precondition: lock em andamento tem mensagem própria", () => {
    expect(
      reprocessErrorMessage({
        code: "failed-precondition",
        message: "A foto já está sendo processada por outra operação",
      }),
    ).toContain("Outra operação está processando");
    expect(
      reprocessErrorMessage({ code: "functions/failed-precondition", message: "outro motivo" }),
    ).toBe("Não foi possível processar esta foto agora. Tente de novo.");
  });

  it("internal/desconhecido/sem objeto → mensagem genérica, sem stack", () => {
    for (const err of [
      { code: "internal", message: "ENOENT /tmp/secret" },
      new Error("boom"),
      null,
      undefined,
      "string",
    ]) {
      const message = reprocessErrorMessage(err);
      expect(message).toBe("Não foi possível aplicar a alteração agora. Tente de novo.");
      expect(message).not.toContain("ENOENT");
      expect(message).not.toContain("boom");
    }
  });
});

describe("normalizePresetId — base do seletor (arquivo de presets)", () => {
  it("mantém os 5 presets e cai em normal para resto", () => {
    for (const id of PRESET_IDS) {
      expect(normalizePresetId(id)).toBe(id);
    }
    expect(normalizePresetId("x")).toBe("normal");
  });
});
