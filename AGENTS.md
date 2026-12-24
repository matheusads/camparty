# AGENTS.md — Click

Guia para agentes de IA (e humanos) trabalhando neste repositório. **Leia este arquivo antes de qualquer alteração** e mantenha-o atualizado quando decisões mudarem.

## 1. O projeto

**Click** é um álbum de fotos colaborativo para eventos: convidados entram via QR code, adicionam fotos, aplicam filtros e navegam pelo álbum. Referência de produto: [flashei.com.br](https://flashei.com.br/) ([tutorial](https://flashei.com.br/ajuda)), **sem** limites de convidados ou fotos por convidado.

- Caso de uso real: **casamento do mantenedor**, com alguns eventos de teste antes.
- Usuários: grupo pequeno e conhecido (~15 convidados + o casal como admin). Não é um produto de escala massiva.
- Padrão de uso: picos concentrados durante os eventos (uploads em rajada), pouco uso no resto do tempo.
- Requisito duro: **nenhuma foto pode ser perdida** (ver §4).

## 2. Princípios

1. **Custo baixo é a restrição principal.** Grátis (free tier) sempre que possível.
2. **Custo maior é aceitável quando justificado.** Regra de custo-benefício: sempre que uma escolha puder sair do free tier, o agente deve apresentar as alternativas (grátis vs. pagas), com custo estimado e trade-offs, e recomendar uma. Não assuma que "o mais barato" vence sem explicar o que se perde.
3. **Manter local o que é local.** Lint, formatação e testes rápidos rodam no pre-commit; o código sobe já formatado. CI apenas **verifica**, nunca conserta.
4. **Simples > over-engineering.** Poucos usuários, prazo real (o casamento). Escala de dezenas de usuários, não de milhões.
5. **Boas práticas de dev:** gitflow, conventional commits, ambientes de staging e produção, code review (por agentes e/ou humanos).

## 3. Stack (decisões atuais)

Plataforma: **GCP via Firebase** (login do Google, domínio grátis, Functions, banco e infra).

| Camada | Escolha | Status |
|---|---|---|
| Hosting do frontend | Firebase Hosting; QR codes apontam para `<project-id>.firebaseapp.com` (idem `authDomain`) | ✅ decidido |
| Login | Firebase Auth (Google Sign-In, `signInWithRedirect`) | ✅ decidido |
| Banco de dados | Cloud Firestore | ✅ decidido |
| Arquivos/imagens | Cloud Storage for Firebase (bucket default `*.firebasestorage.app`) | ✅ decidido |
| Workers / processamento de imagem | Cloud Functions (Node.js + `sharp`) disparadas por upload no Storage | ✅ decidido |
| Framework frontend | **React + Vite (SPA)** — feed tipo Instagram, app privado sem necessidade de SSR/SEO | ✅ decidido |
| Região | **us-central1** para Firestore, Storage e Functions (as cotas grátis de Storage só existem em `us-*`) | ✅ decidido |
| Filtros | **5–8 presets fixos**; preview CSS no cliente, render final no servidor | ✅ decidido |
| CI/CD | GitHub Actions (repo público → runners standard sem custo) | ✅ decidido |
| Package manager / monorepo | pnpm workspaces (provável) | ⏳ confirmar no scaffold |

## 4. Arquitetura (decidida)

Princípio central: **o original é subido primeiro e nunca muda**; todo derivado é cópia que pode ser reconstruída a partir dele.

Fluxo do upload:

1. O cliente gera `photoId` (UUID), enfileira a foto em IndexedDB e cria `photos/{photoId}` no Firestore com status `uploading` e o preset escolhido (rules: só o autor cria, status inicial fixo).
2. Upload direto do cliente para `originals/{eventId}/{uid}/{photoId}.<ext>` — rules **create-only** (nunca overwrite/delete), com limite de tamanho/tipo (≤25 MB, `image/*`) para proteger a fatura e a integridade.
3. O upload concluído dispara a Cloud Function (`sharp`), que grava em `derived/{eventId}/{photoId}/`: thumbnail 400px WebP, feed 1440px WebP e a versão filtrada (preset id no nome do arquivo). EXIF rotacionado, metadados/GPS removidos (default do sharp). Status → `ready`/`failed`, **só via Functions** (Admin SDK).
4. O feed mostra só `ready` (índice composto `eventId + status + createdAt`, versionado no repo); o autor vê as próprias pendentes.

Detalhes importantes:

- **Filtros:** preview via CSS no cliente — **sem canvas** (o limite de ~16,7M px do iOS Safari quebra fotos 48MP); render final no servidor a partir do preset id. A callable `reprocessPhoto(photoId, presetId?)` cobre tanto reprocessar falhas (botão admin) quanto trocar o filtro depois — editar o doc do Firestore **não** dispara o trigger do Storage.
- **Retries:** com rules create-only, retry nunca sobrescreve; o cliente checa se o objeto já existe e, se sim, trata o upload como concluído.
- **IndexedDB não é garantia:** Safari pode evictar storage de script (ITP, 7 dias sem uso) — a foto só está segura quando o upload termina. Pedir `navigator.storage.persist()` e mostrar status claro na UI. Fechar a aba reinicia o upload do zero (o SDK não retoma entre sessões).
- **HEIC:** o `sharp` padrão não decodifica; `accept="image/jpeg,image/png,image/webp"` no input faz o iOS transcodar para JPEG no picker; fallback `heic-convert` para os raros HEIC que passarem.
- **Acesso por evento (membership):** QR abre `https://<pid>.firebaseapp.com/join/{eventId}?t={inviteToken}`; após o sign-in, o cliente cria `events/{eventId}/members/{uid}`, validado por rules via `get()` comparando o token com `events/{eventId}.inviteToken`. Leitura de fotos exige membership.
- **Admin:** e-mails dos admins via **custom claims** — trigger `onUserCreate` compara com `ADMIN_EMAILS` (env/secret do CI, **nunca no repo público**) e marca `admin=true`; rules checam `request.auth.token.admin`.
- **Órfãos:** scheduled function diária marca `uploading` parado há >48h como `failed` (reprocessável pelo admin).
- **Sign-in:** `authDomain` **igual** à URL que os QR codes abrem (senão `signInWithRedirect` quebra em browsers que bloqueiam storage de terceiros, ex. Safari). Detectar in-app browsers (Instagram etc.) e pedir para abrir no browser normal.
- **Proteção dos originais:** rules create-only + soft delete e object versioning do bucket (soft delete já vem ativado por padrão) + backup diário para um segundo bucket (scheduled function, sync incremental) + download completo via `gcloud storage cp` após o casamento.
- **Vídeos:** fora do escopo do V1 (egress de vídeo seria o maior custo do projeto).

## 5. Ambientes

| Ambiente | Onde | Deploy |
|---|---|---|
| local | Firebase Emulator Suite (Auth, Firestore, Storage, Functions) — custo zero | — |
| staging | Projeto Firebase separado (ex.: `click-staging`) | automático a cada merge em `develop` |
| produção | Projeto Firebase separado — **ID imutável e globalmente único** (define o domínio impresso nos QRs; decidir antes de imprimir qualquer material) | por tag `v*` / merge em `main`, via GitHub environment `production` |

- **Nunca** apontar local/staging para dados/config de produção.
- Regras de segurança, índices e `firebase.json` versionados no repo e deployados pelo CI — nunca editados direto no console.
- Região **us-central1 explícita em tudo** (Firestore, Storage, Functions) — o default do Firebase já é us-central1, mas o erro clássico é misturar sem querer.

## 6. Custo e cotas (verificado em dez/2026 na página oficial de pricing)

- **Blaze desde o dia 1**: Cloud Storage e Cloud Functions não existem no plano Spark. Alertas de orçamento em **US$ 1 / 5 / 10** (avisam, não travam gastos).
- **Cotas grátis de Storage só existem em `us-central1/us-west1/us-east1`** (motivo da escolha da região): 5 GB armazenados + **100 GB/mês de download** + 5k uploads/mês. Fora delas, storage e egress são 100% medidos.
- Firestore (1 GiB, 50k leituras/dia, 20k escritas/dia), Hosting (10 GB, 360 MB/dia) e Auth (50k MAU) **mantêm o free tier no Blaze**.
- Functions: 2M invocações/mês + 400k GB-seconds grátis. Pico estimado (3–5k fotos × ~2 GiB × ~5s) ≈ 30–60k GB-s → folga de 6×+.
- **Estimativa total da temporada: ~US$ 0,50–1** — quase tudo dentro das franquias; o único excedente real é storage (~12 GB × US$ 0,02/GB/mês).
- Evitar Firebase App Hosting aqui: ganhou franquia de banda em ago/2025, mas o Hosting clássico é mais simples e 100% dentro do free tier (não precisamos de SSR).
- OAuth consent screen: publicar em produção (escopos básicos não exigem verificação) com uma página estática de privacy policy no Hosting.
- Repo **público** → GitHub Actions com runners standard sem cobrança. Segredos e e-mails nunca no repo (CI secrets + env das Functions).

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

## 10. Decisões abertas

- Lint/format: ESLint + Prettier vs. Biome (definir no scaffold).
- Package manager/monorepo: pnpm workspaces (provável).
- Idioma de commits e código (proposta: código em inglês, docs em pt-BR).
- UI/visual "tipo Instagram/flashei": aguardando as referências do flashei (conta free planejada para estudar as telas).

Informações pendentes do mantenedor: **ID do projeto Firebase** (imutável, define o domínio dos QRs), **2º e-mail admin**, **data do casamento** (deadline para testes em aparelhos físicos).

## 11. Comandos

A preencher quando o scaffold existir (ex.: `pnpm install`, `pnpm lint`, `pnpm test`, `pnpm build`, `firebase emulators:start`). Deploy sempre via CI.

## 12. Referências

- [flashei.com.br](https://flashei.com.br/) + [tutorial](https://flashei.com.br/ajuda) — referência de produto (funcionalidades e visual).
- `wedding-photos-handoff.md` (dez/2026) — análise/planejamento inicial do mantenedor; pontos relevantes já incorporados neste arquivo.
