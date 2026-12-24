import type { DocumentData, DocumentReference, Firestore } from "firebase-admin/firestore";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  canClaimProcessing,
  claimProcessing,
  decideUpload,
  failedUpdate,
  markFailed,
  restoreReady,
  type UploadFacts,
} from "./upload-guard";

describe("decideUpload — guardas antes de qualquer download/decode", () => {
  const path = { eventId: "casamento-k3x9", uid: "convidado-1" };

  const facts = (overrides: Partial<UploadFacts> = {}): UploadFacts => ({
    photoExists: true,
    photo: { status: "uploading", eventId: path.eventId, uid: path.uid },
    eventExists: true,
    memberExists: true,
    ...overrides,
  });

  it("doc válido em uploading → process", () => {
    expect(decideUpload(facts(), path)).toEqual({ action: "process" });
  });

  it("doc em failed (reentrega do finalize) → process de novo", () => {
    expect(
      decideUpload(
        facts({ photo: { status: "failed", eventId: path.eventId, uid: path.uid } }),
        path,
      ),
    ).toEqual({ action: "process" });
  });

  it("ready é terminal → skip, mesmo com o resto inconsistente", () => {
    const decision = decideUpload(
      facts({ photo: { status: "ready", eventId: "outro-evento", uid: "outro-uid" } }),
      path,
    );
    expect(decision).toEqual({ action: "skip" });
  });

  it("processing (outra invocação com o lock, renderizando) → skip", () => {
    const decision = decideUpload(
      facts({ photo: { status: "processing", eventId: path.eventId, uid: path.uid } }),
      path,
    );
    expect(decision).toEqual({ action: "skip" });
  });

  it("eventId do doc divergente → fail sem render, erro cita doc e caminho", () => {
    const decision = decideUpload(
      facts({ photo: { status: "uploading", eventId: "casamento-OUTRO", uid: path.uid } }),
      path,
    );
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining(
        "eventId do doc (casamento-OUTRO) difere do caminho (casamento-k3x9)",
      ),
    });
  });

  it("uid do doc divergente → fail sem render", () => {
    const decision = decideUpload(
      facts({ photo: { status: "uploading", eventId: path.eventId, uid: "intruso" } }),
      path,
    );
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining("uid do doc (intruso) difere do caminho (convidado-1)"),
    });
  });

  it("eventId/uid ausentes no doc não batem com o caminho", () => {
    const decision = decideUpload(facts({ photo: { status: "uploading" } }), path);
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining("ausente"),
    });
  });

  it("evento inexistente (R10, evento fantasma) → fail sem render", () => {
    const decision = decideUpload(facts({ eventExists: false }), path);
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining("Evento inexistente"),
    });
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining(`events/${path.eventId}`),
    });
  });

  it("membership ausente (cinto e suspensórios) → fail sem render", () => {
    const decision = decideUpload(facts({ memberExists: false }), path);
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining("Sem membership"),
    });
  });

  it("divergência doc×caminho ganha do evento inexistente (diagnóstico mais específico)", () => {
    const decision = decideUpload(
      facts({
        photo: { status: "uploading", eventId: "outro", uid: path.uid },
        eventExists: false,
      }),
      path,
    );
    expect(decision).toEqual({
      action: "fail",
      error: expect.stringContaining("eventId do doc"),
    });
  });

  it("doc inexistente + evento fantasma → repair-doc já nasce com erro de evento inexistente", () => {
    const decision = decideUpload(
      facts({ photoExists: false, photo: null, eventExists: false }),
      path,
    );
    expect(decision).toEqual({
      action: "repair-doc",
      error: expect.stringContaining("Evento inexistente"),
    });
  });

  it("doc inexistente → repair-doc com erro de contrato (§4)", () => {
    const decision = decideUpload(facts({ photoExists: false, photo: null }), path);
    expect(decision).toEqual({
      action: "repair-doc",
      error: expect.stringContaining("Doc da foto não existia"),
    });
  });
});

/** Double da transação: só get/update, o que claimProcessing/markFailed usam. */
interface FakeTx {
  get(ref: { path: string }): Promise<{ data: () => Record<string, unknown> | null }>;
  update(ref: { path: string }, data: Record<string, unknown>): void;
}

/**
 * Firestore falso, no estilo dos testes atuais (doubles simples, sem
 * emulator nem mock lib). Transações serializam como no real: os writes de
 * uma transação que completa são aplicados ao estado; transação que lança
 * não escreve nada.
 */
function fakeFirestore(initial: Record<string, Record<string, unknown> | undefined>) {
  const docs = new Map<string, Record<string, unknown>>(
    Object.entries(initial).filter((entry): entry is [string, Record<string, unknown>] => {
      return entry[1] !== undefined;
    }),
  );
  const committed: Array<{ path: string; data: Record<string, unknown> }> = [];
  const get: FakeTx["get"] = async (ref) => {
    return { data: () => docs.get(ref.path) ?? null };
  };
  const db = {
    async runTransaction(fn: (tx: FakeTx) => Promise<unknown>) {
      const pending: Array<{ path: string; data: Record<string, unknown> }> = [];
      const result = await fn({
        get,
        update: (ref, data) => {
          pending.push({ path: ref.path, data });
        },
      });
      // commit: transação que lança não chega aqui — writes descartados
      for (const write of pending) {
        docs.set(write.path, { ...(docs.get(write.path) ?? {}), ...write.data });
        committed.push(write);
      }
      return result;
    },
  } as unknown as Firestore;
  const photoRef = { path: "photos/p1" } as unknown as DocumentReference<DocumentData>;
  return {
    db,
    photoRef,
    committed,
    status: () => docs.get("photos/p1")?.status,
    doc: (path: string) => docs.get(path),
  };
}

describe("failedUpdate — transição condicional", () => {
  it("retorna null quando o status atual é 'ready' (terminal, nunca regredige)", () => {
    expect(failedUpdate("ready", "falha tardia de invocação duplicada")).toBeNull();
  });

  it("'uploading' vira failed com erro e failedAt de servidor", () => {
    expect(failedUpdate("uploading", "boom")).toEqual({
      status: "failed",
      error: "boom",
      failedAt: expect.anything(),
    });
  });

  it("'failed' anterior é sobrescrito (diagnóstico mais recente para o admin)", () => {
    expect(failedUpdate("failed", "novo erro")?.error).toBe("novo erro");
  });

  it("status ausente/anômalo também vira failed", () => {
    expect(failedUpdate(undefined, "boom")?.status).toBe("failed");
    expect(failedUpdate("estranho", "boom")?.status).toBe("failed");
  });

  it("trunca mensagem longa em 500 caracteres", () => {
    expect(failedUpdate("uploading", "x".repeat(600))?.error).toHaveLength(500);
  });
});

describe("markFailed — transição transacional", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("NÃO sobrescreve 'ready' — invocação duplicada que falha depois de outra pronta", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "ready" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await markFailed(fake.db, fake.photoRef, "falha tardia");
    expect(fake.committed).toEqual([]);
    expect(fake.status()).toBe("ready");
  });

  it("sobrescreve 'uploading' com failed", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "uploading" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await markFailed(fake.db, fake.photoRef, "decode explodiu");
    expect(fake.committed).toEqual([
      {
        path: "photos/p1",
        data: { status: "failed", error: "decode explodiu", failedAt: expect.anything() },
      },
    ]);
    expect(fake.status()).toBe("failed");
  });

  it("holder do lock que falha: 'processing' vira failed (o render não fica travado)", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "processing" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await markFailed(fake.db, fake.photoRef, "render falhou no meio");
    expect(fake.status()).toBe("failed");
    expect(fake.committed[0]?.data).toMatchObject({
      status: "failed",
      error: "render falhou no meio",
    });
  });

  it("sobrescreve 'failed' anterior (re-marca com erro novo)", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "failed", error: "antigo" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await markFailed(fake.db, fake.photoRef, "novo erro");
    expect(fake.committed).toEqual([
      {
        path: "photos/p1",
        data: { status: "failed", error: "novo erro", failedAt: expect.anything() },
      },
    ]);
  });
});

describe("claimProcessing — lock anti-duplicação (review E5)", () => {
  it("duas invocações concorrentes do mesmo finalize: só a primeira ganha", async () => {
    // Serializadas pela transação, como o Firestore faz: a 2ª lê o estado
    // que a 1ª gravou (processing) e desiste antes do download/render.
    const fake = fakeFirestore({ "photos/p1": { status: "uploading" } });
    const first = await claimProcessing(fake.db, fake.photoRef);
    const second = await claimProcessing(fake.db, fake.photoRef);
    expect(first).toEqual({ won: true, previousStatus: "uploading" });
    expect(second).toEqual({ won: false, previousStatus: "processing" });
    expect(fake.status()).toBe("processing");
    expect(fake.committed).toHaveLength(1); // só a 1ª escreveu
    expect(fake.committed[0]?.data).toMatchObject({ status: "processing" });
  });

  it("reentrega de foto 'failed' re-processa: failed é claimable", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "failed" } });
    expect(await claimProcessing(fake.db, fake.photoRef)).toEqual({
      won: true,
      previousStatus: "failed",
    });
    expect(fake.status()).toBe("processing");
  });

  it("'ready' não é claimable — terminou, não re-renderiza", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "ready" } });
    expect(await claimProcessing(fake.db, fake.photoRef)).toEqual({
      won: false,
      previousStatus: "ready",
    });
    expect(fake.committed).toEqual([]);
    expect(fake.status()).toBe("ready");
  });
});

describe("claimProcessing — reprocesso E7 (claimReady + extraUpdate)", () => {
  it("claimReady assume foto 'ready' (troca de filtro) e devolve o status anterior", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "ready" } });
    const claim = await claimProcessing(fake.db, fake.photoRef, { claimReady: true });
    expect(claim).toEqual({ won: true, previousStatus: "ready" });
    expect(fake.status()).toBe("processing");
  });

  it("claimReady NÃO assume 'processing' — o lock vale para o reprocesso também", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "processing" } });
    expect(await claimProcessing(fake.db, fake.photoRef, { claimReady: true })).toEqual({
      won: false,
      previousStatus: "processing",
    });
    expect(fake.committed).toEqual([]);
  });

  it("extraUpdate é gravado na MESMA transação do lock (completação de doc de reparo)", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "failed", authorName: null } });
    const claim = await claimProcessing(fake.db, fake.photoRef, {
      claimReady: true,
      extraUpdate: { originalPath: "originals/e1/u1/p1.heic" },
    });
    expect(claim.won).toBe(true);
    expect(fake.committed).toEqual([
      {
        path: "photos/p1",
        data: {
          status: "processing",
          processingAt: expect.anything(),
          originalPath: "originals/e1/u1/p1.heic",
        },
      },
    ]);
    expect(fake.status()).toBe("processing");
  });
});

describe("restoreReady — falha do reprocesso de foto que JÁ estava ready (E7)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("holder do lock volta a 'ready' — derivados antigos intocados (foto não some do feed)", async () => {
    const fake = fakeFirestore({
      "photos/p1": {
        status: "processing",
        derivatives: { thumb: "derived/e1/p1/thumb.webp", feed: "derived/e1/p1/feed.webp" },
      },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await restoreReady(fake.db, fake.photoRef, "render falhou");
    expect(fake.status()).toBe("ready");
    expect(fake.committed).toEqual([{ path: "photos/p1", data: { status: "ready" } }]);
    expect(fake.doc("photos/p1")?.derivatives).toEqual({
      thumb: "derived/e1/p1/thumb.webp",
      feed: "derived/e1/p1/feed.webp",
    });
  });

  it("NÃO sobrescreve um 'ready' concorrente", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "ready" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await restoreReady(fake.db, fake.photoRef, "chegou tarde");
    expect(fake.committed).toEqual([]);
    expect(fake.status()).toBe("ready");
  });

  it("'failed' roubado no meio (sweep de órfãos) volta a 'ready' — a foto já estava contada", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "failed" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await restoreReady(fake.db, fake.photoRef, "lock roubado pelo sweep");
    expect(fake.status()).toBe("ready");
  });
});

describe("canClaimProcessing — matriz pura", () => {
  it("uploading, failed e status ausente podem ser claimados", () => {
    expect(canClaimProcessing("uploading")).toBe(true);
    expect(canClaimProcessing("failed")).toBe(true);
    expect(canClaimProcessing(undefined)).toBe(true);
  });

  it("ready (terminal) e processing (outra invocação) não", () => {
    expect(canClaimProcessing("ready")).toBe(false);
    expect(canClaimProcessing("processing")).toBe(false);
  });

  it("claimReady (E7): ready passa a ser claimable; processing segue bloqueado", () => {
    expect(canClaimProcessing("ready", true)).toBe(true);
    expect(canClaimProcessing("processing", true)).toBe(false);
    expect(canClaimProcessing("uploading", true)).toBe(true);
    expect(canClaimProcessing("failed", true)).toBe(true);
  });
});
