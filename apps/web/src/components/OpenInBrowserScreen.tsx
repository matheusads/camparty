import { useState } from "react";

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
    <main className="container">
      <h1>Abra no navegador</h1>
      <p>O navegador dentro do app (Instagram, Facebook, TikTok…) bloqueia o login do CamParty.</p>
      <p>Copie o link abaixo e cole no Safari ou Chrome:</p>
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
    </main>
  );
}
