/**
 * Mensagens de erro do Firebase Auth traduzidas para a UI (pt-BR).
 * Função pura: lê apenas o campo `code` do erro.
 */

const MESSAGES: Record<string, string> = {
  "auth/operation-not-allowed":
    "Este método de login está desativado no projeto — avise o organizador.",
  "auth/unauthorized-domain": "Domínio não autorizado no projeto Firebase — avise o organizador.",
  "auth/network-request-failed": "Sem conexão — verifique a internet e tente de novo.",
  "auth/too-many-requests": "Muitas tentativas — espere um pouco e tente de novo.",
};

export function authErrorMessage(err: unknown): string {
  const code =
    typeof err === "object" && err !== null && "code" in err
      ? String((err as { code: unknown }).code)
      : "";
  return MESSAGES[code] ?? "Não foi possível entrar agora. Tente de novo.";
}
