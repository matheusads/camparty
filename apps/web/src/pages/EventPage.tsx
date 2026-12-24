import { Link, useParams } from "react-router-dom";
import { isValidSlug } from "../lib/slug";

/**
 * Placeholder da página do evento (`/e/:slug`) — entrada por link é a E3.
 * Já valida o formato do slug para ensaiar o estado "link inválido".
 */
export function EventPage() {
  const { slug } = useParams<{ slug: string }>();

  return (
    <main className="container">
      <h1>Camparty</h1>
      {slug && isValidSlug(slug) ? (
        <p>
          Evento <code>{slug}</code> — o feed do evento chega em breve (E3).
        </p>
      ) : (
        <p role="alert" className="error">
          Link de evento inválido. Confira o link recebido do organizador.
        </p>
      )}
      <p>
        <Link to="/">← Voltar para a home</Link>
      </p>
    </main>
  );
}
