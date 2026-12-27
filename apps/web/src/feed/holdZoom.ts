/**
 * Press-and-hold para ampliar foto no grid (estilo Instagram) — máquina de
 * estados PURA (testável, sem DOM).
 *
 * Fluxo: segurar o dedo/toque sobre o tile por `HOLD_ZOOM_DELAY_MS` abre o
 * preview em tela quase cheia; soltar fecha com animação de saída.
 * Arrastar além de `HOLD_ZOOM_MOVE_TOLERANCE_PX` cancela (intenção de
 * scroll) — o scroll da página continua funcionando normalmente.
 */

export const HOLD_ZOOM_DELAY_MS = 300;
export const HOLD_ZOOM_MOVE_TOLERANCE_PX = 12;
/** Duração da animação de saída (zoom-out) ao soltar — sincronizada no CSS. */
export const HOLD_ZOOM_CLOSE_MS = 160;

export type HoldZoomState =
  | { phase: "idle" }
  | { phase: "pending"; photoId: string; pointerId: number; startX: number; startY: number }
  | { phase: "preview"; photoId: string; pointerId: number; closing: boolean };

export type HoldZoomEvent =
  | { type: "down"; photoId: string; pointerId: number; x: number; y: number }
  | { type: "move"; x: number; y: number }
  | { type: "hold-elapsed" }
  | { type: "release"; pointerId: number }
  /** Soltura/cancelamento capturado em QUALQUER lugar do documento. */
  | { type: "release-any" }
  /** Pedido explícito de fechar (toque no overlay, botão, aba em segundo plano). */
  | { type: "dismiss" }
  | { type: "closed" };

export const initialHoldZoomState: HoldZoomState = { phase: "idle" };

/** O gesto saiu da tolerância (rolagem intencional) → cancela o pending. */
export function movedBeyondTolerance(
  startX: number,
  startY: number,
  x: number,
  y: number,
  tolerancePx: number = HOLD_ZOOM_MOVE_TOLERANCE_PX,
): boolean {
  return Math.hypot(x - startX, y - startY) > tolerancePx;
}

export function holdZoomReducer(state: HoldZoomState, event: HoldZoomEvent): HoldZoomState {
  switch (event.type) {
    case "down":
      // Só um gesto por vez: toque secundário durante preview é ignorado.
      return state.phase === "idle"
        ? {
            phase: "pending",
            photoId: event.photoId,
            pointerId: event.pointerId,
            startX: event.x,
            startY: event.y,
          }
        : state;
    case "move":
      if (state.phase !== "pending") {
        return state;
      }
      return movedBeyondTolerance(state.startX, state.startY, event.x, event.y)
        ? { phase: "idle" }
        : state;
    case "hold-elapsed":
      return state.phase === "pending"
        ? { phase: "preview", photoId: state.photoId, pointerId: state.pointerId, closing: false }
        : state;
    case "release":
      if (state.phase === "pending" && state.pointerId === event.pointerId) {
        return { phase: "idle" };
      }
      if (state.phase === "preview" && state.pointerId === event.pointerId) {
        return { ...state, closing: true };
      }
      return state;
    case "release-any":
      // Soltura capturada fora do tile (captura de ponteiro perdida, evento
      // redirecionado, toque final reportado por touch/click): encerra o
      // gesto em qualquer fase — o preview nunca fica preso.
      if (state.phase === "pending") {
        return { phase: "idle" };
      }
      if (state.phase === "preview" && !state.closing) {
        return { ...state, closing: true };
      }
      return state;
    case "dismiss":
      // Pedido explícito de fechar (toque no overlay, botão, Escape, app em
      // segundo plano): cancela o gesto pendente e fecha o preview aberto.
      if (state.phase === "pending") {
        return { phase: "idle" };
      }
      if (state.phase === "preview" && !state.closing) {
        return { ...state, closing: true };
      }
      return state;
    case "closed":
      return state.phase === "preview" && state.closing ? { phase: "idle" } : state;
  }
}
