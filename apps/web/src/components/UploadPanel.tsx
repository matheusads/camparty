import { type ChangeEvent, useState } from "react";
import type { PresetId } from "../presets";
import { ACCEPT_ATTR } from "../upload/paths";
import type { EnqueueMeta, EnqueueResult } from "../upload/uploadQueue";
import { GalleryIcon } from "./Icons";
import { PresetPicker } from "./PresetPicker";

/**
 * Botão de entrada da galeria (E4/E6) — input multiple com HEIC nativo no
 * accept (o iPhone entrega o original sem transcode, AGENTS.md §4).
 */
export function GalleryUploadButton({
  meta,
  presetId,
  enqueue,
  onRejected,
}: {
  meta: EnqueueMeta;
  presetId: PresetId;
  enqueue: (files: readonly File[], meta: EnqueueMeta) => Promise<EnqueueResult>;
  onRejected: (rejected: EnqueueResult["rejected"]) => void;
}) {
  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // permite re-escolher o mesmo arquivo
    if (files.length === 0) {
      return;
    }
    void enqueue(files, { ...meta, presetId, source: "gallery" }).then((result) =>
      onRejected(result.rejected),
    );
  };

  return (
    <div className="upload-inline-form">
      <label className="upload-label button button-subtle">
        <GalleryIcon size={18} />
        <span>Galeria</span>
        <input
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          className="file-input-hidden"
          onChange={onChange}
        />
      </label>
    </div>
  );
}

/**
 * Seletor compacto de filtro para próximas fotos (câmera e galeria) +
 * lista de rejeições da última escolha de arquivos.
 */
export function UploadPanel({
  presetId,
  onPresetChange,
  rejections,
}: {
  presetId: PresetId;
  onPresetChange: (preset: PresetId) => void;
  rejections: EnqueueResult["rejected"];
}) {
  const [dismissed] = useState(false);

  return (
    <div className="upload-meta-row">
      <div className="upload-preset-inline">
        <span className="upload-preset-label">Filme</span>
        <PresetPicker value={presetId} onChange={onPresetChange} variant="light" />
      </div>
      {!dismissed && rejections.length > 0 && (
        <ul className="upload-rejections" role="alert">
          {rejections.map((rejection) => (
            <li key={rejection.fileName} className="error">
              {rejection.fileName}: {rejection.reason}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
