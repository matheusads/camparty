import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { OpenInBrowserScreen } from "./components/OpenInBrowserScreen";
import { isInAppBrowser } from "./lib/inAppBrowser";
import { AdminPage } from "./pages/AdminPage";
import { EventPage } from "./pages/EventPage";
import { HomePage } from "./pages/HomePage";
import "./index.css";

// Detectado uma vez na carga: browsers de app (Instagram etc.) bloqueiam o
// login via redirect — antes de qualquer coisa, pedimos para abrir fora.
const inApp = isInAppBrowser(navigator.userAgent);

function NotFoundPage() {
  return (
    <main className="container">
      <h1>Página não encontrada</h1>
      <p>
        <Link to="/">← Voltar para a home</Link>
      </p>
    </main>
  );
}

export function App() {
  if (inApp) {
    return <OpenInBrowserScreen />;
  }
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/e/:slug" element={<EventPage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
