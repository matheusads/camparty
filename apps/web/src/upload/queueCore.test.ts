import { describe, expect, it } from "vitest";
import {
  displayState,
  ITEM_STATE_TEXT,
  MAX_CONCURRENT_UPLOADS,
  MAX_UPLOAD_ATTEMPTS,
  mergedQueueEntries,
  newPhotoId,
  PHOTO_CREATE_FIELDS,
  photoDocForCreate,
  planAfterUploadError,
  type QueueItem,
  queueCounts,
  retryDelayMs,
  selectStartable,
  uuidFromBytes,
} from "./queueCore";

const NOW = 1_000_000;

function item(over: Partial<QueueItem> = {}): QueueItem {
  return {
    photoId: "p1",
    eventId: "festa-beta-x7k2",
    uid: "u1",
    authorName: "Teste E4",
    presetId: "normal",
    source: "gallery",
    originalPath: "originals/festa-beta-x7k2/u1/p1.jpg",
    fileName: "foto.jpg",
    contentType: "image/jpeg",
    size: 1000,
    status: "queued",
    attempts: 0,
    nextAttemptAt: null,
    lastError: null,
    createdAt: NOW,
    blob: new Blob(["x"]),
    ...over,
  };
}

describe("photoDocForCreate — contrato congelado (rules hasOnly, R4)", () => {
  it("tem EXATAMENTE os 8 campos do hasOnly", () => {
    const doc = photoDocForCreate(item(), "server-timestamp");
    expect(Object.keys(doc).sort()).toEqual([...PHOTO_CREATE_FIELDS].sort());
  });

  it("status nasce uploading; campos mapeados do item", () => {
    const doc = photoDocForCreate(item({ source: "camera", presetId: "normal" }), "ts");
    expect(doc.status).toBe("uploading");
    expect(doc.uid).toBe("u1");
    expect(doc.eventId).toBe("festa-beta-x7k2");
    expect(doc.authorName).toBe("Teste E4");
    expect(doc.presetId).toBe("normal");
    expect(doc.source).toBe("camera");
    expect(doc.originalPath).toBe("originals/festa-beta-x7k2/u1/p1.jpg");
    expect(doc.createdAt).toBe("ts"); // serverTimestamp() injetado pelo caller
  });
});

describe("backoff — retryDelayMs / planAfterUploadError", () => {
  it("delay dobra por falha: 2s, 4s, 8s, 16s, 32s (cap 60s)", () => {
    expect(retryDelayMs(1)).toBe(2000);
    expect(retryDelayMs(2)).toBe(4000);
    expect(retryDelayMs(3)).toBe(8000);
    expect(retryDelayMs(4)).toBe(16000);
    expect(retryDelayMs(5)).toBe(32000);
    expect(retryDelayMs(9)).toBe(60000); // cap
  });

  it("planeja retry até esgotar MAX_UPLOAD_ATTEMPTS", () => {
    expect(planAfterUploadError(1)).toEqual({ action: "retry", delayMs: 2000 });
    expect(planAfterUploadError(MAX_UPLOAD_ATTEMPTS - 1).action).toBe("retry");
    expect(planAfterUploadError(MAX_UPLOAD_ATTEMPTS)).toEqual({ action: "fail" });
    expect(planAfterUploadError(MAX_UPLOAD_ATTEMPTS + 3).action).toBe("fail");
  });
});

describe("selectStartable — FIFO, slots e janela de retry", () => {
  it("respeita o paralelismo limitado (2-3 por §4)", () => {
    expect(MAX_CONCURRENT_UPLOADS).toBeGreaterThanOrEqual(2);
    expect(MAX_CONCURRENT_UPLOADS).toBeLessThanOrEqual(3);
  });

  it("preenche só os slots livres, em ordem de chegada", () => {
    const items = [
      item({ photoId: "b", createdAt: NOW + 2 }),
      item({ photoId: "a", createdAt: NOW + 1 }),
      item({ photoId: "c", createdAt: NOW + 3 }),
    ];
    expect(selectStartable(items, NOW, 0).map((i) => i.photoId)).toEqual(["a", "b"]);
    expect(selectStartable(items, NOW, 1).map((i) => i.photoId)).toEqual(["a"]);
    expect(selectStartable(items, NOW, MAX_CONCURRENT_UPLOADS)).toEqual([]);
  });

  it("só itens queued com retry vencido", () => {
    const items = [
      item({ photoId: "uploading", status: "uploading" }),
      item({ photoId: "done", status: "uploaded" }),
      item({ photoId: "failed", status: "upload-failed" }),
      item({ photoId: "ready", status: "ready" }),
      item({ photoId: "futuro", nextAttemptAt: NOW + 5000 }),
      item({ photoId: "vencido", nextAttemptAt: NOW - 1 }),
      item({ photoId: "ja", nextAttemptAt: null }),
    ];
    expect(selectStartable(items, NOW, 0).map((i) => i.photoId)).toEqual(["vencido", "ja"]);
  });
});

describe("queueCounts — números do widget", () => {
  it("conta cada estado", () => {
    const items = [
      item({ photoId: "1", status: "queued" }),
      item({ photoId: "2", status: "queued" }),
      item({ photoId: "3", status: "uploading" }),
      item({ photoId: "4", status: "uploaded" }),
      item({ photoId: "5", status: "ready" }),
      item({ photoId: "6", status: "upload-failed" }),
    ];
    expect(queueCounts(items)).toEqual({
      queued: 2,
      uploading: 1,
      sent: 1,
      ready: 1,
      failed: 1,
    });
  });
});

describe("displayState — merge fila local × doc remoto", () => {
  it.each([
    [
      "doc ready vence tudo",
      item({ status: "upload-failed" }),
      { status: "ready" as const },
      "ready",
    ],
    ["item ready (já marcado)", item({ status: "ready" }), undefined, "ready"],
    [
      "doc failed = falha de processamento",
      item({ status: "uploaded" }),
      { status: "failed" as const },
      "process-failed",
    ],
    [
      "upload-failed é actionável (vence uploading remoto)",
      item({ status: "upload-failed" }),
      { status: "uploading" as const },
      "upload-failed",
    ],
    [
      "doc processing (lock da E5) sobre uploaded",
      item({ status: "uploaded" }),
      { status: "processing" as const },
      "processing",
    ],
    ["item uploading", item({ status: "uploading" }), undefined, "uploading"],
    [
      "doc uploading sem item (outra aba / IDB evictado)",
      undefined,
      { status: "uploading" as const },
      "uploading",
    ],
    [
      "item uploaded sem doc na janela = enviada (segura)",
      item({ status: "uploaded" }),
      undefined,
      "sent",
    ],
    ["item queued", item({ status: "queued" }), undefined, "queued"],
  ] as Array<
    [
      string,
      QueueItem | undefined,
      { status: "uploading" | "processing" | "ready" | "failed" } | undefined,
      string,
    ]
  >)("%s", (_label, local, remote, expected) => {
    expect(displayState(local, remote ? { photoId: "p1", ...remote } : undefined)).toBe(expected);
  });

  it("nada de nenhum dos dois → null", () => {
    expect(displayState(undefined, undefined)).toBeNull();
  });

  it("todo estado tem texto de UI (widget)", () => {
    for (const text of Object.values(ITEM_STATE_TEXT)) {
      expect(text.length).toBeGreaterThan(0);
    }
  });
});

describe("mergedQueueEntries — lista per-foto do widget", () => {
  it("itens locais em FIFO + remotos meus sem item; ready órfão não entra", () => {
    const items = [
      item({ photoId: "novo", createdAt: NOW + 2, fileName: "b.jpg" }),
      item({ photoId: "velho", createdAt: NOW + 1, fileName: "a.jpg", status: "uploaded" }),
    ];
    const remotes = [
      { photoId: "novo", status: "processing" as const },
      { photoId: "velho", status: "ready" as const },
      { photoId: "orfao", status: "ready" as const }, // sem item, ready → só o feed
      { photoId: "outra-aba", status: "uploading" as const }, // sem item → aparece
    ];
    const entries = mergedQueueEntries(items, remotes, NOW);
    expect(entries.map((e) => e.photoId)).toEqual(["velho", "novo", "outra-aba"]);
    expect(entries.map((e) => e.state)).toEqual(["ready", "processing", "uploading"]);
    expect(entries[0]?.label).toBe("a.jpg");
    expect(entries[2]?.label).toBe("foto outra-ab"); // id curto quando sem item
  });

  it("detalhe de falha carrega erro e tentativa; retry agendado mostra espera", () => {
    const failed = item({
      status: "upload-failed",
      attempts: 5,
      lastError: "network down",
    });
    const waiting = item({
      photoId: "p2",
      status: "queued",
      attempts: 2,
      nextAttemptAt: NOW + 4000,
      fileName: "b.jpg",
    });
    const entries = mergedQueueEntries([failed, waiting], [], NOW);
    expect(entries[0]?.detail).toContain("network down");
    expect(entries[0]?.detail).toContain("5/5");
    expect(entries[1]?.detail).toContain("~4s");
  });
});

describe("newPhotoId / uuidFromBytes — UUID v4 no cliente (§1.5)", () => {
  it("randomUUID (ou fallback) devolve UUID v4 válido", () => {
    expect(newPhotoId()).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });

  it("fallback formata versão 4 e variante RFC 4122", () => {
    const bytes = new Uint8Array(16).fill(0xff);
    const id = uuidFromBytes(bytes);
    expect(id).toBe("ffffffff-ffff-4fff-bfff-ffffffffffff");
    // não muta os bytes de entrada
    expect(bytes[6]).toBe(0xff);
  });
});
