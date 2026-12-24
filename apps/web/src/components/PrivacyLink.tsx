/**
 * Link para a política de privacidade — página estática servida em
 * `/privacidade` (rewrite no firebase.json; espelhado no dev server pelo
 * plugin em vite.config.ts). Abre em nova aba para não interromper o
 * fluxo de login/convite.
 */
export function PrivacyLink() {
  return (
    <footer className="site-footer">
      <a href="/privacidade" target="_blank" rel="noopener noreferrer">
        Privacidade
      </a>
    </footer>
  );
}
