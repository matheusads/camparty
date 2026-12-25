import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type BackupBucket,
  type BackupSummary,
  MAX_RECORDED_FAILURES,
  resolveBackupBucketName,
  resolveSourceBucketName,
  syncOriginalsBackup,
} from "./backup";

// — Fake de bucket paginado (sem rede/gcloud) ————————————————————————————————

interface FakeCopy {
  from: string;
  to: string;
  destBucket: string;
}

interface FakeBucketOptions {
  /** Tamanho de página "do servidor" (default 1000, o limite real do GCS). */
  pageSize?: number;
  exists?: boolean;
  existsError?: Error;
  listError?: Error;
  /** Nomes cuja cópia deve falhar. */
  failCopyFor?: string[];
}

interface FakeInternal {
  objects: Set<string>;
  copies: FakeCopy[];
  listCalls: Array<{ prefix: string; pageToken?: string; autoPaginate?: boolean }>;
}

/** Registro nome→fake para o `copy` achar o destino pelo File recebido. */
const registry = new Map<string, FakeInternal>();

function fakeBucket(
  name: string,
  initial: string[],
  opts: FakeBucketOptions = {},
): { bucket: BackupBucket; internal: FakeInternal } {
  const internal: FakeInternal = {
    objects: new Set(initial),
    copies: [],
    listCalls: [],
  };
  registry.set(name, internal);
  const pageSize = opts.pageSize ?? 1000;
  const failCopyFor = new Set(opts.failCopyFor ?? []);

  const bucket = {
    name,
    exists: async (): Promise<[boolean]> => {
      if (opts.existsError) {
        throw opts.existsError;
      }
      return [opts.exists ?? true];
    },
    file: (fileName: string) => ({
      name: fileName,
      // Propriedade extra só do fake: o copy() resolve o bucket dono do File.
      bucketName: name,
      copy: async (dest: { name: string; bucketName?: string }) => {
        if (failCopyFor.has(fileName)) {
          throw new Error(`rewrite recusado para ${fileName}`);
        }
        const destBucket = dest.bucketName ?? "?";
        internal.copies.push({ from: fileName, to: dest.name, destBucket });
        registry.get(destBucket)?.objects.add(dest.name);
        return [dest];
      },
    }),
    getFiles: async (options: {
      prefix: string;
      maxResults?: number;
      pageToken?: string;
      autoPaginate?: boolean;
    }) => {
      internal.listCalls.push({
        prefix: options.prefix,
        pageToken: options.pageToken,
        autoPaginate: options.autoPaginate,
      });
      if (opts.listError) {
        throw opts.listError;
      }
      const matching = [...internal.objects]
        .filter((objectName) => objectName.startsWith(options.prefix))
        .sort();
      const effectivePageSize = Math.min(pageSize, options.maxResults ?? pageSize);
      const offset = options.pageToken ? Number(options.pageToken) : 0;
      const page = matching.slice(offset, offset + effectivePageSize);
      const files = page.map((fileName) => bucket.file(fileName));
      const nextOffset = offset + page.length;
      const nextPage = nextOffset < matching.length ? { pageToken: String(nextOffset) } : {};
      return [files, nextPage];
    },
  };
  return { bucket: bucket as unknown as BackupBucket, internal };
}

const SRC = "camparty-staging.firebasestorage.app";
const DST = "camparty-staging-originals-backup";
const NOW = new Date("2026-12-24T06:00:00.000Z");

const orig = (id: string) => `originals/casamento-k3x9/maria/${id}.heic`;

/** Nomes pNNNNN.heic sob o prefixo, para o teste de paginação >1000. */
function manyOriginals(count: number): string[] {
  return Array.from({ length: count }, (_unused, i) => orig(`p${String(i).padStart(5, "0")}`));
}

beforeEach(() => {
  registry.clear();
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.restoreAllMocks();
});

// — Testes ————————————————————————————————————————————————————————————————————

describe("syncOriginalsBackup — cópia incremental", () => {
  it("copia só os ausentes, pula os existentes e preserva o path originals/...", async () => {
    const source = fakeBucket(SRC, [orig("a"), orig("b"), orig("c")]);
    const backup = fakeBucket(DST, [orig("b")]);
    const recorded: BackupSummary[] = [];

    const summary = await syncOriginalsBackup({
      sourceBucket: source.bucket,
      backupBucket: backup.bucket,
      recordSummary: async (s) => {
        recorded.push(s);
      },
      now: () => NOW,
    });

    expect(summary).toMatchObject({
      lastRunAt: NOW.toISOString(),
      sourceBucket: SRC,
      backupBucket: DST,
      originalsTotal: 3,
      alreadyPresent: 1,
      copied: 2,
      failed: 0,
      failures: [],
    });
    // destino ficou com os três, mesmos paths relativos
    expect([...backup.internal.objects].sort()).toEqual([orig("a"), orig("b"), orig("c")]);
    // só a e c foram copiados, para o MESMO nome no bucket de backup
    expect(source.internal.copies).toEqual([
      { from: orig("a"), to: orig("a"), destBucket: DST },
      { from: orig("c"), to: orig("c"), destBucket: DST },
    ]);
    expect(recorded).toEqual([summary]);
  });

  it("não copia derived/ nem placeholder de pasta — só arquivos sob originals/", async () => {
    const source = fakeBucket(SRC, [
      orig("a"),
      "derived/casamento-k3x9/a/thumb.webp",
      "originals/",
    ]);
    const backup = fakeBucket(DST, []);

    const summary = await syncOriginalsBackup({
      sourceBucket: source.bucket,
      backupBucket: backup.bucket,
    });

    expect(summary.originalsTotal).toBe(1);
    expect(summary.copied).toBe(1);
    expect([...backup.internal.objects]).toEqual([orig("a")]);
  });

  it("bucket de origem vazio: nada a copiar, resumo zerado, sem erro", async () => {
    const source = fakeBucket(SRC, []);
    const backup = fakeBucket(DST, []);

    const summary = await syncOriginalsBackup({
      sourceBucket: source.bucket,
      backupBucket: backup.bucket,
    });

    expect(summary).toMatchObject({ originalsTotal: 0, copied: 0, failed: 0 });
  });

  it("segunda execução sem objetos novos é idempotente: copia zero", async () => {
    const source = fakeBucket(SRC, [orig("a"), orig("b")]);
    const backup = fakeBucket(DST, []);
    const deps = { sourceBucket: source.bucket, backupBucket: backup.bucket };

    const first = await syncOriginalsBackup(deps);
    expect(first.copied).toBe(2);

    const second = await syncOriginalsBackup(deps);
    expect(second).toMatchObject({ originalsTotal: 2, alreadyPresent: 2, copied: 0, failed: 0 });
    // nenhuma cópia nova na segunda passada
    expect(source.internal.copies).toHaveLength(2);
  });
});

describe("syncOriginalsBackup — paginação completa (>1000 objetos)", () => {
  it("segue os pageTokens da origem até o fim e copia além da primeira página", async () => {
    const total = 2205;
    const source = fakeBucket(SRC, manyOriginals(total));
    const backup = fakeBucket(DST, []);

    const summary = await syncOriginalsBackup({
      sourceBucket: source.bucket,
      backupBucket: backup.bucket,
    });

    expect(summary.originalsTotal).toBe(total);
    expect(summary.copied).toBe(total);
    expect(summary.failed).toBe(0);
    expect(backup.internal.objects.size).toBe(total);
    // 2205 objetos a 1000/página = 3 páginas, tokens encadeados, manual
    expect(source.internal.listCalls).toHaveLength(3);
    expect(source.internal.listCalls.map((call) => call.pageToken)).toEqual([
      undefined,
      "1000",
      "2000",
    ]);
    expect(source.internal.listCalls.every((call) => call.prefix === "originals/")).toBe(true);
    expect(source.internal.listCalls.every((call) => call.autoPaginate === false)).toBe(true);
    // o último objeto (página 2) chegou ao backup — nada ficou para trás
    expect(backup.internal.objects.has(orig("p02204"))).toBe(true);
  });

  it("lista o destino paginado também: existentes além da 1ª página são pulados", async () => {
    const total = 1001;
    const source = fakeBucket(SRC, manyOriginals(total));
    const backup = fakeBucket(DST, manyOriginals(total));

    const summary = await syncOriginalsBackup({
      sourceBucket: source.bucket,
      backupBucket: backup.bucket,
    });

    expect(summary).toMatchObject({ originalsTotal: total, alreadyPresent: total, copied: 0 });
    expect(source.internal.copies).toEqual([]);
  });
});

describe("syncOriginalsBackup — falhas", () => {
  it("erro num objeto não corrompe os demais: copia o resto, registra e lança agregado ao final", async () => {
    const source = fakeBucket(SRC, [orig("a"), orig("b"), orig("c")], {
      failCopyFor: [orig("b")],
    });
    const backup = fakeBucket(DST, []);
    const recorded: BackupSummary[] = [];

    await expect(
      syncOriginalsBackup({
        sourceBucket: source.bucket,
        backupBucket: backup.bucket,
        recordSummary: async (s) => {
          recorded.push(s);
        },
      }),
    ).rejects.toThrow(/1 de 3 cópia\(s\) falharam/);

    // a e c foram copiados; b ficou de fora (próxima execução diária tenta de novo)
    expect([...backup.internal.objects].sort()).toEqual([orig("a"), orig("c")]);

    // o resumo NÃO mente: foi gravado ANTES do erro agregado, com a falha itemizada
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      originalsTotal: 3,
      alreadyPresent: 0,
      copied: 2,
      failed: 1,
    });
    expect(recorded[0]?.failures).toEqual([
      { path: orig("b"), error: `rewrite recusado para ${orig("b")}` },
    ]);
    expect(console.error).toHaveBeenCalled();
  });

  it("destino inexistente lança erro claro (não engole, não copia nada)", async () => {
    const source = fakeBucket(SRC, [orig("a")]);
    const backup = fakeBucket(DST, [], { exists: false });

    await expect(
      syncOriginalsBackup({ sourceBucket: source.bucket, backupBucket: backup.bucket }),
    ).rejects.toThrow(`bucket de backup gs://${DST} não existe`);
    expect(source.internal.copies).toEqual([]);
    expect(source.internal.listCalls).toEqual([]);
  });

  it("destino inacessível (exists lança) vira erro claro com a causa", async () => {
    const source = fakeBucket(SRC, [orig("a")]);
    const backup = fakeBucket(DST, [], { existsError: new Error("403 Forbidden") });

    await expect(
      syncOriginalsBackup({ sourceBucket: source.bucket, backupBucket: backup.bucket }),
    ).rejects.toThrow(`bucket de backup gs://${DST} inacessível: 403 Forbidden`);
  });

  it("falha ao listar o destino é erro claro, sem copiar nada às cegas", async () => {
    const source = fakeBucket(SRC, [orig("a")]);
    const backup = fakeBucket(DST, [], { listError: new Error("timeout do GCS") });

    await expect(
      syncOriginalsBackup({ sourceBucket: source.bucket, backupBucket: backup.bucket }),
    ).rejects.toThrow(`falha ao listar o bucket de backup gs://${DST}`);
    expect(source.internal.copies).toEqual([]);
  });

  it("origem inexistente também falha claro", async () => {
    const source = fakeBucket(SRC, [], { exists: false });
    const backup = fakeBucket(DST, []);

    await expect(
      syncOriginalsBackup({ sourceBucket: source.bucket, backupBucket: backup.bucket }),
    ).rejects.toThrow(`bucket de origem gs://${SRC} não existe`);
  });

  it("origem == destino é recusado (backup para si mesmo não protege nada)", async () => {
    const only = fakeBucket(SRC, [orig("a")]);

    await expect(
      syncOriginalsBackup({ sourceBucket: only.bucket, backupBucket: only.bucket }),
    ).rejects.toThrow("o mesmo bucket");
  });

  it("falha ao gravar o resumo é best-effort: loga e NÃO derruba o backup", async () => {
    const source = fakeBucket(SRC, [orig("a")]);
    const backup = fakeBucket(DST, []);

    const summary = await syncOriginalsBackup({
      sourceBucket: source.bucket,
      backupBucket: backup.bucket,
      recordSummary: async () => {
        throw new Error("firestore fora");
      },
    });

    expect(summary.copied).toBe(1);
    expect([...backup.internal.objects]).toEqual([orig("a")]);
    expect(console.error).toHaveBeenCalled();
  });

  it("lista de falhas do resumo é limitada, mas o contador failed segue exato", async () => {
    const names = Array.from({ length: MAX_RECORDED_FAILURES + 10 }, (_u, i) => orig(`f${i}`));
    const source = fakeBucket(SRC, names, { failCopyFor: names });
    const backup = fakeBucket(DST, []);
    const recorded: BackupSummary[] = [];

    await expect(
      syncOriginalsBackup({
        sourceBucket: source.bucket,
        backupBucket: backup.bucket,
        recordSummary: async (s) => {
          recorded.push(s);
        },
      }),
    ).rejects.toThrow();
    expect(recorded[0]?.failed).toBe(MAX_RECORDED_FAILURES + 10);
    expect(recorded[0]?.failures).toHaveLength(MAX_RECORDED_FAILURES);
    expect(backup.internal.objects.size).toBe(0);
  });
});

describe("resolução de nomes de bucket", () => {
  it("origem: storageBucket do firebaseConfig vence; senão <projectId>.firebasestorage.app", () => {
    expect(
      resolveSourceBucketName({ storageBucket: "x.firebasestorage.app", projectId: "camparty" }),
    ).toBe("x.firebasestorage.app");
    expect(resolveSourceBucketName({ projectId: "camparty-staging" })).toBe(
      "camparty-staging.firebasestorage.app",
    );
    expect(() => resolveSourceBucketName(null)).toThrow("bucket de origem indeterminado");
    expect(() => resolveSourceBucketName({})).toThrow("bucket de origem indeterminado");
  });

  it("destino: env explícito vence; senão <projectId>-originals-backup (staging e produção)", () => {
    expect(resolveBackupBucketName("bucket-manual", { projectId: "camparty-staging" })).toBe(
      "bucket-manual",
    );
    expect(
      resolveBackupBucketName("  bucket-com-espaco  ", { projectId: "camparty-staging" }),
    ).toBe("bucket-com-espaco");
    expect(resolveBackupBucketName("", { projectId: "camparty-staging" })).toBe(
      "camparty-staging-originals-backup",
    );
    expect(resolveBackupBucketName(undefined, { projectId: "camparty" })).toBe(
      "camparty-originals-backup",
    );
    expect(() => resolveBackupBucketName(undefined, null)).toThrow(
      "bucket de backup indeterminado",
    );
  });
});
