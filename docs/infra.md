# Infra — estado atual (manter sempre atualizado)

> **Regra para agentes:** qualquer mudança de infra (console, CLI ou CI) DEVE ser refletida neste arquivo no mesmo PR. Não usamos IaC por enquanto — este documento é a fonte da verdade do que existe e do que foi feito manualmente. O que é config versionada no repo (`firebase.json`, `firestore.rules`, `storage.rules`, `firestore.indexes.json`, código das functions) é deployado via CI e não precisa ser listado aqui além do que ajudar a orientar.

Última atualização: 2026-12-24

## Status geral

**Nada provisionado ainda.** Os projetos Firebase ainda não existem — este arquivo começa como checklist de bootstrap.

## Projetos Firebase

| Projeto  | ID                                      | Plano                             | Região      | Função                        | Status                                                                         |
| -------- | --------------------------------------- | --------------------------------- | ----------- | ----------------------------- | ------------------------------------------------------------------------------ |
| produção | `camparty` (domínio `camparty.web.app`) | Blaze ✓ (BillingMatheus-Camparty) | us-central1 | app do casamento (08/01/2027) | ✅ provisionado; primeiro deploy só com tag `v*`                               |
| staging  | `camparty-staging`                      | Blaze ✓ (idem)                    | us-central1 | testes + eventos beta         | ✅ **deployado e no ar** (`camparty-staging.web.app` + `ping` + rules/índices) |

## Checklist de bootstrap (executar por projeto)

1. Criar o projeto com ID bem escolhido (imutável, namespace global do `.web.app`).
2. Upgrade para **Blaze** + alertas de orçamento em US$ 1 / 5 / 10.
3. Firestore (us-central1), Cloud Storage default (us-central1), Hosting.
4. Auth: habilitar **Google + Anonymous**; consent screen em produção + página estática de privacy policy no Hosting; `authDomain` = `<pid>.web.app`.
5. Storage: confirmar soft delete (default) e ativar object versioning.
6. Functions: região us-central1 em `firebase.json`; env `ADMIN_EMAILS` via secret (nunca no repo público).
7. CI: service account para deploy de Hosting/channels + secrets no GitHub.
8. Segundo bucket (backup) + scheduled function de sync diário.

## Manual vs. versionado

- **Versionado no repo (deploy via CI):** `firebase.json`, regras de segurança, índices, código e config das functions.
- **Manual (documentar aqui a cada passo):** criação de projetos, billing/alertas, OAuth consent screen, secrets, service accounts, buckets de backup, custom claims.

## Secrets e vars esperados pelo CI

**✅ Configuradas (24/12/2026)** — os workflows de preview/staging/produção estão **ativos**: merge em `develop` deploya staging; PR abre preview channel; tag `v*` deploya produção. Service accounts `github-deploy` nos dois projetos (roles/editor), chaves em `.local/sa-*.json` (nunca commitar).

| Onde          | Nome                                  | Valor              |
| ------------- | ------------------------------------- | ------------------ |
| repo variable | `FIREBASE_STAGING_PROJECT_ID`         | `camparty-staging` |
| repo variable | `FIREBASE_PROJECT_ID`                 | `camparty`         |
| secret        | `FIREBASE_SERVICE_ACCOUNT_STAGING`    | SA JSON (staging)  |
| secret        | `FIREBASE_SERVICE_ACCOUNT_PRODUCTION` | SA JSON (produção) |

**Pendente de criação (24/12/2026):** secret `ADMIN_EMAILS` (CSV de e-mails que recebem o custom claim `admin` nas functions). Os workflows de staging/produção já escrevem `apps/functions/.env.camparty-staging` / `.env.camparty` a partir dele antes do `firebase deploy`; valor vazio ou ausente = nenhum admin. Repo-level vale para os dois ambientes — para listas diferentes, crie secrets com o mesmo nome nos environments `staging` e `production`.

## Changelog

- **2026-12-24** — Documento criado. Nada provisionado; decisões de stack/arquitetura registradas no `AGENTS.md` (região us-central1, Blaze, link como credencial de acesso, login Google + anônimo).
- **2026-12-24** — Scaffold do repo: monorepo pnpm (`apps/web`, `apps/functions`), Biome, husky + lint-staged + commitlint, Vitest, configs Firebase (rules/índices/emulators com projeto local `demo-flashback`) e workflows de CI/preview/staging/produção (inertes até as vars/secrets acima). Deps com build script aprovadas em `pnpm-workspace.yaml` (`allowBuilds`).
- **2026-12-24** — Nome decidido: **`flashback`** (domínio `flashback.web.app`; staging `flashback-staging`). Repo GitHub renomeado `click` → `flashback` (packages `@flashback/web` e `@flashback/functions`). Projetos Firebase **ainda não criados** — pendente `firebase login` do mantenedor (CLI sem auth) e upgrade Blaze (cartão, console).
- **2026-12-24** — Provisionamento real: mantenedor fez `firebase login` + `gcloud auth login` (matheusamorimsouza@gmail.com) e aceitou os ToS do Firebase no console. `flashback`, `partycam`, `picparty`, `partyroll`, `partysnap`, `snapparty` estavam **tomados** no namespace global de IDs; `camparty` foi o nome viável. **Criados: `camparty` (projeto 624720047266) e `camparty-staging` (451191418477), ambos com Firebase anexado + Firestore us-central1 + web app registrado** (SDK configs em `.local/firebase-configs.md`; authDomain deve ser sobrescrito para `<pid>.web.app`). Pendências: billing account existe mas está **fechada** (`01D061-963B6D-D2D9FA`, OPEN=False) → mantenedor deve abri-la (cartão) para o upgrade **Blaze** liberar Storage/Functions; depois: buckets, auth providers, service account do CI + secrets/vars.
- **2026-12-24** — **Marca final decidida: Camparty.** Repo GitHub renomeado `flashback` → `camparty`; packages `@camparty/web` e `@camparty/functions`; docs e emulators (`demo-camparty`) atualizados.
- **2026-12-24** — **Decisões do modelo de dados (E1a)**: **Q1-b — `eventId` = slug completo** (link→evento direto, unicidade estrutural do slug; `events` legível por `get` com o id-imprevisível, `list` negado); **Q2 — gravar `source`** (`gallery`/`camera`) desde a E4; **R3 — troca de filtro só via callable** (update de photos pelo autor removido das rules); **R4 — contrato de campos do create de photos congelado** (`hasOnly`); R6 (cascata de delete) fica adiado pós-V1. `firestore.rules` atualizado para baseline v2 e **deployado direto no staging via CLI** (exceção documentada à regra "CI-only" para desbloquear a verificação da E3 — o push de integração re-deploya idempotente pelo CI). Q6 (URLs tokenizadas vs rules) registrada como trade-off aceito no `docs/data-model.md`.
- **2026-12-24** — **Blaze + CI live:** mantenedor criou a billing account `BillingMatheus-Camparty` (`018C8D-F6384E-7BAC1D`, BRL) e o CLI vinculou aos dois projetos (billingEnabled ✓). Orçamentos criados (R$ 50/projeto, alertas em R$5/R$25/R$50 ≈ US$1/5/10). APIs `firebasestorage` habilitadas; buckets default **pendem do console** (nome-domínio exige o fluxo privilegiado do console — gcloud bloqueia). Auth anônimo via Admin API retornou `CONFIGURATION_NOT_FOUND` (config nasce no console). Service accounts `github-deploy` criadas nos dois projetos (roles/editor) + secrets/vars no GitHub → **workflows ativos**. Notas: quota project do CLI setado para `camparty` (SDK usava um interno bloqueado); moeda do orçamento é **BRL**, não USD.
- **2026-12-24** — **Staging no ar (pipeline end-to-end ✓).** Mantenedor criou os buckets default pelo console (production mode, us-central1) e inicializou o Authentication; anônimo habilitado via Admin API nos dois projetos; Google provider = toggle do console (OAuth client auto-provisionado). Correções no caminho: input da action `google-github-actions/auth@v2` é `credentials_json` (não `credentials`); papéis de Cloud Run renomeados → concedidos `roles/run.admin` + `roles/artifactregistry.admin` às SAs do CI; cleanup policy do Artifact Registry setada (`firebase functions:artifacts:setpolicy`, delete >1 dia) + `--force` no deploy pra auto-setup em novos projetos/regions; invoker público (`allUsers:run.invoker`) do serviço `ping` setado manualmente (o deploy que falhou antes do `run.admin` deixou pendente). Primeiro deploy verde: hosting (`camparty-staging.web.app`) + `ping` + rules Firestore/Storage + índice.
- **2026-12-24** — **E5 (processamento de imagem) pronta para integrar.** Novas functions versionadas no repo (deploy via CI, nada manual): `processPhotoUpload` (trigger de finalize no Storage, **2 GiB/120s** — HEIC 48 MP em WASM; custo dentro do estimado §6), `markOrphanedUploads` (scheduled diária 04:00 BRT). Ações esperadas no próximo deploy de staging/produção: Cloud Scheduler job auto-criado (já coberto pelo `--force`/`run.admin`), índice composto novo `photos(status,createdAt)` (firestore.indexes.json). Emulador local: pubsub adicionado ao `firebase.json` (scheduled testável local). Dep nova no functions: `heic-decode` (libheif WASM, ~10 MB no pacote — sem binário nativo).
- **2026-12-24** — **E2a: custom claim de admin.** Trigger v1 `onUserCreate` marca `admin: true` (Admin SDK) quando o e-mail do novo usuário está no env `ADMIN_EMAILS` (param `defineString`, default vazio; parse/match testados no Vitest). Escolha de API documentada no código: v1 em vez de blocking function v2 para não bloquear cadastros de convidados em falha. Deploys de staging/produção escrevem `.env.<projectId>` a partir do secret `ADMIN_EMAILS` (**criado no repo em 24/12**, repo-level cobre staging e produção). Nota operacional: o claim só vale no próximo ID token (admin re-loga uma vez) e **usuários já existentes** não recebem o claim — recriar o usuário no console se necessário.
- **2026-12-24** — **Decisão de modelo (E1a, ver `docs/data-model.md` Q6):** derivados servidos por **download URLs tokenizadas** (`getDownloadURL`) — trade-off aceito (evento entre amigos; token longo/imprevisível, rotacionável via Admin SDK). Consequências: **CORS do bucket não é necessário no V1** (só se migrarmos para `getBytes`, plano B), e URLs de originals **nunca** são expostas/servidas. Rules seguem protegendo acesso via SDK e listagem.
- **2026-12-24** — **Emuladores locais operacionais (E3).** Pré-requisito novo: o firebase-tools 16 exige **Java 25+** para o Emulator Suite (JDK 25 Temurin instalado user-space em `~/.jdks/jdk-25.0.5.1+2`, sem touch no sistema — brew está quebrado p/ installs sem sudo; usar `JAVA_HOME` apontando pra lá ao rodar `pnpm emu`). Gotcha documentado: no SDK web, `connectAuthEmulator` deve apontar `http://localhost:9099` (e não `127.0.0.1`) quando o app roda em `localhost:5173` — o handoff do `signInWithRedirect` entre handler e app quebra com hosts divergentes (sessão não persiste). Flag `VITE_USE_EMULATORS=true` no dev server conecta Auth/Firestore ao `demo-camparty` (ver `.env.example`).
- **2026-12-24** — **Ciclo de review + hardening do pipeline (codex/GPT-6-Luna → fixes → re-review embedded).** Review independente do diff da onda 1 achou 3 blockers, 2 importantes e 1 nit — **todos corrigidos**: `failed` transacional (nunca reverte `ready`, contadores sem duplicação), binding doc×caminho validado antes de qualquer decode, evento fantasma/membership ausente rejeitados num `getAll` pré-render (R10 morto antes do custo), **lock anti-duplicação com status `processing`** (transação `claimProcessing`; scheduled de órfãos varre `processing` também — holder morto por OOM não deixa foto presa), **cap anti-decode-bomb HEIC a 80 MP** checado no header antes de qualquer alocação (modo `all` da heic-decode), e `originalPath is string` nas rules. Q3 do data-model decidida (`processing` como lock); doc de campos alinhado ao código (`derivatives`/`error`/`failedAt`). 127 testes verdes (64 em functions, 19+ novos de guard/lock/HEIC). Nota: claims v1 e batches de 450 validados como saudáveis pelo review; nenhuma credencial hardcoded.
