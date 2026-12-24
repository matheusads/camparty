# Infra — estado atual (manter sempre atualizado)

> **Regra para agentes:** qualquer mudança de infra (console, CLI ou CI) DEVE ser refletida neste arquivo no mesmo PR. Não usamos IaC por enquanto — este documento é a fonte da verdade do que existe e do que foi feito manualmente. O que é config versionada no repo (`firebase.json`, `firestore.rules`, `storage.rules`, `firestore.indexes.json`, código das functions) é deployado via CI e não precisa ser listado aqui além do que ajudar a orientar.

Última atualização: 2026-12-24

## Status geral

**Nada provisionado ainda.** Os projetos Firebase ainda não existem — este arquivo começa como checklist de bootstrap.

## Projetos Firebase

| Projeto  | ID                                      | Plano                  | Região      | Função                        | Status                           |
| -------- | --------------------------------------- | ---------------------- | ----------- | ----------------------------- | -------------------------------- |
| produção | `camparty` (domínio `camparty.web.app`) | Spark → Blaze pendente | us-central1 | app do casamento (08/01/2027) | ✅ criado + Firebase + Firestore |
| staging  | `camparty-staging`                      | Spark → Blaze pendente | us-central1 | testes + eventos beta         | ✅ criado + Firebase + Firestore |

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

Os workflows (`ci.yml`, `preview.yml`, `deploy-staging.yml`, `deploy-production.yml`) ficam inertes até existir o projeto Firebase. Quando ele existir, configurar no GitHub:

| Onde          | Nome                                  | Valor                                                                                       |
| ------------- | ------------------------------------- | ------------------------------------------------------------------------------------------- |
| repo variable | `FIREBASE_STAGING_PROJECT_ID`         | ID do projeto de staging (liga os deploys de preview/staging)                               |
| repo variable | `FIREBASE_PROJECT_ID`                 | ID do projeto de produção (liga o deploy por tag)                                           |
| secret        | `FIREBASE_SERVICE_ACCOUNT_STAGING`    | JSON da service account de deploy (gerar com `firebase init hosting:github` ou console IAM) |
| secret        | `FIREBASE_SERVICE_ACCOUNT_PRODUCTION` | idem, produção                                                                              |

## Changelog

- **2026-12-24** — Documento criado. Nada provisionado; decisões de stack/arquitetura registradas no `AGENTS.md` (região us-central1, Blaze, link como credencial de acesso, login Google + anônimo).
- **2026-12-24** — Scaffold do repo: monorepo pnpm (`apps/web`, `apps/functions`), Biome, husky + lint-staged + commitlint, Vitest, configs Firebase (rules/índices/emulators com projeto local `demo-flashback`) e workflows de CI/preview/staging/produção (inertes até as vars/secrets acima). Deps com build script aprovadas em `pnpm-workspace.yaml` (`allowBuilds`).
- **2026-12-24** — Nome decidido: **`flashback`** (domínio `flashback.web.app`; staging `flashback-staging`). Repo GitHub renomeado `click` → `flashback` (packages `@flashback/web` e `@flashback/functions`). Projetos Firebase **ainda não criados** — pendente `firebase login` do mantenedor (CLI sem auth) e upgrade Blaze (cartão, console).
- **2026-12-24** — Provisionamento real: mantenedor fez `firebase login` + `gcloud auth login` (matheusamorimsouza@gmail.com) e aceitou os ToS do Firebase no console. `flashback`, `partycam`, `picparty`, `partyroll`, `partysnap`, `snapparty` estavam **tomados** no namespace global de IDs; `camparty` foi o nome viável. **Criados: `camparty` (projeto 624720047266) e `camparty-staging` (451191418477), ambos com Firebase anexado + Firestore us-central1 + web app registrado** (SDK configs em `.local/firebase-configs.md`; authDomain deve ser sobrescrito para `<pid>.web.app`). Pendências: billing account existe mas está **fechada** (`01D061-963B6D-D2D9FA`, OPEN=False) → mantenedor deve abri-la (cartão) para o upgrade **Blaze** liberar Storage/Functions; depois: buckets, auth providers, service account do CI + secrets/vars.
- **2026-12-24** — **Marca final decidida: Camparty.** Repo GitHub renomeado `flashback` → `camparty`; packages `@camparty/web` e `@camparty/functions`; docs e emulators (`demo-camparty`) atualizados.
