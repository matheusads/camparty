import { describe, expect, it } from "vitest";
import {
  clearPendingGoogleRedirect,
  type FlagStorage,
  GOOGLE_REDIRECT_FLAG,
  markPendingGoogleRedirect,
  redirectNoticeMessage,
} from "./redirectNotice";

/** Storage fake em memória (mesma interface do sessionStorage). */
function fakeStorage(initial: Record<string, string> = {}): FlagStorage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => data.get(key) ?? null,
    removeItem: (key) => data.delete(key),
    setItem: (key, value) => data.set(key, value),
  };
}

describe("redirectNotice (aviso pós-redirect do Google)", () => {
  it("marca e limpa a tentativa na storage", () => {
    const storage = fakeStorage();
    expect(storage.getItem(GOOGLE_REDIRECT_FLAG)).toBeNull();
    markPendingGoogleRedirect(storage);
    expect(storage.getItem(GOOGLE_REDIRECT_FLAG)).toBe("1");
    clearPendingGoogleRedirect(storage);
    expect(storage.getItem(GOOGLE_REDIRECT_FLAG)).toBeNull();
  });

  it("retorna sem marca: carga normal da página não avisa nada", () => {
    expect(redirectNoticeMessage(false, null)).toBeNull();
    expect(redirectNoticeMessage(false, "0")).toBeNull();
  });

  it("marca presente + resultado vazio → mensagem amigável sugerindo o nome", () => {
    const message = redirectNoticeMessage(false, "1");
    expect(message).not.toBeNull();
    expect(message).toContain("login com Google");
    expect(message).toContain("nome");
  });

  it("login concluído (com credencial) nunca avisa, mesmo com marca", () => {
    expect(redirectNoticeMessage(true, "1")).toBeNull();
  });
});
