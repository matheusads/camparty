import { onCall } from "firebase-functions/v2/https";
import { setGlobalOptions } from "firebase-functions/v2/options";

// Tudo em us-central1, explícito — ver AGENTS.md §5.
setGlobalOptions({ region: "us-central1", maxInstances: 10 });

/** Checagem de wiring dos deploys; será substituído à medida que as callables reais chegarem. */
export const ping = onCall(() => ({ ok: true, at: new Date().toISOString() }));
