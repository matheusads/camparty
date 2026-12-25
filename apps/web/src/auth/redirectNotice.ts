/**
 * Aviso pós-redirect do Google (UX para o caso conhecido de authDomain
 * cross-origin — AGENTS.md §4 / docs/infra.md).
 *
 * Problema: com o app em `<pid>.web.app` e `authDomain` em
 * `<pid>.firebaseapp.com`, browsers que bloqueiam storage/cookies de
 * terceiros (Safari/iPhone, Chrome com tracking protection) completam o
 * Google mas não conseguem persistir a sessão: `getRedirectResult`
 * resolve `null` e a tela de convite volta a renderizar **sem mensagem
 * nenhuma** — parece um loop de login.
 *
 * Solução: marcar a tentativa ANTES do redirect (sessionStorage) e, no
 * retorno, se o resultado veio vazio, avisar com clareza que o nome
 * continua funcionando. Partes puras aqui (testáveis); a borda com
 * `sessionStorage` fica no AuthContext.
 */

export const GOOGLE_REDIRECT_FLAG = "camparty:google-redirect-pending";

export interface FlagStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
  setItem(key: string, value: string): void;
}

/** Marca a tentativa de redirect do Google nesta aba (antes de sair da página). */
export function markPendingGoogleRedirect(storage: FlagStorage): void {
  storage.setItem(GOOGLE_REDIRECT_FLAG, "1");
}

/** Limpa a marca (sucesso, cancelamento ou erro imediato). */
export function clearPendingGoogleRedirect(storage: FlagStorage): void {
  storage.removeItem(GOOGLE_REDIRECT_FLAG);
}

/**
 * Decide a mensagem pós-redirect: só existe tentativa (marca presente)
 * quando CLIQUEMOS no Google nesta aba. Resultado vazio + marca → aviso
 * amigável; sem marca é uma carga normal, nada a dizer.
 */
export function redirectNoticeMessage(
  hasCredential: boolean,
  flagValue: string | null,
): string | null {
  if (hasCredential || flagValue !== "1") {
    return null;
  }
  return "O login com Google não foi concluído neste navegador (é um bloqueio de segurança do Safari/iPhone que ainda vamos resolver). Entre só com o seu nome — leva 5 segundos e funciona sempre.";
}
