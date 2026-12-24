import { type ChangeEvent, useState } from "react";
import type { PresetId } from "../presets";
import { ACCEPT_ATTR } from "../upload/paths";
import type { EnqueueMeta, EnqueueResult } from "../upload/uploadQueue";
import { PresetPicker } from "./PresetPicker";

/**
 * Entrada de fotos da galeria (E4/E6) — input multiple com HEIC nativo no
 * accept (o iPhone entrega o original sem transcode, AGENTS.md §4). O
 * preset escolhido vale para as próximas fotos (mesma escolha da câmera);
 * tudo entra na mesma fila.
 */
export function UploadPanel({
  meta,
  presetId,
  onPresetChange,
  enqueue,
}: {
  meta: EnqueueMeta;
  presetId: PresetId;
  onPresetChange: (preset: PresetId) => void;
  enqueue: (files: readonly File[], meta: EnqueueMeta) => Promise<EnqueueResult>;
}) {
  const [rejections, setRejections] = useState<EnqueueResult["rejected"]>([]);

  const onChange = (event: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = ""; // permite re-escolher o mesmo arquivo
    if (files.length === 0) {
      return;
    }
    void enqueue(files, { ...meta, presetId, source: "gallery" }).then((result) =>
      setRejections(result.rejected),
    );
  };

  return (
    <section className="upload-panel">
      <label className="upload-label button button-primary">
        🖼️ Adicionar fotos da galeria
        <input
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          className="file-input-hidden"
          onChange={onChange}
        />
      </label>
      <div className="upload-preset">
        <p className="upload-preset-title hint">Filtro das próximas fotos</p>
        <PresetPicker value={presetId} onChange={onPresetChange} compact />
      </div>
      {rejections.length > 0 && (
        <ul className="upload-rejections" role="alert">
          {rejections.map((rejection) => (
            <li key={rejection.fileName} className="error">
              {rejection.fileName}: {rejection.reason}
            </li>
          ))}
        </ul>
      )}
      <p className="hint">HEIC do iPhone entra sem conversão · máximo de 25 MB por foto.</p>
    </section>
  );
}
