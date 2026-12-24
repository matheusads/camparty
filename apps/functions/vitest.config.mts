import { defineConfig } from "vitest/config";

// O build (tsc) emite cópias compiladas dos testes em dist/ — rodar só os de
// src/ evita executá-las (o pipeline.test.mts de dist não acharia o fixture,
// e as cópias CJS não conseguem importar o vitest).
export default defineConfig({
  test: {
    include: ["src/**/*.{test,spec}.?(c|m)[jt]s?(x)"],
  },
});
