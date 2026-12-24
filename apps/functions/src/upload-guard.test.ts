import type { DocumentData, DocumentReference, Firestore } from "firebase-admin/firestore";
import { afterEach, describe, expect, it, vi } from "vitest";
import { failedUpdate, markFailed } from "./upload-guard";

/** Double da transação: só get/update, o que markFailed usa. */
interface FakeTx {
  get(ref: { path: string }): Promise<{ data: () => Record<string, unknown> | null }>;
  update(ref: { path: string }, data: Record<string, unknown>): void;
}

/**
 * Firestore falso, só com o que markFailed usa (runTransaction → tx.get /
 * tx.update) — mesmo estilo dos testes atuais: doubles simples, sem
 * emulator nem mock lib.
 */
function fakeFirestore(docs: Record<string, Record<string, unknown> | undefined>) {
  const updates: Array<{ path: string; data: Record<string, unknown> }> = [];
  const tx: FakeTx = {
    async get(ref) {
      return { data: () => docs[ref.path] ?? null };
    },
    update(ref, data) {
      updates.push({ path: ref.path, data });
    },
  };
  const db = {
    async runTransaction(fn: (tx: FakeTx) => Promise<void>) {
      await fn(tx);
    },
  } as unknown as Firestore;
  const photoRef = { path: "photos/p1" } as unknown as DocumentReference<DocumentData>;
  return { db, photoRef, updates };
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
    expect(fake.updates).toEqual([]);
  });

  it("sobrescreve 'uploading' com failed", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "uploading" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await markFailed(fake.db, fake.photoRef, "decode explodiu");
    expect(fake.updates).toEqual([
      {
        path: "photos/p1",
        data: { status: "failed", error: "decode explodiu", failedAt: expect.anything() },
      },
    ]);
  });

  it("sobrescreve 'failed' anterior (re-marca com erro novo)", async () => {
    const fake = fakeFirestore({ "photos/p1": { status: "failed", error: "antigo" } });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await markFailed(fake.db, fake.photoRef, "novo erro");
    expect(fake.updates).toEqual([
      {
        path: "photos/p1",
        data: { status: "failed", error: "novo erro", failedAt: expect.anything() },
      },
    ]);
  });
});
