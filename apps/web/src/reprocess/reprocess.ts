/**
 * Regras PURAS da UI de reprocesso/troca de filtro (E7b) — sem Firebase.
 *
 * A callable `reprocessPhoto({ photoId, presetId? })` (E7a,
 * apps/functions/src/reprocess.ts) é a ÚNICA via de re-render (R3): o
 * autor troca o filtro das próprias fotos e tenta de novo as falhas; o
 * admin pode reprocessar qualquer foto do evento e tem a visão de falhas.
 * Este módulo concentra o que decide POR FOTO quem pode agir, o estado
 * ocupado (labels) e a validação do payload — testável sem browser.
 */

import { isPresetId, normalizePresetId, type PresetId } from "../presets";

/** Contrato com apps/functions/src/reprocess.ts (parseReprocessInput). */
export const REPROCESS_FUNCTION_NAME = "reprocessPhoto";
export const REPROCESS_REGION = "us-central1";
export const MAX_PHOTO_ID_LENGTH = 128;

export const FILTER_BUSY_TEXT = "Aplicando filtro…";
export const RETRY_BUSY_TEXT = "Reprocessando…";
export const AUTHOR_RETRY_BUTTON_TEXT = "Tentar novamente";
export const ADMIN_RETRY_BUTTON_TEXT = "Reprocessar";

export interface ReprocessPayload {
  photoId: string;
  presetId?: PresetId;
}

export type ReprocessPayloadResult =
  { ok: true; payload: ReprocessPayload } | { ok: false; error: string };

/**
 * Valida o payload ANTES de chamar a callable (mesma matriz do servidor:
 * photoId string não-vazio, ≤128 chars e sem "/" — nunca path; presetId
 * opcional, se presente tem que ser um dos 5 presets). Sem presetId =
 * retry/re-render com o preset atual do doc.
 */
export function buildReprocessPayload(
  photoId: unknown,
  presetId?: unknown,
): ReprocessPayloadResult {
  if (
    typeof photoId !== "string" ||
    photoId.length === 0 ||
    photoId.length > MAX_PHOTO_ID_LENGTH ||
    photoId.includes("/")
  ) {
    return { ok: false, error: "Foto inválida para reprocessar." };
  }
  if (presetId === undefined) {
    return { ok: true, payload: { photoId } };
  }
  if (!isPresetId(presetId)) {
    return { ok: false, error: "Filtro inválido para aplicar." };
  }
  return { ok: true, payload: { photoId, presetId } };
}

/** Quem está olhando o álbum: uid da sessão (null = sem auth) + claim admin. */
export interface PhotoViewer {
  uid: string | null;
  isAdmin: boolean;
}

export interface PhotoOwnership {
  uid: string;
}

/**
 * Pode trocar o filtro / tentar de novo esta foto? Admin sempre; o autor
 * só nas próprias (`photo.uid === auth.uid`) — espelha a autorização da
 * callable E7a (não é a única barreira: o servidor revalida).
 */
export function canReprocessPhoto(photo: PhotoOwnership, viewer: PhotoViewer): boolean {
  if (viewer.isAdmin) {
    return true;
  }
  if (viewer.uid === null || photo.uid.length === 0) {
    return false;
  }
  return photo.uid === viewer.uid;
}

/** Operação em andamento por foto (para desabilitar o seletor/botão). */
export type ReprocessPending = { kind: "filter"; presetId: PresetId } | { kind: "retry" };

export function pendingForFilter(presetId: PresetId): ReprocessPending {
  return { kind: "filter", presetId };
}

export function pendingForRetry(): ReprocessPending {
  return { kind: "retry" };
}

/** Texto do estado ocupado: filtro tem label própria; retry, outra. */
export function reprocessBusyText(pending: ReprocessPending): string {
  return pending.kind === "filter" ? FILTER_BUSY_TEXT : RETRY_BUSY_TEXT;
}

/**
 * Estado do seletor de preset de UMA foto: qual opção aparece marcada,
 * se está desabilitado e o texto de ocupado (null = livre).
 * - Em troca de filtro em andamento, mostra o preset alvo (o clique não
 *   "volta" para o antigo enquanto a chamada roda).
 * - Em erro/ocioso, mostra o preset ATUAL do doc — erro mantém o antigo.
 */
export function filterControlState(
  photoPresetId: string,
  pending: ReprocessPending | undefined,
): { selected: PresetId; disabled: boolean; busyText: string | null } {
  const current = normalizePresetId(photoPresetId);
  if (pending === undefined) {
    return { selected: current, disabled: false, busyText: null };
  }
  return {
    selected: pending.kind === "filter" ? pending.presetId : current,
    disabled: true,
    busyText: reprocessBusyText(pending),
  };
}

/** Erro da callable → mensagem amigável em pt-BR (nunca stack/código cru). */
export function reprocessErrorMessage(err: unknown): string {
  const candidate = err as { code?: unknown; message?: unknown } | null;
  const rawCode = typeof candidate?.code === "string" ? candidate.code : "";
  const code = rawCode.replace(/^functions\//, "");
  const message = typeof candidate?.message === "string" ? candidate.message : "";

  switch (code) {
    case "unauthenticated":
      return "Sua sessão expirou — entre de novo no evento para continuar.";
    case "permission-denied":
      return "Você não tem permissão para alterar esta foto.";
    case "not-found":
      return "Foto não encontrada — ela pode ter sido removida.";
    case "invalid-argument":
      return "Não foi possível aplicar a alteração (dados inválidos).";
    case "failed-precondition":
      if (/já está sendo processada/i.test(message)) {
        return "Outra operação está processando esta foto — tente de novo em instantes.";
      }
      return "Não foi possível processar esta foto agora. Tente de novo.";
    default:
      return "Não foi possível aplicar a alteração agora. Tente de novo.";
  }
}

/** Campos da visão admin de falhas (docs/data-model.md §3.3). */
export interface AdminFailedPhoto {
  photoId: string;
  uid: string;
  authorName: string;
  error: string | null;
  createdAt: number | null;
}

function toMillis(value: unknown): number | null {
  return typeof (value as { toMillis?: unknown })?.toMillis === "function"
    ? (value as { toMillis: () => number }).toMillis()
    : null;
}

export interface PhotoDocLike {
  id: string;
  data: Record<string, unknown>;
}

/**
 * Mapeia docs `photos` para a visão admin de falhas — só admin enxerga
 * (sem claim devolve [] mesmo recebendo docs); não-admin nunca ganha a
 * seção, e o listener nem é assinado para ele no hook.
 */
export function adminFailedPhotosFromDocs(
  isAdmin: boolean,
  docs: readonly PhotoDocLike[],
): AdminFailedPhoto[] {
  if (!isAdmin) {
    return [];
  }
  const photos: AdminFailedPhoto[] = [];
  for (const doc of docs) {
    if (doc.data.status !== "failed") {
      continue;
    }
    const authorName =
      typeof doc.data.authorName === "string" && doc.data.authorName.trim().length > 0
        ? doc.data.authorName
        : "Fotógrafo desconhecido";
    photos.push({
      photoId: doc.id,
      uid: typeof doc.data.uid === "string" ? doc.data.uid : "",
      authorName,
      error:
        typeof doc.data.error === "string" && doc.data.error.length > 0 ? doc.data.error : null,
      createdAt: toMillis(doc.data.createdAt),
    });
  }
  return photos.sort((a, b) => {
    if (a.createdAt === null || b.createdAt === null) {
      if (a.createdAt !== null) return -1;
      if (b.createdAt !== null) return 1;
      return a.photoId.localeCompare(b.photoId);
    }
    return b.createdAt - a.createdAt || a.photoId.localeCompare(b.photoId);
  });
}

/**
 * A seção admin só existe quando há algo acionável: uma falha para
 * reprocessar ou um erro ao carregar a lista. Admin sem falhas — e o
 * carregamento inicial — não renderiza nada no álbum.
 */
export function shouldShowAdminFailures(
  isAdmin: boolean,
  photos: readonly AdminFailedPhoto[] | null,
  error: string | null,
): boolean {
  return isAdmin && (error !== null || (photos !== null && photos.length > 0));
}

/** Minhas falhas (widget do autor): só fotos `failed` do próprio uid. */
export function failedPhotosForAuthor<T extends { photoId: string; uid: string; status: string }>(
  photos: readonly T[],
  myUid: string | null,
): T[] {
  if (myUid === null) {
    return [];
  }
  return photos.filter((photo) => photo.uid === myUid && photo.status === "failed");
}

/** Resultado tipado da callable (E7a) — o listener é quem atualiza a UI. */
export interface ReprocessCallableResult {
  ok: true;
  photoId: string;
  status: "ready";
  presetId: PresetId;
}
