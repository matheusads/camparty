import { type ReactNode, type PointerEvent as ReactPointerEvent, useRef } from "react";
import { type PolaroidPan, polaroidPanFromDrag, polaroidVisibleFraction } from "../camera/polaroid";

/**
 * Moldura polaroid fixa com a foto arrastável dentro dela — compartilhada
 * entre a câmera ao vivo (filho = `<video>`) e o editor da galeria (filho =
 * `<img>`). A moldura não se move; arrastar a janela ajusta o pan da foto
 * (mesma geometria do recorte na captura, `camera/polaroid`).
 */
export function PolaroidFrame({
  pan,
  onPanChange,
  mediaWidth,
  mediaHeight,
  captionText,
  captionColor,
  captionSizePercent,
  children,
}: {
  pan: PolaroidPan;
  onPanChange: (pan: PolaroidPan) => void;
  mediaWidth: number;
  mediaHeight: number;
  captionText: string;
  captionColor: string;
  captionSizePercent: number;
  children: ReactNode;
}) {
  const windowRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPan: PolaroidPan;
  } | null>(null);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // captura indisponível — move/up no próprio elemento ainda chegam
    }
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startPan: pan,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    const windowElement = windowRef.current;
    if (!drag || drag.pointerId !== event.pointerId || windowElement === null) {
      return;
    }
    const rect = windowElement.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) {
      return;
    }
    const visible = polaroidVisibleFraction(mediaWidth, mediaHeight);
    onPanChange(
      polaroidPanFromDrag({
        startPan: drag.startPan,
        deltaXPx: event.clientX - drag.startX,
        deltaYPx: event.clientY - drag.startY,
        frameWidthPx: rect.width,
        frameHeightPx: rect.height,
        visibleFractionW: visible.w,
        visibleFractionH: visible.h,
      }),
    );
  };

  const onPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      dragRef.current = null;
    }
  };

  return (
    <div
      className="camera-polaroid"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
    >
      <div className="camera-polaroid-window" ref={windowRef}>
        {children}
      </div>
      <div
        className="camera-polaroid-caption"
        style={{ color: captionColor, fontSize: `${captionSizePercent}cqw` }}
      >
        {captionText}
      </div>
    </div>
  );
}
