import { getDownloadURL, ref } from "firebase/storage";
import { useEffect, useState } from "react";
import { storage } from "../lib/firebase";

/** Cache por path (sessão): getDownloadURL é uma chamada de rede por foto. */
const urlCache = new Map<string, Promise<string>>();

export interface DownloadUrlState {
  url: string | null;
  failed: boolean;
  /** Renova a URL (descarta o cache e resolve de novo — p/ token que mudou). */
  refresh: () => void;
}

/**
 * Download URL tokenizada do derivado (decisão Q6: cache HTTP bom, token
 * longo/imprevisível — o trade-off aceito). Falha tira do cache para um
 * remount tentar de novo (ex.: derivado ainda subindo quando o doc virou
 * ready numa corrida). `refresh` força renovar a URL: se o arquivo foi
 * regravado (reprocesso), a URL tokenizada antiga passa a dar 403.
 */
export function useDownloadUrl(path: string | null): DownloadUrlState {
  const [state, setState] = useState<DownloadUrlState>({
    url: null,
    failed: false,
    refresh: () => {},
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (path === null) {
      setState({ url: null, failed: false, refresh: () => {} });
      return;
    }
    let cancelled = false;
    let promise = attempt === 0 ? urlCache.get(path) : undefined;
    if (!promise) {
      promise = getDownloadURL(ref(storage, path));
      urlCache.set(path, promise);
    }
    promise
      .then((url) => {
        if (!cancelled) {
          setState({ url, failed: false, refresh: () => setAttempt((n) => n + 1) });
        }
      })
      .catch(() => {
        urlCache.delete(path);
        if (!cancelled) {
          setState({ url: null, failed: true, refresh: () => setAttempt((n) => n + 1) });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path, attempt]);

  return state;
}
