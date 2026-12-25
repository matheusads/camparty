import { useState } from "react";
import { BrandMark } from "./BrandMark";

/**
 * Tela exibida em in-app browsers (Instagram, Facebook, TikTok…): o login
 * via redirect do Firebase quebra nesses navegadores (AGENTS.md §4).
 * Oferece copiar o link para abrir no Safari/Chrome.
 */
export function OpenInBrowserScreen() {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const url = window.location.href;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <main className="stage-night">
      <div className="stage-inner">
        <div className="stage-center">
          <div className="stage-hero-mark">
            <BrandMark size={56} />
          </div>
          <p className="stage-kicker">CamParty</p>
          <h1 className="stage-title stage-title-center">Abra no navegador</h1>
          <p className="stage-subtitle stage-subtitle-center">
            O navegador dentro do app (Instagram, Facebook, TikTok…) bloqueia o login. Copie o link
            abaixo e cole no Safari ou Chrome.
          </p>
          <div className="stage-panel">
            <p className="copy-link">{url}</p>
            <button type="button" className="button button-primary" onClick={() => void copyLink()}>
              {copyState === "copied" ? "Link copiado ✓" : "Copiar link"}
            </button>
            {copyState === "copied" && (
              <p className="hint">Abra o navegador e cole na barra de endereço.</p>
            )}
            {copyState === "failed" && (
              <p className="hint">
                Não deu para copiar automaticamente — toque e segure o link acima para copiar.
              </p>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
