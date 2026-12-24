# AGENTS.md — Click

Guia para agentes de IA (e humanos) trabalhando neste repositório. **Leia este arquivo antes de qualquer alteração** e mantenha-o atualizado quando decisões mudarem.

## 1. O projeto

**Click** é um álbum de fotos colaborativo para eventos: convidados entram, adicionam fotos, aplicam filtros e navegam pelo álbum do evento.

- Caso de uso real: **casamento do mantenedor**, com alguns eventos de teste antes.
- Usuários: grupo pequeno e conhecido (mantenedor + amigos/convidados). Não é um produto de escala massiva.
- Padrão de uso: picos concentrados durante os eventos (uploads em rajada), pouco uso no resto do tempo.

## 2. Princípios

1. **Custo baixo é a restrição principal.** Grátis (free tier) sempre que possível.
2. **Custo maior é aceitável quando justificado.** Regra de custo-benefício: sempre que uma escolha puder sair do free tier, o agente deve apresentar as alternativas (grátis vs. pagas), com custo estimado e trade-offs, e recomendar uma. Não assuma que "o mais barato" vence sem explicar o que se perde.
3. **Manter local o que é local.** Lint, formatação e testes rápidos rodam no pre-commit; o código sobe já formatado. CI apenas **verifica**, nunca conserta.
4. **Simples > over-engineering.** Poucos usuários, prazo real (o casamento). Escala de months-of-usage, não de milhões.
5. **Boas práticas de dev:** gitflow, conventional commits, ambientes de staging e produção, code review (por agentes e/ou humanos).

## 3. Stack (decisões atuais)

Plataforma: **GCP via Firebase** (login do Google, domínio `.web.app` grátis, Functions, banco e infra).

| Camada | Escolha | Status |
|---|---|---|
| Hosting do frontend | Firebase Hosting (domínio grátis `*.web.app`) | ✅ decidido |
| Login | Firebase Auth (Google Sign-In) | ✅ decidido |
| Banco de dados | Cloud Firestore | ✅ decidido |
| Arquivos/imagens | Cloud Storage for Firebase | ✅ decidido |
| Workers / processamento de imagem | Cloud Functions (Node.js) disparadas por upload no Storage | ✅ decidido (JS por padrão; Python só se justificar) |
| CI/CD | GitHub Actions (repo público → runners standard sem custo) | ✅ decidido |
| Framework fullstack JS | **pendente** (ver §8) | ⏳ |
| Package manager / monorepo | **pendente** (pnpm workspaces provável) | ⏳ |

## 4. Arquitetura (visão atual)

- **Filtros no cliente** (Canvas/WebGL): evita computação de servidor — o servidor só gera derivados.
- **Upload direto** do cliente para o Cloud Storage (via regras/URLs assinadas) → **trigger de Function** → gera variantes otimizadas (thumbnails, WebP) com algo como `sharp` → grava metadados no Firestore.
- **Firestore** para dados: eventos, fotos (metadados), permissões de acesso por evento (link/código de convite). Modelo detalhado a definir.
- Evitar **Firebase App Hosting** (baseado em Cloud Run, sem free tier) enquanto o Hosting clássico + Functions atender.

## 5. Ambientes

| Ambiente | Onde | Deploy |
|---|---|---|
| local | Firebase Emulator Suite (Auth, Firestore, Storage, Functions) — custo zero | — |
| staging | Projeto Firebase separado (ex.: `click-staging`) | automático a cada merge em `develop` |
| produção | Projeto Firebase separado (ex.: `click-prod`, domínio `*.web.app`) | por tag `v*` / merge em `main`, via GitHub environment `production` |

- **Nunca** apontar local/staging para dados/config de produção.
- Regras de segurança, índices e `firebase.json` versionados no repo e deployados pelo CI — nunca editados direto no console.

## 6. Custo e cotas (guia rápido)

- **Plano Spark (grátis)** cobre Auth, Hosting, Firestore e Storage em volumes pequenos. Limites aprox. (confirmar na doc atual): Firestore ~50k leituras/dia, ~20k escritas/dia, 1 GiB; Storage ~5 GB armazenados, ~1 GB/dia de download.
- **Cloud Functions exige plano Blaze** (cartão de crédito), mas mantém free tier generoso (~2M invocações/mês). Com Blaze: **configurar alerta de orçamento** (ex.: notificações em US$ 1 e US$ 5) e revisar o uso após cada evento de teste.
- Antes de adicionar qualquer dependência de serviço pago, checar limites e volume esperado (nº de convidados × fotos por evento).
- Repo **público** → GitHub Actions com runners standard sem cobrança. Manter assim (código sensível nunca entra no repo; usar secrets do CI e config do Functions).

## 7. Fluxo de trabalho (git + CI)

- **Gitflow simplificado:** `main` (produção) ← `develop` (staging) ← `feature/*`; `release/*` e `hotfix/*` quando fizer sentido. `main` é a branch default no GitHub.
- **Conventional Commits:** `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `ci:`, `chore:` (escopo opcional, ex.: `feat(upload): ...`). Validado por commitlint.
- **PRs sempre**, com CI verde; squash-merge preservando a mensagem convencional.
- Branch protection em `main` e `develop` após os primeiros merges.
- **CI (PR):** lint + typecheck + testes + build, com cache de dependências e `concurrency` cancelando runs obsoletos.
- **Deploy:** staging no merge em `develop`; produção em tag `v*`, com aprovação manual opcional via environment. Nenhum deploy manual fora do CI.

## 8. Qualidade local (pre-commit)

- **husky + lint-staged**: formatação/lint apenas nos arquivos staged — pre-commit rápido (< 5s).
- **commitlint** para Conventional Commits.
- Ferramenta de lint/format a definir (ESLint + Prettier vs. Biome — ver §10).
- Testes unitários (provável Vitest) rodam no CI e sob demanda, não no pre-commit.

## 9. Agentes (multi-modelo)

O mantenedor usa agentes/serviços diferentes para tarefas diferentes. Lineup atual:

| Serviço | Plano | Papel típico |
|---|---|---|
| **OpenCode** (GLM) | — | **Creator**: implementação principal, tarefas maiores, refactors, coordenação do repo |
| **Codex** (GPT) | Go (pago, com quota) | **Reviewer / tarefas menores**: review de PRs, segunda opinião, correções pontuais |
| **Gemini** | free | **GCP/Firebase**: dúvidas, configuração e troubleshooting da plataforma; também tarefas menores e reviews |

Diretrizes de uso:

- **Match de tarefa → ferramenta:** código/substantivo → OpenCode/GLM; reviews e ajustes pontuais → Codex; temas GCP/Firebase (config, cotas, emulators, erros de deploy) → preferir Gemini, que tende a ter melhor familiaridade com a plataforma.
- **Distribuição do trabalho entre agentes:** usar a **skill `orchestration` do Orca** para dividir/fan-out tarefas entre workers (agentes/modelos diferentes), inclusive em worktrees/branches separadas — ex.: creator implementando em um worker enquanto reviewer valida em outro; a skill devolve os resultados ao final.
- **Quota também é custo** (§2): Gemini (free) e Codex (plano Go) têm limites de uso — não gastar quota em tarefas triviais que o OpenCode resolve sozinho; agrupar dúvidas menores em uma só consulta.
- O lineup pode evoluir; manter esta tabela atualizada quando mudar.

Papéis:

- **Creator:** implementa seguindo este arquivo; explica escolhas que afetem custo; roda lint/testes localmente antes de abrir PR.
- **Reviewer:** foca em correção, segurança (especialmente regras do Firestore/Storage), custo e aderência às convenções; não reescreve código por preferência pessoal.

Independentemente do modelo, todo agente deve:

1. Ler este arquivo primeiro.
2. Questionar/sugerir alternativas de custo-benefício (§2) — inclusive opções mais caras quando justificadas.
3. Nunca commitar segredos; nunca deployar fora do CI.
4. Manter commits pequenos e convencionais; PRs com contexto suficiente para revisão.

## 10. Decisões abertas (aguardando referências do mantenedor)

- Framework fullstack: Next.js (static export) vs. Vite + React SPA + Functions — ponderar custo e complexidade.
- Lint/format: ESLint + Prettier vs. Biome.
- IDs/nomes dos projetos Firebase (definem os domínios `.web.app`).
- Idioma de commits e identificadores no código (proposta: código em inglês, docs em pt-BR).
- Modelo de dados e estratégia de convite/acesso por evento.
- Requisitos de filtros (preset de filtros? intensidade? processamento assíncrono vs. síncrono no cliente).

## 11. Comandos

A preencher quando o scaffold existir (ex.: `pnpm install`, `pnpm lint`, `pnpm test`, `pnpm build`, `firebase emulators:start`). Deploy sempre via CI.

## 12. Referências

A adicionar — o mantenedor enviará referências do projeto (design, repos de inspiração etc.) e elas serão listadas aqui.
