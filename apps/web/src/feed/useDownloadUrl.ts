import { getDownloadURL, ref } from "firebase/storage";
import { useEffect, useState } from "react";
import { storage } from "../lib/firebase";

/** Cache por path (sessão): getDownloadURL é uma chamada de rede por foto. */
const urlCache = new Map<string, Promise<string>>();

export interface DownloadUrlState {
  url: string | null;
  failed: boolean;
}

/**
 * Download URL tokenizada do derivado (decisão Q6: cache HTTP bom, token
 * longo/imprevisível — o trade-off aceito). Falha tira do cache para um
 * remount tentar de novo (ex.: derivado ainda subindo quando o doc virou
 * ready numa corrida).
 */
export function useDownloadUrl(path: string | null): DownloadUrlState {
  const [state, setState] = useState<DownloadUrlState>({ url: null, failed: false });

  useEffect(() => {
    if (path === null) {
      setState({ url: null, failed: false });
      return;
    }
    let cancelled = false;
    let promise = urlCache.get(path);
    if (!promise) {
      promise = getDownloadURL(ref(storage, path));
      urlCache.set(path, promise);
    }
    promise
      .then((url) => {
        if (!cancelled) {
          setState({ url, failed: false });
        }
      })
      .catch(() => {
        urlCache.delete(path);
        if (!cancelled) {
          setState({ url: null, failed: true });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [path]);

  return state;
}
