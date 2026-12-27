/**
 * Retry de carregamento das fotos do álbum — partes PURAS.
 *
 * O ícone de "imagem quebrada" do navegador aparece quando UMA requisição da
 * imagem falha (rede móvel instável, conexão trocada, token antigo) — e o
 * `<img>` nunca tenta de novo sozinho. Atraso de rede não causa esse ícone
 * (a foto só fica em branco enquanto carrega); o ícone significa erro.
 *
 * Estratégia: tentar de novo a mesma URL algumas vezes (falha transitória),
 * depois renovar a URL (token pode ter mudado se o arquivo foi regravado) e
 * só então mostrar um placeholder com "tentar de novo".
 */

export const IMAGE_SAME_URL_RETRY_DELAYS_MS = [600, 1800] as const;

export type ImageRetryStep =
  { kind: "same-url"; delayMs: number } | { kind: "refresh-url" } | { kind: "give-up" };

/** `failedAttempts` = quantas falhas já aconteceu para a URL atual (1 = a primeira). */
export function nextImageRetryStep(failedAttempts: number): ImageRetryStep {
  if (failedAttempts >= 1 && failedAttempts <= IMAGE_SAME_URL_RETRY_DELAYS_MS.length) {
    return { kind: "same-url", delayMs: IMAGE_SAME_URL_RETRY_DELAYS_MS[failedAttempts - 1] };
  }
  if (failedAttempts === IMAGE_SAME_URL_RETRY_DELAYS_MS.length + 1) {
    return { kind: "refresh-url" };
  }
  return { kind: "give-up" };
}

export const IMAGE_UNAVAILABLE_TEXT = "Foto indisponível";
export const IMAGE_RETRY_TEXT = "Toque para tentar de novo";
