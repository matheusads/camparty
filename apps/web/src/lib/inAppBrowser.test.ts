import { describe, expect, it } from "vitest";
import { isInAppBrowser } from "./inAppBrowser";

// User agents reais (abreviados) de cada navegador.
const IN_APP_UAS = {
  instagramIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 341.1.0.28.94 (iPhone14,2; iOS 17_5; pt_BR; pt-BR; scale=3.00)",
  facebookAndroid:
    "Mozilla/5.0 (Linux; Android 14; SM-A536B) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.69 Mobile Safari/537.36 [FB_IAB/FB4A;FBAV/489.0.0.64.109;]",
  messengerIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/MessengerForiOS;FBAV/452.0.0.29.98;FBDV/iPhone14,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5]",
  tiktokAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A.240205.002) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.122 Mobile Safari/537.36 TikTok 33.2.3 rv:332303 (tt_webview_v2)",
  snapchatIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/602.1.50 (KHTML, like Gecko) Snapchat/13.5.0.44 (iPhone14,2; iOS 17_5; pt-BR)",
  androidWebview:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8 Build/UQ1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.69 Mobile Safari/537.36",
} as const;

const NORMAL_UAS = {
  chromeDesktop:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  safariIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1",
  chromeIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsungInternet:
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.6261.119 Mobile Safari/537.36",
  firefoxAndroid: "Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0",
} as const;

describe("isInAppBrowser", () => {
  it.each(Object.entries(IN_APP_UAS))("detecta %s", (_label, ua) => {
    expect(isInAppBrowser(ua)).toBe(true);
  });

  it.each(Object.entries(NORMAL_UAS))("não marca %s como in-app", (_label, ua) => {
    expect(isInAppBrowser(ua)).toBe(false);
  });

  it("é case-insensitive nos marcadores", () => {
    expect(isInAppBrowser("Mozilla/5.0 INSTAGRAM 123")).toBe(true);
    expect(isInAppBrowser("Mozilla/5.0 instagram 123")).toBe(true);
  });

  it("retorna false para UA vazio", () => {
    expect(isInAppBrowser("")).toBe(false);
  });
});
