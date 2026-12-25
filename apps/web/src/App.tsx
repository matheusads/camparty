import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { BrandMark } from "./components/BrandMark";
import { ArrowLeftIcon } from "./components/Icons";
import { OpenInBrowserScreen } from "./components/OpenInBrowserScreen";
import { isInAppBrowser } from "./lib/inAppBrowser";
import { AdminPage } from "./pages/AdminPage";
import { EventPage } from "./pages/EventPage";
import { HomePage } from "./pages/HomePage";
import { ProfilePage } from "./pages/ProfilePage";
import "./index.css";

// Detectado uma vez na carga: browsers de app (Instagram etc.) bloqueiam o
// login via redirect — antes de qualquer coisa, pedimos para abrir fora.
const inApp = isInAppBrowser(navigator.userAgent);

function NotFoundPage() {
  return (
    <main className="stage-night">
      <div className="stage-inner">
        <div className="stage-center">
          <div className="stage-hero-mark">
            <BrandMark size={52} />
          </div>
          <p className="stage-kicker">CamParty</p>
          <h1 className="stage-title stage-title-center">Página não encontrada</h1>
          <p className="stage-subtitle stage-subtitle-center">
            Esse endereço não existe — volte para o início e cole o link da festa.
          </p>
          <div className="stage-panel">
            <Link to="/" className="button button-primary">
              <ArrowLeftIcon size={18} />
              Voltar para a home
            </Link>
          </div>
        </div>
      </div>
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
          <Route path="/perfil" element={<ProfilePage />} />
          <Route path="/admin" element={<AdminPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  );
}
