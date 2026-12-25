# CamParty

Álbum de fotos colaborativo para eventos: convidados entram por um link privado, adicionam fotos, aplicam filtros e navegam pelo álbum. Caso de uso real: casamento em 08/01/2027, com eventos beta antes.

Guia completo de decisões e trabalho: [`AGENTS.md`](./AGENTS.md). Estado da infra: [`docs/infra.md`](./docs/infra.md). Arquitetura atual: [`docs/architecture.md`](./docs/architecture.md). Release notes da v1: [`docs/release-notes.md`](./docs/release-notes.md).

## Stack

- **Web:** React + Vite (SPA) — `apps/web`
- **Functions:** Node 22 + sharp (processamento de imagens) — `apps/functions`
- **Infra:** Firebase (Hosting, Auth, Firestore, Storage) — região `us-central1`
- **CI/CD:** GitHub Actions — CI no PR, preview channel por tarefa, staging no `develop`, produção por tag `v*`

## Desenvolvimento

```bash
pnpm install                 # deps
pnpm --filter @camparty/web dev # vite dev server
pnpm emu                     # build web + Firebase Emulator Suite (projeto demo-camparty)
```

Emuladores: UI em http://localhost:4000 (Auth 9099, Firestore 8080, Storage 9199, Functions 5001, Hosting 5000).

Config do SDK web: copie `apps/web/.env.example` para `apps/web/.env.local` e preencha com os valores do projeto (quando existir). O `authDomain` deve ser o mesmo domínio dos links dos eventos — ver `AGENTS.md` §4.

## Qualidade

```bash
pnpm lint        # biome (format + lint)
pnpm format     # biome check --write
pnpm typecheck  # tsc --noEmit em todos os packages
pnpm test       # vitest
pnpm build      # web (vite) + functions (tsc)
```

Pre-commit: husky + lint-staged (biome nos arquivos staged) + commitlint (Conventional Commits). O código deve subir já formatado — o CI verifica, nunca conserta.

## Fluxo

Gitflow simplificado: `feature/*` → PR (CI + preview channel) → `develop` (staging) → `main`/tag `v*` (produção). Deploys sempre via CI.
