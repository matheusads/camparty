import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { defineString } from "firebase-functions/params";
import { region } from "firebase-functions/v1";
import { onCall } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2/options";
import { isAdminEmail, parseAdminEmails } from "./admin-claims";

// Tudo em us-central1, explícito — ver AGENTS.md §5.
setGlobalOptions({ region: "us-central1", maxInstances: 10 });

// Admin SDK: inicializa uma vez por instância (module load).
if (getApps().length === 0) {
  initializeApp();
}

// E-mails admin via env, nunca no repo (AGENTS.md §4). O CI escreve o
// `.env.<projectId>` a partir do secret `ADMIN_EMAILS`; o default vazio
// deixa local/emulator sem admins quando não há .env.local.
const ADMIN_EMAILS = defineString("ADMIN_EMAILS", { default: "" });

/** Checagem de wiring dos deploys; será substituído à medida que as callables reais chegarem. */
export const ping = onCall(() => ({ ok: true, at: new Date().toISOString() }));

/**
 * Marca `admin: true` (custom claim) quando o e-mail do novo usuário está em
 * ADMIN_EMAILS. Escolha de API: trigger **v1** de auth (`user().onCreate`) em
 * vez de blocking function v2 (`beforeCreate`, que o Identity Platform já
 * habilitado permitiria): num blocking, erro/timeout reprova o próprio
 * cadastro — inaceitável para convidados anônimos no pico do evento — e todo
 * sign-up pagaria o cold start no caminho crítico. Custo do v1: o claim só
 * vale no próximo ID token (refresh ou novo login) — o admin re-loga uma
 * vez. Idempotente: retries de background trigger reexecutam sem dano.
 */
export const onUserCreate = region("us-central1")
  .runWith({ maxInstances: 10 })
  .auth.user()
  .onCreate(async (user) => {
    const adminEmails = parseAdminEmails(ADMIN_EMAILS.value());
    if (!isAdminEmail(user.email, adminEmails)) {
      return;
    }
    await getAuth().setCustomUserClaims(user.uid, { admin: true });
  });
