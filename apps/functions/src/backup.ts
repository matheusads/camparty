/**
 * Backup diário dos originais (E8b, AGENTS.md §4 "Proteção dos originais"):
 * sincronização incremental e idempotente de `originals/` do bucket principal
 * para um segundo bucket, via cópia server-side do Cloud Storage. Os originais
 * são create-only/imutáveis nas rules, então "já existe no destino" pode ser
 * pulado sem checar conteúdo — segunda execução sem objetos novos copia zero.
 *
 * Só `originals/`: `derived/` é reconstruível a partir do original e não entra
 * (cópia/resto de egress à toa). Objeto novo que surge durante a listagem é
 * corrida benigna — a próxima execução diária o pega.
 *
 * Falhas de cópia individuais NÃO derrubam o lote na hora: são registradas,
 * as demais cópias continuam, o resumo é logado/gravado e só então a função
 * lança um erro agregado — a invocação fica vermelha no Scheduler/logs (nada
 * de backup silenciosamente furado) sem o resumo mentir.
 *
 * Os tipos são os do `@google-cloud/storage` (o mesmo pacote que o Admin SDK
 * usa internamente): o `Bucket` retornado por `getStorage().bucket()` é
 * atribuível a `BackupBucket` por estrutura, e os testes injetam fakes
 * paginados via cast no boundary (mesmo padrão dos fakes de
 * `reprocess.test.ts`) — sem rede/gcloud.
 */
import type { Bucket, File as StorageFile } from "@google-cloud/storage";

export type BackupBucket = Bucket;
export type BackupFile = StorageFile;

interface BackupPage {
  pageToken?: string;
}

/** Prefixo sincronizado — só originais, nunca `derived/` (reconstrutível). */
export const ORIGINALS_PREFIX = "originals/";

/** Tamanho de página no listing manual (o limite do Storage é 1000/página). */
export const BACKUP_PAGE_SIZE = 1000;

/** Cópias em lotes pequenos: limita rajada de rewrites sem serializar o backfill. */
export const BACKUP_COPY_CONCURRENCY = 8;

/** Teto da lista de falhas no resumo (o contador `failed` segue exato). */
export const MAX_RECORDED_FAILURES = 50;

export interface BackupFailure {
  path: string;
  error: string;
}

export interface BackupSummary {
  lastRunAt: string;
  sourceBucket: string;
  backupBucket: string;
  /** Objetos únicos sob `originals/` no bucket origem nesta execução. */
  originalsTotal: number;
  /** Já presentes no destino — pulados (idempotência dos imutáveis). */
  alreadyPresent: number;
  copied: number;
  failed: number;
  /** Primeiras falhas (até MAX_RECORDED_FAILURES). */
  failures: BackupFailure[];
}

export interface BackupDeps {
  sourceBucket: BackupBucket;
  backupBucket: BackupBucket;
  /** Gravador best-effort do resumo (wrapper usa `config/backup`); injetável. */
  recordSummary?: (summary: BackupSummary) => Promise<void>;
  /** Relógio injetável para os testes; default = agora. */
  now?: () => Date;
}

interface BucketConfigLike {
  storageBucket?: string;
  projectId?: string;
}

/**
 * Bucket origem: o default do projeto (`<projectId>.firebasestorage.app`),
 * que é o `storageBucket` do `firebaseConfig()` em produção. Sem nenhum dos
 * dois, falhar claro em vez de inventar nome.
 */
export function resolveSourceBucketName(config: BucketConfigLike | null | undefined): string {
  if (config?.storageBucket) {
    return config.storageBucket;
  }
  if (config?.projectId) {
    return `${config.projectId}.firebasestorage.app`;
  }
  throw new Error(
    "syncOriginalsBackup: bucket de origem indeterminado — firebaseConfig() sem storageBucket nem projectId.",
  );
}

/**
 * Bucket destino: `ORIGINALS_BACKUP_BUCKET` (env/param) quando definido;
 * senão o nome determinístico `<projectId>-originals-backup` — que é como os
 * buckets reais são criados em staging (`camparty-staging-originals-backup`)
 * e produção (`camparty-originals-backup`, ver docs/infra.md).
 */
export function resolveBackupBucketName(
  explicit: string | null | undefined,
  config: BucketConfigLike | null | undefined,
): string {
  const trimmed = explicit?.trim();
  if (trimmed) {
    return trimmed;
  }
  if (config?.projectId) {
    return `${config.projectId}-originals-backup`;
  }
  throw new Error(
    "syncOriginalsBackup: bucket de backup indeterminado — defina ORIGINALS_BACKUP_BUCKET ou tenha projectId no firebaseConfig().",
  );
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/**
 * Lista TODOS os objetos sob o prefixo, seguindo a paginação do Storage até
 * acabar (coleções com >1000 fotos são o caso normal depois do casamento —
 * uma única página silenciosamente perderia o resto). Dedup por nome: objeto
 * criado durante o listing pode reaparecer entre páginas e não pode contar
 * nem copiar duas vezes. Placeholders de "pasta" (nome == prefixo ou
 * terminando em `/`) não são arquivos — fora.
 */
export async function listOriginals(bucket: BackupBucket, label: string): Promise<BackupFile[]> {
  const byName = new Map<string, BackupFile>();
  let pageToken: string | undefined;
  try {
    for (;;) {
      const [files, nextPage] = await bucket.getFiles({
        prefix: ORIGINALS_PREFIX,
        autoPaginate: false,
        maxResults: BACKUP_PAGE_SIZE,
        ...(pageToken ? { pageToken } : {}),
      });
      for (const file of files) {
        if (!file.name.startsWith(ORIGINALS_PREFIX)) {
          continue;
        }
        if (file.name === ORIGINALS_PREFIX || file.name.endsWith("/")) {
          continue;
        }
        if (!byName.has(file.name)) {
          byName.set(file.name, file);
        }
      }
      const nextToken = (nextPage as BackupPage | undefined)?.pageToken;
      if (!nextToken) {
        break;
      }
      if (nextToken === pageToken) {
        throw new Error("a paginação repetiu o mesmo pageToken (loop detectado)");
      }
      pageToken = nextToken;
    }
  } catch (err) {
    throw new Error(
      `syncOriginalsBackup: falha ao listar ${label} gs://${bucket.name} sob "${ORIGINALS_PREFIX}": ${errorMessage(err)}`,
    );
  }
  return [...byName.values()];
}

async function assertBucketUsable(bucket: BackupBucket, label: string): Promise<void> {
  let exists: boolean;
  try {
    [exists] = await bucket.exists();
  } catch (err) {
    throw new Error(
      `syncOriginalsBackup: bucket ${label} gs://${bucket.name} inacessível: ${errorMessage(err)}`,
    );
  }
  if (!exists) {
    throw new Error(
      `syncOriginalsBackup: bucket ${label} gs://${bucket.name} não existe — provisione antes do sync (docs/infra.md).`,
    );
  }
}

/**
 * Um sync completo: confere os dois buckets, lista origem e destino inteiros,
 * copia server-side (`file.copy` para o File de mesmo path no destino) tudo
 * que falta — em lotes de BACKUP_COPY_CONCURRENCY — e fecha com resumo logado
 * (e gravado via `recordSummary`, best-effort). Falha de cópia vira item do
 * resumo e erro agregado lançado ao final, depois do resumo.
 */
export async function syncOriginalsBackup(deps: BackupDeps): Promise<BackupSummary> {
  const { sourceBucket, backupBucket } = deps;
  if (sourceBucket.name === backupBucket.name) {
    throw new Error(
      `syncOriginalsBackup: origem e destino são o mesmo bucket (gs://${sourceBucket.name}) — backup para si mesmo não protege nada.`,
    );
  }
  await assertBucketUsable(sourceBucket, "de origem");
  await assertBucketUsable(backupBucket, "de backup");

  const sourceFiles = await listOriginals(sourceBucket, "o bucket de origem");
  const backupFiles = await listOriginals(backupBucket, "o bucket de backup");
  const present = new Set(backupFiles.map((file) => file.name));

  const missing = sourceFiles.filter((file) => !present.has(file.name));
  const alreadyPresent = sourceFiles.length - missing.length;

  let copied = 0;
  const failures: BackupFailure[] = [];
  let failed = 0;
  for (let i = 0; i < missing.length; i += BACKUP_COPY_CONCURRENCY) {
    const chunk = missing.slice(i, i + BACKUP_COPY_CONCURRENCY);
    const outcomes = await Promise.all(
      chunk.map(async (file) => {
        try {
          // Path preservado: o destino é o File de MESMO nome no backup.
          await file.copy(backupBucket.file(file.name));
          return null;
        } catch (err) {
          return { path: file.name, error: errorMessage(err) };
        }
      }),
    );
    for (const outcome of outcomes) {
      if (outcome === null) {
        copied += 1;
      } else {
        failed += 1;
        console.error(`syncOriginalsBackup: falha ao copiar ${outcome.path}: ${outcome.error}`);
        if (failures.length < MAX_RECORDED_FAILURES) {
          failures.push(outcome);
        }
      }
    }
  }

  const summary: BackupSummary = {
    lastRunAt: (deps.now?.() ?? new Date()).toISOString(),
    sourceBucket: sourceBucket.name,
    backupBucket: backupBucket.name,
    originalsTotal: sourceFiles.length,
    alreadyPresent,
    copied,
    failed,
    failures,
  };
  console.log(
    `syncOriginalsBackup: origem=gs://${summary.sourceBucket} destino=gs://${summary.backupBucket} total=${summary.originalsTotal} jaExistiam=${summary.alreadyPresent} copiados=${summary.copied} falhas=${summary.failed}`,
  );

  if (deps.recordSummary) {
    try {
      await deps.recordSummary(summary);
    } catch (err) {
      // Resumo gravado é ajuda operacional, não o backup: não derruba a
      // invocação por causa dele (mas fica no log, sem engolir).
      console.error(
        `syncOriginalsBackup: falha ao gravar o resumo (${errorMessage(err)}) — o backup em si não é afetado.`,
      );
    }
  }

  if (summary.failed > 0) {
    const first = summary.failures
      .slice(0, 3)
      .map((failure) => `${failure.path} (${failure.error})`)
      .join("; ");
    throw new Error(
      `syncOriginalsBackup: ${summary.failed} de ${missing.length} cópia(s) falharam de gs://${summary.sourceBucket} para gs://${summary.backupBucket} — ${first}`,
    );
  }
  return summary;
}
