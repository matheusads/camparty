import type { DerivedPaths } from "./paths";
import type { RenderedDerivatives } from "./pipeline";

/**
 * Superfície do bucket usada pelo código de derivados — tipagem estrutural
 * para os testes passarem doubles sem depender de @google-cloud/storage (o
 * Bucket real do Admin SDK satisfaz por estrutura).
 */
export interface StorageFile {
  download(): Promise<[Buffer]>;
  getMetadata(): Promise<[{ contentType?: string }, ...unknown[]]>;
  save(data: Buffer, options: { contentType: string; resumable: boolean }): Promise<void>;
}

export interface StorageBucket {
  file(name: string): StorageFile;
  getFiles(options: { prefix: string }): Promise<[Array<{ name: string }>, ...unknown[]]>;
}

/** Opções de upload dos derivados: WebP, upload simples (sem multipart). */
export const SAVE_DERIVED = {
  contentType: "image/webp",
  resumable: false,
} as const;

/**
 * Sobe os derivados ANTES de qualquer mudança de status (disciplina §4,
 * compartilhada pela trigger E5 e pela callable E7): um doc 'ready' sem
 * arquivo no bucket seria pior que um 'failed' reprocessável. Paths
 * idênticos em retry — conteúdo determinístico, último write vence.
 */
export async function saveDerivatives(
  bucket: StorageBucket,
  paths: DerivedPaths,
  rendered: RenderedDerivatives,
): Promise<void> {
  const uploads: Promise<void>[] = [
    bucket.file(paths.thumb).save(rendered.thumb, SAVE_DERIVED),
    bucket.file(paths.feed).save(rendered.feed, SAVE_DERIVED),
  ];
  if (paths.filtered && rendered.filtered) {
    uploads.push(bucket.file(paths.filtered).save(rendered.filtered, SAVE_DERIVED));
  }
  await Promise.all(uploads);
}
