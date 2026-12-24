import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { HttpsError } from "firebase-functions/v2/https";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorageBucket } from "./derived-store";
import { PRESET_IDS } from "./presets";
import { parseReprocessInput, type ReprocessCaller, runReprocess } from "./reprocess";

// — Fakes (mesmo estilo dos testes atuais: doubles simples, sem emulator) ——

/** Marcador que o fake grava no lugar de `FieldValue.serverTimestamp()`. */
const SERVER_TS = Symbol("serverTimestamp");

interface FakeWrite {
  path: string;
  kind: "update" | "set";
  data: Record<string, unknown>;
  merge?: boolean;
}

interface FakeTx {
  get(ref: { path: string }): Promise<{
    exists: boolean;
    data: () => Record<string, unknown> | undefined;
  }>;
  update(ref: { path: string }, data: Record<string, unknown>): void;
  set(ref: { path: string }, data: Record<string, unknown>, opts?: { merge?: boolean }): void;
}

/**
 * Firestore falso. Diferença crucial para o fake de upload-guard.test.ts:
 * as transações APLICAM sentinelas (`FieldValue.increment` vira soma,
 * `serverTimestamp` vira marcador) e **enforcam reads-before-writes** — um
 * `tx.get` depois da primeira escrita lança, como o Firestore real (bug
 * histórico E2b/E5, docs/infra.md). Todo fluxo que passa aqui sem lançar é
 * regressão verde dessa disciplina.
 */
function fakeFirestore(initial: Record<string, Record<string, unknown>>) {
  const docs = new Map<string, Record<string, unknown>>(Object.entries(initial));
  const committed: FakeWrite[] = [];

  const snapshot = (path: string) => ({
    exists: docs.has(path),
    data: () => {
      const doc = docs.get(path);
      return doc === undefined ? undefined : { ...doc };
    },
  });

  const applyWrite = (write: FakeWrite) => {
    const current = write.kind === "set" && !write.merge ? {} : { ...(docs.get(write.path) ?? {}) };
    for (const [key, value] of Object.entries(write.data)) {
      if (value instanceof FieldValue) {
        const operand = (value as { operand?: number }).operand;
        if (typeof operand === "number") {
          current[key] = (typeof current[key] === "number" ? current[key] : 0) + operand;
        } else {
          current[key] = SERVER_TS;
        }
      } else {
        current[key] = value;
      }
    }
    docs.set(write.path, current);
  };

  const runTransaction = async (fn: (tx: FakeTx) => Promise<unknown>) => {
    const pending: FakeWrite[] = [];
    let wrote = false;
    const tx: FakeTx = {
      get: async (ref) => {
        if (wrote) {
          throw new Error(
            "read-after-write em transação — o Firestore real rejeita (bug histórico E2b/E5)",
          );
        }
        return snapshot(ref.path);
      },
      update: (ref, data) => {
        pending.push({ path: ref.path, kind: "update", data });
        wrote = true;
      },
      set: (ref, data, opts) => {
        pending.push({ path: ref.path, kind: "set", data, merge: opts?.merge });
        wrote = true;
      },
    };
    const result = await fn(tx);
    for (const write of pending) {
      applyWrite(write);
      committed.push(write);
    }
    return result;
  };

  const db = {
    doc: (path: string) => ({ path, get: async () => snapshot(path) }),
    getAll: async (...refs: Array<{ path: string }>) => refs.map((ref) => snapshot(ref.path)),
    runTransaction,
  } as unknown as Firestore;

  return { db, runTransaction, committed, doc: (path: string) => docs.get(path) };
}

/** Bucket falso: downloads falham para arquivos ausentes; save registra tudo. */
function fakeBucket(files: Record<string, Buffer>) {
  const saved: Array<{ name: string; data: Buffer }> = [];
  const downloads: string[] = [];
  const bucket = {
    file: (name: string) => ({
      download: async () => {
        downloads.push(name);
        const content = files[name];
        if (content === undefined) {
          throw new Error(`arquivo não encontrado no bucket: ${name}`);
        }
        return [content];
      },
      getMetadata: async () => [{ contentType: "image/jpeg" }],
      save: async (data: Buffer) => {
        saved.push({ name, data });
      },
    }),
    getFiles: async ({ prefix }: { prefix: string }) => {
      return [
        Object.keys(files)
          .filter((name) => name.startsWith(prefix))
          .sort()
          .map((name) => ({ name })),
      ];
    },
  };
  return { bucket: bucket as unknown as StorageBucket, saved, downloads };
}

/** Render double: buffers taggeados com preset + original (sem sharp). */
const fakeRender = async (
  original: Buffer,
  source: { fileName?: string; contentType?: string },
  presetId: string,
) => {
  const tag = `${presetId}|${source.fileName ?? ""}|${original.toString("utf8")}`;
  return {
    thumb: Buffer.from(`thumb|${tag}`),
    feed: Buffer.from(`feed|${tag}`),
    ...(presetId !== "normal" ? { filtered: Buffer.from(`filtered|${tag}`) } : {}),
  };
};

const boomRender = async () => {
  throw new Error("render explodiu");
};

// — Fixtures ————————————————————————————————————————————————————————————

const EVENT = "casamento-k3x9";
const AUTHOR = "convidado-1";
const PHOTO_ID = "p1";
const ORIGINAL = `originals/${EVENT}/${AUTHOR}/${PHOTO_ID}.heic`;
const ORIGINAL_BYTES = Buffer.from("heic-original");

const ADMIN: ReprocessCaller = { uid: "casal-admin", admin: true };
const AUTHOR_CALLER: ReprocessCaller = { uid: AUTHOR, admin: false };
const OUTSIDER: ReprocessCaller = { uid: "intruso", admin: false };

const readyPhoto = (overrides: Record<string, unknown> = {}) => ({
  uid: AUTHOR,
  authorName: "Tia Márcia",
  eventId: EVENT,
  status: "ready",
  presetId: "normal",
  source: "gallery",
  createdAt: "2027-01-08T22:41:03Z",
  originalPath: ORIGINAL,
  derivatives: {
    thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
    feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
  },
  processedAt: "2027-01-08T22:41:19Z",
  ...overrides,
});

/** Foto ready com contadores já contando ela (photoCount 3, 2 fotógrafos). */
const readyWorld = (photoOverrides: Record<string, unknown> = {}) => ({
  [`photos/${PHOTO_ID}`]: readyPhoto(photoOverrides),
  [`events/${EVENT}`]: {
    name: "Casamento",
    inviteSlug: EVENT,
    photoCount: 3,
    photographerCount: 2,
    createdBy: "casal-admin",
  },
  [`events/${EVENT}/photographers/${AUTHOR}`]: { readyCount: 1, authorName: "Tia Márcia" },
});

/** Foto failed nunca contada; evento zerado; sem stat doc (1ª do uid). */
const failedWorld = (photoOverrides: Record<string, unknown> = {}) => ({
  [`photos/${PHOTO_ID}`]: {
    uid: AUTHOR,
    authorName: "Tia Márcia",
    eventId: EVENT,
    status: "failed",
    presetId: "normal",
    source: "camera",
    createdAt: "2027-01-08T22:41:03Z",
    originalPath: ORIGINAL,
    error: "órfã de upload",
    failedAt: "2027-01-09T04:00:00Z",
    ...photoOverrides,
  },
  [`events/${EVENT}`]: {
    name: "Casamento",
    inviteSlug: EVENT,
    photoCount: 0,
    photographerCount: 0,
    createdBy: "casal-admin",
  },
});

/** Doc criado pela trigger E5 quando o doc não existia no finalize. */
const repairWorld = () => ({
  [`photos/${PHOTO_ID}`]: {
    eventId: EVENT,
    uid: AUTHOR,
    status: "failed",
    error:
      "Doc da foto não existia quando o upload finalizou — o cliente deve criá-lo antes de subir.",
    presetId: "normal",
    authorName: null, // "Fotógrafo desconhecido" na UI
    createdAt: "2027-01-08T23:00:00Z",
    failedAt: "2027-01-08T23:00:05Z",
    // sem originalPath e sem source — incompleto por construção
  },
  [`events/${EVENT}`]: {
    name: "Casamento",
    inviteSlug: EVENT,
    photoCount: 0,
    photographerCount: 0,
    createdBy: "casal-admin",
  },
});

interface CallResult {
  result: Promise<unknown>;
  committed: FakeWrite[];
  doc: (path: string) => Record<string, unknown> | undefined;
  saved: Array<{ name: string; data: Buffer }>;
  downloads: string[];
}

const call = (
  fixtures: Record<string, Record<string, unknown>>,
  files: Record<string, Buffer>,
  data: unknown,
  caller: ReprocessCaller | null,
  render: typeof fakeRender = fakeRender,
): CallResult => {
  const store = fakeFirestore(fixtures);
  const bucketFake = fakeBucket(files);
  const result = runReprocess({ db: store.db, bucket: bucketFake.bucket, render }, data, caller);
  return {
    result,
    committed: store.committed,
    doc: store.doc,
    saved: bucketFake.saved,
    downloads: bucketFake.downloads,
  };
};

const expectHttpsError = async (promise: Promise<unknown>, code: string): Promise<HttpsError> => {
  const error = await promise.then(
    () => {
      throw new Error(`esperava erro ${code}, mas resolveu`);
    },
    (err: unknown) => err,
  );
  expect(error).toBeInstanceOf(HttpsError);
  expect((error as HttpsError).code).toBe(code);
  return error as HttpsError;
};

// — Testes ——————————————————————————————————————————————————————————————

describe("parseReprocessInput", () => {
  it("aceita { photoId } e { photoId, presetId } com preset válido", () => {
    expect(parseReprocessInput({ photoId: "p1" })).toEqual({ photoId: "p1" });
    expect(parseReprocessInput({ photoId: "p1", presetId: "dourado" })).toEqual({
      photoId: "p1",
      presetId: "dourado",
    });
  });

  it("rejeita payload ausente, photoId não-string/vazio/longo demais/com barra", () => {
    for (const data of [
      null,
      undefined,
      42,
      "p1",
      {},
      { photoId: 7 },
      { photoId: "" },
      { photoId: "a/b" },
      { photoId: "x".repeat(129) },
    ]) {
      expect(() => parseReprocessInput(data)).toThrow(HttpsError);
    }
  });

  it("rejeita presetId fora da lista, citando os válidos", () => {
    const error = (() => {
      try {
        parseReprocessInput({ photoId: "p1", presetId: "vintage" });
        return null;
      } catch (err) {
        return err as HttpsError;
      }
    })();
    expect(error?.code).toBe("invalid-argument");
    expect(error?.message).toContain(PRESET_IDS.join(", "));
  });
});

describe("reprocessPhoto — matriz de auth", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("deslogado (sem auth) → unauthenticated, sem tocar em nada", async () => {
    const world = call(readyWorld(), { [ORIGINAL]: ORIGINAL_BYTES }, { photoId: PHOTO_ID }, null);
    await expectHttpsError(world.result, "unauthenticated");
    expect(world.committed).toEqual([]);
    expect(world.saved).toEqual([]);
  });

  it("autor da foto (não-admin) reprocessa a própria foto", async () => {
    const world = call(
      readyWorld(),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    await expect(world.result).resolves.toMatchObject({ ok: true, status: "ready" });
    expect(world.doc(`photos/${PHOTO_ID}`)?.status).toBe("ready");
  });

  it("admin reprocessa foto de outro autor", async () => {
    const world = call(readyWorld(), { [ORIGINAL]: ORIGINAL_BYTES }, { photoId: PHOTO_ID }, ADMIN);
    await expect(world.result).resolves.toMatchObject({ ok: true, status: "ready" });
  });

  it("outsider (nem admin nem autor) → permission-denied, sem render e sem writes", async () => {
    const world = call(
      readyWorld(),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      OUTSIDER,
    );
    const error = await expectHttpsError(world.result, "permission-denied");
    expect(error.message).toContain("autor");
    expect(world.committed).toEqual([]);
    expect(world.downloads).toEqual([]);
    expect(world.saved).toEqual([]);
    expect(world.doc(`photos/${PHOTO_ID}`)?.status).toBe("ready");
  });

  it("membro do evento que não é o autor também é barrado (membership não basta)", async () => {
    const fixtures = {
      ...readyWorld(),
      [`events/${EVENT}/members/intruso`]: { slug: EVENT, name: "Intruso" },
    };
    const world = call(fixtures, { [ORIGINAL]: ORIGINAL_BYTES }, { photoId: PHOTO_ID }, OUTSIDER);
    await expectHttpsError(world.result, "permission-denied");
  });
});

describe("reprocessPhoto — troca de preset", () => {
  it("preset novo: derivado filtrado com nome do preset, doc atualizado, sem incremento", async () => {
    const world = call(
      readyWorld(),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID, presetId: "dourado" },
      AUTHOR_CALLER,
    );
    const result = (await world.result) as {
      presetId: string;
      derivatives: Record<string, string>;
    };
    expect(result.presetId).toBe("dourado");
    expect(result.derivatives.filtered).toBe(`derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`);

    // render de fato usou o preset novo, a partir do original
    expect([...world.saved.map((s) => s.name)].sort()).toEqual([
      `derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`,
      `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
      `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
    ]);
    const filtered = world.saved.find((s) => s.name.endsWith("dourado__feed.webp"));
    expect(filtered?.data.toString()).toContain("filtered|dourado");
    expect(filtered?.data.toString()).toContain(ORIGINAL_BYTES.toString());

    const photo = world.doc(`photos/${PHOTO_ID}`);
    expect(photo?.status).toBe("ready");
    expect(photo?.presetId).toBe("dourado");
    expect(photo?.derivatives).toEqual({
      thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
      feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
      filtered: `derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`,
    });

    // foto que JÁ estava ready não incrementa contadores
    expect(world.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 3, photographerCount: 2 });
    expect(world.doc(`events/${EVENT}/photographers/${AUTHOR}`)).toMatchObject({ readyCount: 1 });
  });

  it("troca de volta para normal: campo filtered some do doc (feed cai no `filtered ?? feed`)", async () => {
    const world = call(
      readyWorld({
        presetId: "dourado",
        derivatives: {
          thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
          feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
          filtered: `derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`,
        },
      }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID, presetId: "normal" },
      AUTHOR_CALLER,
    );
    await world.result;
    const photo = world.doc(`photos/${PHOTO_ID}`);
    expect(photo?.presetId).toBe("normal");
    expect(photo?.derivatives).toEqual({
      thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
      feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
    });
    expect(world.saved.map((s) => s.name)).not.toContain(
      `derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`,
    );
  });

  it("sem preset novo, usa o atual do doc (re-render idempotente do admin)", async () => {
    const world = call(
      readyWorld({ presetId: "pb" }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      ADMIN,
    );
    await world.result;
    expect(world.saved.map((s) => s.name)).toContain(`derived/${EVENT}/${PHOTO_ID}/pb__feed.webp`);
    expect(world.doc(`photos/${PHOTO_ID}`)?.presetId).toBe("pb");
    expect(world.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 3, photographerCount: 2 });
  });

  it("presetId inválido no doc → renderiza como 'normal' e documenta no doc", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const world = call(
      readyWorld({ presetId: "vintage" }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    await world.result;
    expect(world.doc(`photos/${PHOTO_ID}`)?.presetId).toBe("normal");
    expect(world.saved.map((s) => s.name)).not.toContain(
      `derived/${EVENT}/${PHOTO_ID}/vintage__feed.webp`,
    );
    expect(console.warn).toHaveBeenCalled();
  });
});

describe("reprocessPhoto — retry de failed", () => {
  it("failed → ready: incrementa photoCount e photographerCount UMA vez, cria stat doc", async () => {
    const world = call(
      failedWorld(),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    await expect(world.result).resolves.toMatchObject({ ok: true, status: "ready" });

    expect(world.doc(`photos/${PHOTO_ID}`)).toMatchObject({
      status: "ready",
      derivatives: {
        thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
        feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
      },
      processedAt: SERVER_TS,
    });
    expect(world.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 1, photographerCount: 1 });
    expect(world.doc(`events/${EVENT}/photographers/${AUTHOR}`)).toMatchObject({
      readyCount: 1,
      authorName: "Tia Márcia",
    });
  });

  it("failed de uid que já tem ready: photographerCount não incrementa de novo", async () => {
    const fixtures = {
      ...failedWorld(),
      [`events/${EVENT}`]: {
        name: "Casamento",
        inviteSlug: EVENT,
        photoCount: 5,
        photographerCount: 2,
        createdBy: "casal-admin",
      },
      [`events/${EVENT}/photographers/${AUTHOR}`]: { readyCount: 4, authorName: "Tia Márcia" },
    };
    const world = call(
      fixtures,
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    await world.result;
    expect(world.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 6, photographerCount: 2 });
    expect(world.doc(`events/${EVENT}/photographers/${AUTHOR}`)).toMatchObject({ readyCount: 5 });
  });

  it("duas passadas (failed→ready, depois re-render) somam photoCount exatamente 1×", async () => {
    const store = fakeFirestore(failedWorld());
    const bucketFake = fakeBucket({ [ORIGINAL]: ORIGINAL_BYTES });
    const deps = { db: store.db, bucket: bucketFake.bucket, render: fakeRender };

    await runReprocess(deps, { photoId: PHOTO_ID }, AUTHOR_CALLER);
    await runReprocess(deps, { photoId: PHOTO_ID, presetId: "noite" }, AUTHOR_CALLER);

    expect(store.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 1, photographerCount: 1 });
    expect(store.doc(`photos/${PHOTO_ID}`)).toMatchObject({ status: "ready", presetId: "noite" });
  });
});

describe("reprocessPhoto — lock `processing`", () => {
  it("foto em processing (outra operação renderizando) → failed-precondition amigável, sem render", async () => {
    const world = call(
      readyWorld({ status: "processing" }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    const error = await expectHttpsError(world.result, "failed-precondition");
    expect(error.message).toContain("já está sendo processada");
    expect(world.downloads).toEqual([]); // nem o original foi baixado
    expect(world.saved).toEqual([]);
    expect(world.committed).toEqual([]); // claim não ganhou → nenhum write
    expect(world.doc(`photos/${PHOTO_ID}`)?.status).toBe("processing");
  });

  it("admin também respeita o lock (não é bypass)", async () => {
    const world = call(
      readyWorld({ status: "processing" }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      ADMIN,
    );
    await expectHttpsError(world.result, "failed-precondition");
  });
});

describe("reprocessPhoto — falha no render", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("ready cujo re-render falha → volta a ready com derivados antigos, contadores intactos", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const world = call(
      readyWorld({
        presetId: "dourado",
        derivatives: {
          thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
          feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
          filtered: `derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`,
        },
      }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID, presetId: "pb" },
      AUTHOR_CALLER,
      boomRender,
    );
    const error = await expectHttpsError(world.result, "internal");
    expect(error.message).toContain("render explodiu");

    const photo = world.doc(`photos/${PHOTO_ID}`);
    expect(photo?.status).toBe("ready"); // nunca regride a failed
    expect(photo?.presetId).toBe("dourado"); // filtro antigo mantido
    expect(photo?.derivatives).toEqual({
      thumb: `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
      feed: `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
      filtered: `derived/${EVENT}/${PHOTO_ID}/dourado__feed.webp`,
    });
    expect(world.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 3, photographerCount: 2 });
  });

  it("e o retry seguinte, com render funcionando, NÃO incrementa de novo (regressão do contador)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = fakeFirestore(readyWorld());
    const bucketFake = fakeBucket({ [ORIGINAL]: ORIGINAL_BYTES });

    await runReprocess(
      { db: store.db, bucket: bucketFake.bucket, render: boomRender },
      { photoId: PHOTO_ID, presetId: "pb" },
      AUTHOR_CALLER,
    ).catch(() => undefined);
    await runReprocess(
      { db: store.db, bucket: bucketFake.bucket, render: fakeRender },
      { photoId: PHOTO_ID, presetId: "pb" },
      AUTHOR_CALLER,
    );

    expect(store.doc(`photos/${PHOTO_ID}`)).toMatchObject({ status: "ready", presetId: "pb" });
    expect(store.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 3, photographerCount: 2 });
    expect(store.doc(`events/${EVENT}/photographers/${AUTHOR}`)).toMatchObject({ readyCount: 1 });
  });

  it("original sumiu do bucket (foto ready) → foto permanece ready e visível", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const world = call(readyWorld(), {}, { photoId: PHOTO_ID }, AUTHOR_CALLER);
    await expectHttpsError(world.result, "internal");
    expect(world.doc(`photos/${PHOTO_ID}`)?.status).toBe("ready");
    expect(world.doc(`photos/${PHOTO_ID}`)?.derivatives).toEqual(readyPhoto().derivatives);
  });

  it("failed cujo re-render falha → markFailed com erro novo (segue reprocessável)", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const world = call(
      failedWorld({ error: "órfã de upload" }),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
      boomRender,
    );
    await expectHttpsError(world.result, "internal");
    expect(world.doc(`photos/${PHOTO_ID}`)).toMatchObject({
      status: "failed",
      error: "render explodiu",
      failedAt: SERVER_TS,
    });
  });
});

describe("reprocessPhoto — doc de reparo (admin extra)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("admin reprocessa doc de reparo: completa originalPath, fica ready e conta 1× (autor null)", async () => {
    const world = call(repairWorld(), { [ORIGINAL]: ORIGINAL_BYTES }, { photoId: PHOTO_ID }, ADMIN);
    await expect(world.result).resolves.toMatchObject({ ok: true, status: "ready" });

    const photo = world.doc(`photos/${PHOTO_ID}`);
    expect(photo?.status).toBe("ready");
    expect(photo?.originalPath).toBe(ORIGINAL); // campo completado
    expect(photo?.authorName).toBeNull(); // "Fotógrafo desconhecido"
    expect([...world.saved.map((s) => s.name)].sort()).toEqual([
      `derived/${EVENT}/${PHOTO_ID}/feed.webp`,
      `derived/${EVENT}/${PHOTO_ID}/thumb.webp`,
    ]);
    expect(world.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 1, photographerCount: 1 });
    expect(world.doc(`events/${EVENT}/photographers/${AUTHOR}`)).toMatchObject({
      readyCount: 1,
      authorName: null,
    });
  });

  it("autor (não-admin) NÃO reprocessa doc de reparo — via de recuperação é do admin", async () => {
    const world = call(
      repairWorld(),
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    const error = await expectHttpsError(world.result, "permission-denied");
    expect(error.message).toContain("admin");
    expect(world.committed).toEqual([]);
    expect(world.doc(`photos/${PHOTO_ID}`)?.originalPath).toBeUndefined();
  });

  it("reparo sem original no bucket → failed-precondition amigável, doc intacto (nem assume o lock)", async () => {
    const world = call(repairWorld(), {}, { photoId: PHOTO_ID }, ADMIN);
    const error = await expectHttpsError(world.result, "failed-precondition");
    expect(error.message).toContain("não encontrado no bucket");
    expect(world.committed).toEqual([]);
    expect(world.doc(`photos/${PHOTO_ID}`)?.status).toBe("failed");
  });

  it("múltiplos candidatos → determinístico (primeiro em ordem), com warn", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const files = {
      [ORIGINAL]: ORIGINAL_BYTES,
      [`originals/${EVENT}/${AUTHOR}/${PHOTO_ID}.jpg`]: Buffer.from("jpeg-dup"),
    };
    const world = call(repairWorld(), files, { photoId: PHOTO_ID }, ADMIN);
    await world.result;
    expect(world.doc(`photos/${PHOTO_ID}`)?.originalPath).toBe(ORIGINAL);
    expect(console.warn).toHaveBeenCalled();
  });

  it("depois de completo, o AUTOR pode reprocessar (troca de filtro) sem listagem", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const store = fakeFirestore(repairWorld());
    const bucketFake = fakeBucket({ [ORIGINAL]: ORIGINAL_BYTES });
    const deps = { db: store.db, bucket: bucketFake.bucket, render: fakeRender };

    await runReprocess(deps, { photoId: PHOTO_ID }, ADMIN); // completa + ready
    await runReprocess(deps, { photoId: PHOTO_ID, presetId: "anos90" }, AUTHOR_CALLER);

    expect(store.doc(`photos/${PHOTO_ID}`)).toMatchObject({
      status: "ready",
      presetId: "anos90",
      authorName: null,
    });
    expect(store.doc(`events/${EVENT}`)).toMatchObject({ photoCount: 1, photographerCount: 1 }); // 1× só
    expect(bucketFake.saved.some((s) => s.name.endsWith("anos90__feed.webp"))).toBe(true);
  });
});

describe("reprocessPhoto — docs e entradas inválidas", () => {
  it("photoId sem doc → not-found", async () => {
    const world = call(
      { [`events/${EVENT}`]: { name: "Casamento" } },
      {},
      { photoId: "não-existe" },
      ADMIN,
    );
    await expectHttpsError(world.result, "not-found");
  });

  it("evento fantasma (R10) → failed-precondition ANTES do render (anti-custo)", async () => {
    const world = call(
      { [`photos/${PHOTO_ID}`]: readyPhoto() },
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      ADMIN,
    );
    const error = await expectHttpsError(world.result, "failed-precondition");
    expect(error.message).toContain("não existe");
    expect(world.downloads).toEqual([]); // nada foi baixado/renderizado
    expect(world.committed).toEqual([]);
  });

  it("originalPath incoerente com o doc (binding doc×caminho da trigger) → failed-precondition, sem render", async () => {
    const alien = `originals/${EVENT}/outro-uid/${PHOTO_ID}.heic`;
    const world = call(
      readyWorld({ originalPath: alien }),
      { [alien]: ORIGINAL_BYTES, [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      AUTHOR_CALLER,
    );
    const error = await expectHttpsError(world.result, "failed-precondition");
    expect(error.message).toContain("originalPath incoerente");
    expect(world.downloads).toEqual([]);
    expect(world.saved).toEqual([]);
    expect(world.committed).toEqual([]);
    expect(world.doc(`photos/${PHOTO_ID}`)?.status).toBe("ready");
  });

  it("doc sem eventId/uid coerentes → failed-precondition", async () => {
    const world = call(
      { [`photos/${PHOTO_ID}`]: readyPhoto({ eventId: 42 }), [`events/${EVENT}`]: {} },
      { [ORIGINAL]: ORIGINAL_BYTES },
      { photoId: PHOTO_ID },
      ADMIN,
    );
    await expectHttpsError(world.result, "failed-precondition");
  });
});

describe("reads-before-writes — regressão (transações)", () => {
  it("o fake pega read-after-write (prova que a guarda dos testes funciona)", async () => {
    const store = fakeFirestore({ [`photos/${PHOTO_ID}`]: { status: "uploading" } });
    await expect(
      store.runTransaction(async (tx) => {
        tx.update({ path: `photos/${PHOTO_ID}` }, { status: "x" });
        await tx.get({ path: `photos/${PHOTO_ID}` });
      }),
    ).rejects.toThrow("read-after-write");
  });

  it("claim com extraUpdate, transação final e restore/markFailed: leituras antes das escritas", async () => {
    // Os fluxos acima já correm sobre o fake que lança em read-after-write;
    // aqui o caminho do reparo (claim com extraUpdate) + transação final +
    // restoreReady numa única passada, para garantir que TODAS as
    // transações do E7 seguem a disciplina.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const store = fakeFirestore(repairWorld());
    const bucketOk = fakeBucket({ [ORIGINAL]: ORIGINAL_BYTES });

    const first = await runReprocess(
      { db: store.db, bucket: bucketOk.bucket, render: fakeRender },
      { photoId: PHOTO_ID },
      ADMIN,
    );
    expect(first.ok).toBe(true);

    // falha de render numa foto ready: restoreReady também é reads-first
    await runReprocess(
      { db: store.db, bucket: bucketOk.bucket, render: boomRender },
      { photoId: PHOTO_ID, presetId: "pb" },
      ADMIN,
    ).catch(() => undefined);
    expect(store.doc(`photos/${PHOTO_ID}`)?.status).toBe("ready");
  });
});
