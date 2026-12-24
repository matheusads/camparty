import { type FirebaseOptions, initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

// Preencha via .env.local (copie de .env.example).
// authDomain DEVE ser o mesmo domínio usado nos links dos eventos
// (ex.: <pid>.web.app) — senão o signInWithRedirect quebra no Safari. Ver AGENTS.md §4.
const firebaseConfig: FirebaseOptions = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
};

export const app = initializeApp(firebaseConfig);

// Instância única de Auth — authDomain igual ao domínio dos links (ver acima).
export const auth = getAuth(app);
