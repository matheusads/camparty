/**
 * Órfãos de upload (AGENTS.md §4): docs `photos` que ficaram em `uploading`
 * porque o upload nunca concluiu (aba fechada, storage evicted etc.).
 * A scheduled function diária os marca como `failed` — reprocessáveis.
 */
export const ORPHAN_TTL_HOURS = 48;

/** Data-limite: docs criados antes dela são órfãos. */
export function orphanCutoff(now: Date, ttlHours: number = ORPHAN_TTL_HOURS): Date {
  return new Date(now.getTime() - ttlHours * 3_600_000);
}

/**
 * `true` se o doc está órfão (createdAt > TTL atrás). `createdAt` ausente ou
 * inválido também conta como órfão — não há como provar que é recente, e um
 * doc `uploading` sem data é anomalia que o admin precisa ver.
 */
export function isOrphaned(
  createdAt: Date | null | undefined,
  now: Date,
  ttlHours: number = ORPHAN_TTL_HOURS,
): boolean {
  if (!(createdAt instanceof Date) || Number.isNaN(createdAt.getTime())) {
    return true;
  }
  return createdAt.getTime() < orphanCutoff(now, ttlHours).getTime();
}
