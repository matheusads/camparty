import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// Espelha no dev server o rewrite do firebase.json: /privacidade → o HTML
// estático em public/privacidade.html (o Hosting resolve o mesmo caminho).
function privacyRewrite(): Plugin {
  return {
    name: "camparty-privacy-rewrite",
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        const [path, query] = (req.url ?? "").split("?");
        if (path === "/privacidade") {
          req.url = `/privacidade.html${query ? `?${query}` : ""}`;
        }
        next();
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), privacyRewrite()],
});
