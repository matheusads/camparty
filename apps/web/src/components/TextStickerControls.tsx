import {
  MAX_STICKER_TEXT_LENGTH,
  STICKER_SIZE_MAX_PERCENT,
  STICKER_SIZE_MIN_PERCENT,
  TEXT_STICKER_COLORS,
} from "../camera/textSticker";

/**
 * Painel do texto livre (efeito sticker) — compartilhado entre a câmera ao
 * vivo e o editor da galeria: campo de texto, slider de tamanho, paleta de
 * cores e o botão de recentralizar quando o texto foi arrastado.
 */
export function TextStickerControls({
  text,
  onTextChange,
  color,
  onColorChange,
  size,
  onSizeChange,
  showResetPosition,
  onResetPosition,
}: {
  text: string;
  onTextChange: (value: string) => void;
  color: string;
  onColorChange: (value: string) => void;
  size: number;
  onSizeChange: (value: number) => void;
  showResetPosition: boolean;
  onResetPosition: () => void;
}) {
  return (
    <div className="camera-text-panel">
      <label htmlFor="sticker-text-input">
        Texto na foto
        <input
          id="sticker-text-input"
          type="text"
          value={text}
          maxLength={MAX_STICKER_TEXT_LENGTH}
          placeholder="Ex.: Florianópolis, 08/01/2027"
          autoComplete="off"
          onChange={(event) => onTextChange(event.target.value)}
        />
      </label>
      <label htmlFor="sticker-size-input">
        Tamanho
        <input
          id="sticker-size-input"
          type="range"
          min={STICKER_SIZE_MIN_PERCENT}
          max={STICKER_SIZE_MAX_PERCENT}
          step={0.5}
          value={size}
          onChange={(event) => onSizeChange(Number(event.target.value))}
        />
      </label>
      <div className="camera-text-colors">
        {TEXT_STICKER_COLORS.map((swatch) => (
          <button
            key={swatch.id}
            type="button"
            aria-pressed={color === swatch.value}
            aria-label={swatch.label}
            className={`camera-text-swatch${color === swatch.value ? " is-selected" : ""}`}
            style={{ background: swatch.value }}
            onClick={() => onColorChange(swatch.value)}
          />
        ))}
      </div>
      {showResetPosition && (
        <button type="button" className="camera-text-reset" onClick={onResetPosition}>
          Recentralizar texto
        </button>
      )}
    </div>
  );
}
