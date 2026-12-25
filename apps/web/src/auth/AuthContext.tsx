import {
  signOut as firebaseSignOut,
  GoogleAuthProvider,
  getRedirectResult,
  onAuthStateChanged,
  signInAnonymously,
  signInWithRedirect,
  type User,
  updateProfile,
} from "firebase/auth";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from "react";
import { auth } from "../lib/firebase";
import { authErrorMessage } from "./errors";
import { validateDisplayName } from "./name";
import {
  clearPendingGoogleRedirect,
  type FlagStorage,
  GOOGLE_REDIRECT_FLAG,
  markPendingGoogleRedirect,
  redirectNoticeMessage,
} from "./redirectNotice";

/** sessionStorage pode lançar só de ser ACESSADO (modo bloqueado) — wrapper. */
function safeSessionStorage(): FlagStorage | null {
  try {
    return sessionStorage;
  } catch {
    return null;
  }
}

export type AuthState =
  { status: "loading" } | { status: "authenticated"; user: User } | { status: "unauthenticated" };

export interface AuthContextValue {
  state: AuthState;
  /** Erro da última tentativa de login (null quando não há). */
  error: string | null;
  signInWithGoogle: () => Promise<void>;
  signInAnonymouslyWithName: (name: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: "loading" });
  const [error, setError] = useState<string | null>(null);

  // Google volta por redirect: o estado logado chega via onAuthStateChanged,
  // mas os erros do fluxo (ex.: domínio não autorizado) só aparecem aqui.
  // Caso conhecido (AGENTS.md §4 / docs/infra.md): com authDomain em
  // firebaseapp.com e app em .web.app, Safari/iPhone completa o Google mas
  // NÃO persiste a sessão — o resultado volta vazio e a tela de convite
  // re-renderiza sem dizer nada (parece loop). A marca da tentativa
  // transforma isso num aviso claro ("entre só com seu nome").
  useEffect(() => {
    const storage = safeSessionStorage();
    const pendingFlag = storage ? storage.getItem(GOOGLE_REDIRECT_FLAG) : null;
    getRedirectResult(auth)
      .then((credential) => {
        const notice = redirectNoticeMessage(credential !== null, pendingFlag);
        if (notice) {
          setError(notice);
        }
      })
      .catch((err) => setError(authErrorMessage(err)))
      .finally(() => {
        if (storage) {
          storage.removeItem(GOOGLE_REDIRECT_FLAG);
        }
      });
  }, []);

  useEffect(
    () =>
      onAuthStateChanged(auth, (user) => {
        if (user) {
          // Chegou sessão (novo login ou persistida) — a marca do Google,
          // se existir, não é mais necessária.
          const storage = safeSessionStorage();
          if (storage) {
            clearPendingGoogleRedirect(storage);
          }
        }
        setState(user ? { status: "authenticated", user } : { status: "unauthenticated" });
      }),
    [],
  );

  // Pede storage persistente ao logar: protege a fila de uploads no
  // IndexedDB contra evicção do Safari/ITP (AGENTS.md §4).
  useEffect(() => {
    if (state.status !== "authenticated") {
      return;
    }
    try {
      navigator.storage.persist().catch(() => {
        // navegador pode negar — não é bloqueio para o app
      });
    } catch {
      // StorageManager indisponível — segue sem storage persistente
    }
  }, [state.status]);

  const value = useMemo<AuthContextValue>(
    () => ({
      state,
      error,
      signInWithGoogle: async () => {
        setError(null);
        // Marca a tentativa ANTES de sair da página: se o redirect voltar
        // sem sessão (Safari/3P storage bloqueado), o aviso pós-redirect
        // dispara em vez da tela de convite voltar calada (loop fantasma).
        const storage = safeSessionStorage();
        if (storage) {
          markPendingGoogleRedirect(storage);
        }
        try {
          await signInWithRedirect(auth, new GoogleAuthProvider());
        } catch (err) {
          if (storage) {
            clearPendingGoogleRedirect(storage);
          }
          setError(authErrorMessage(err));
        }
      },
      signInAnonymouslyWithName: async (name: string) => {
        setError(null);
        const validation = validateDisplayName(name);
        if (!validation.ok) {
          setError(validation.error);
          return;
        }
        try {
          const { user } = await signInAnonymously(auth);
          // O nome mora no profile do usuário anônimo (displayName) e é
          // gravado como authorName no doc da foto no upload (E4) — nunca
          // por lookup (AGENTS.md §4).
          await updateProfile(user, { displayName: validation.value });
          // updateProfile não dispara onAuthStateChanged (muta a mesma
          // instância de User) — wrapper novo para re-renderizar com o nome.
          setState({ status: "authenticated", user });
        } catch (err) {
          setError(authErrorMessage(err));
        }
      },
      signOut: async () => {
        try {
          await firebaseSignOut(auth);
        } catch (err) {
          setError(authErrorMessage(err));
        }
      },
    }),
    [state, error],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth deve ser usado dentro de <AuthProvider>.");
  }
  return ctx;
}
