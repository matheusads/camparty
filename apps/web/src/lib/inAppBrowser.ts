/**
 * Detecção de in-app browsers (Instagram, Facebook, TikTok etc.).
 *
 * O `signInWithRedirect` do Firebase quebra dentro de browsers de app
 * (storage de terceiros bloqueado — AGENTS.md §4). Nesses casos mostramos
 * a tela "Abra no navegador" com o link para copiar.
 *
 * Função pura (recebe o UA) para ser testável; `navigator.userAgent` é
 * lido apenas na borda (componente).
 */

const IN_APP_BROWSER_MARKERS = [
  // Instagram (iOS/Android)
  "instagram",
  // Facebook / Facebook Lite / Messenger — família FBAN/FBAV/...
  "fb_iab",
  "fb4a",
  "fban",
  "fbav",
  "fbdv",
  "fbmd",
  "fbsv",
  "fbbv",
  "messenger",
  // TikTok / Musical.ly (tt_webview aparece em várias versões)
  "tiktok",
  "tt_webview",
  "musical_ly",
  "bytelocale",
  "bytedance",
  // Outros apps comuns
  "snapchat",
  "twitter",
  "pinterest",
  "linkedin",
  "whatsapp",
  "wechat",
] as const;

// Android WebView genérico: `; wv)` no token de plataforma
// (ex.: "(Linux; Android 13; Pixel 7 Build/...; wv)").
const ANDROID_WEBVIEW_RE = /\([^)]*\bwv\b[^)]*\)/i;

/**
 * Retorna true se o user agent parece ser de um navegador embutido em app.
 * Marcadores minúsculos; comparado em lowercase — case-insensitive.
 */
export function isInAppBrowser(userAgent: string): boolean {
  const ua = userAgent.toLowerCase();
  if (ANDROID_WEBVIEW_RE.test(ua)) {
    return true;
  }
  return IN_APP_BROWSER_MARKERS.some((marker) => ua.includes(marker));
}
