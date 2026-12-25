import { describe, expect, it } from "vitest";
import {
  type HoldZoomEvent,
  holdZoomReducer,
  initialHoldZoomState,
  movedBeyondTolerance,
} from "./holdZoom";

const run = (events: HoldZoomEvent[]) => events.reduce(holdZoomReducer, initialHoldZoomState);
const down = (pointerId = 1, x = 100, y = 100): HoldZoomEvent => ({
  type: "down",
  photoId: "foto-1",
  pointerId,
  x,
  y,
});

describe("holdZoomReducer — segurar para ampliar, soltar para fechar", () => {
  it("segurar até o atraso abre o preview da foto pressionada", () => {
    expect(run([down(), { type: "hold-elapsed" }])).toEqual({
      phase: "preview",
      photoId: "foto-1",
      pointerId: 1,
      closing: false,
    });
  });

  it("soltar durante o pending cancela sem abrir (toque rápido)", () => {
    expect(run([down(), { type: "release", pointerId: 1 }])).toEqual({ phase: "idle" });
  });

  it("soltar com o preview aberto entra em fechamento; 'closed' volta ao idle", () => {
    const preview = run([down(), { type: "hold-elapsed" }]);
    const closing = holdZoomReducer(preview, { type: "release", pointerId: 1 });
    expect(closing).toEqual({ phase: "preview", photoId: "foto-1", pointerId: 1, closing: true });
    expect(holdZoomReducer(closing, { type: "closed" })).toEqual({ phase: "idle" });
  });

  it("arrastar além da tolerância cancela (intenção de scroll)", () => {
    expect(run([down(), { type: "move", x: 105, y: 103 }]).phase).toBe("pending");
    expect(run([down(), { type: "move", x: 130, y: 100 }])).toEqual({ phase: "idle" });
  });

  it("segundo toque durante o preview é ignorado; soltar outro dedo não fecha", () => {
    const preview = run([down(1), { type: "hold-elapsed" }]);
    expect(holdZoomReducer(preview, down(2, 0, 0))).toBe(preview);
    expect(holdZoomReducer(preview, { type: "release", pointerId: 2 })).toBe(preview);
  });

  it("eventos fora de ordem não quebram o estado", () => {
    expect(run([{ type: "hold-elapsed" }])).toEqual({ phase: "idle" });
    expect(run([{ type: "release", pointerId: 9 }])).toEqual({ phase: "idle" });
    expect(run([{ type: "closed" }])).toEqual({ phase: "idle" });
    // 'closed' sem estar fechando não derruba um preview aberto
    const preview = run([down(), { type: "hold-elapsed" }]);
    expect(holdZoomReducer(preview, { type: "closed" })).toBe(preview);
  });
});

describe("movedBeyondTolerance", () => {
  it("dentro/fora da tolerância padrão (12px)", () => {
    expect(movedBeyondTolerance(100, 100, 100, 112)).toBe(false);
    expect(movedBeyondTolerance(100, 100, 100, 113)).toBe(true);
    expect(movedBeyondTolerance(0, 0, 9, 12)).toBe(true); // hipotenusa 15
  });
});
