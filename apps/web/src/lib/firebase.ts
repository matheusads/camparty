import { type FirebaseOptions, initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth } from "firebase/auth";
import { connectFirestoreEmulator, getFirestore } from "firebase/firestore";

// Emuladores locais (AGENTS.md §5): VITE_USE_EMULATORS=true (ex.:
// `VITE_USE_EMULATORS=true pnpm --filter @camparty/web dev`).
const useEmulators = import.meta.env.VITE_USE_EMULATORS === "true";

// Preencha via .env.local (copie de .env.example).
// authDomain DEVE ser o mesmo domínio usado nos links dos eventos
// (ex.: <pid>.web.app) — senão o signInWithRedirect quebra no Safari. Ver AGENTS.md §4.
const firebaseConfig: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: useEmulators ? "demo-camparty" : import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const app = initializeApp(firebaseConfig);

// Instância única de Auth — authDomain igual ao domínio dos links (ver acima).
export const auth = getAuth(app);

export const db = getFirestore(app);

if (useEmulators) {
  connectAuthEmulator(auth, "http://localhost:9099");
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}
