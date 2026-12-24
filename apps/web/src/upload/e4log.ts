/**
 * Instrumentação leve do ciclo do upload (E4): timeline por foto no console
 * (`[e4] …`) e em `window.__e4Events`. Usada na verificação E2E (latências
 * reais de upload e do onSnapshot, medidas no cliente — sem mock de
 * Firestore) e útil nos betas ("onde está a minha foto?"). Barata e sempre
 * ligada: poucas linhas por foto.
 */

export interface E4LogEntry {
  t: number;
  type: string;
  photoId?: string;
  detail?: string;
}

declare global {
  interface Window {
    __e4Events?: E4LogEntry[];
  }
}

export function e4log(type: string, photoId?: string, detail?: string): void {
  const entry: E4LogEntry = { t: Date.now(), type };
  if (photoId !== undefined) {
    entry.photoId = photoId;
  }
  if (detail !== undefined) {
    entry.detail = detail;
  }
  if (typeof window !== "undefined") {
    if (window.__e4Events === undefined) {
      window.__e4Events = [];
    }
    window.__e4Events.push(entry);
  }
  const suffix = `${photoId ? ` ${photoId}` : ""}${detail ? ` — ${detail}` : ""}`;
  console.info(`[e4] ${type}${suffix}`);
}
