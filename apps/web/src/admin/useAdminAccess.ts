import { onIdTokenChanged, type User } from "firebase/auth";
import { useCallback, useEffect, useState } from "react";
import { auth } from "../lib/firebase";
import { type AdminClaimStatus, hasAdminClaim } from "./adminPanel";

export interface UseAdminAccessResult {
  claim: AdminClaimStatus;
  /**
   * Força um ID token novo no servidor e relê o claim — para o caso do
   * acesso ter sido liberado depois do login (o trigger onUserCreate só
   * marca o Auth; o claim chega no token no próximo refresh/re-login).
   */
  refresh: () => Promise<void>;
}

/**
 * Gate do /admin (E2b): lê o custom claim `admin` do ID token.
 * `onIdTokenChanged` cobre login, logout e o refresh natural do token
 * (1h); o `refresh()` cobre o claim recém-concedido.
 */
export function useAdminAccess(): UseAdminAccessResult {
  const [claim, setClaim] = useState<AdminClaimStatus>("checking");

  useEffect(() => {
    let cancelled = false;
    const readClaims = async (user: User | null) => {
      if (!user) {
        if (!cancelled) {
          setClaim("checking");
        }
        return;
      }
      try {
        const token = await user.getIdTokenResult();
        if (!cancelled) {
          setClaim(hasAdminClaim(token.claims) ? "admin" : "not-admin");
        }
      } catch {
        // Sem leitura de token não dá para afirmar admin — fecha o gate.
        if (!cancelled) {
          setClaim("not-admin");
        }
      }
    };
    const unsubscribe = onIdTokenChanged(auth, (user) => {
      void readClaims(user);
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  const refresh = useCallback(async () => {
    const user = auth.currentUser;
    if (!user) {
      return;
    }
    setClaim("checking");
    try {
      const token = await user.getIdTokenResult(true);
      setClaim(hasAdminClaim(token.claims) ? "admin" : "not-admin");
    } catch {
      setClaim("not-admin");
    }
  }, []);

  return { claim, refresh };
}
