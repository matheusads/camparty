# AGENTS.md — CamParty

Guia para agentes de IA (e humanos) trabalhando neste repositório. **Leia este arquivo antes de qualquer alteração** e mantenha-o atualizado quando decisões mudarem.

## 1. O projeto

**CamParty** é um álbum de fotos colaborativo para eventos: convidados entram por um **link privado** gerado pelo admin (QR opcional, apenas como renderização do link para impressos), adicionam fotos, aplicam filtros e navegam pelo álbum. Referência de produto: [flashei.com.br](https://flashei.com.br/) ([tutorial](https://flashei.com.br/ajuda)), **sem** limites de convidados ou fotos por convidado.

- Caso de uso real: **casamento em 08/01/2027** — prazo de ~2 semanas; eventos "beta" antes disso, testando em aparelhos reais.
- Usuários: grupo pequeno e conhecido (~15 convidados + o casal como admin), **com ou sem conta Google**. Não é um produto de escala massiva.
- Padrão de uso: picos concentrados durante os eventos (uploads em rajada), pouco uso no resto do tempo.
- Requisito duro: **nenhuma foto pode ser perdida** (ver §4).
- **Sem limites de produto** (direção do mantenedor): nenhum cap de convidados ou fotos por usuário, nem fluxos de moderação/rate-limit — a confiança no grupo substitui o anti-abuse. Guardrails apenas técnicos: tamanho/tipo por arquivo nas rules (§4) e alertas de orçamento (§6). Ao estudar o flashei, **não copiar** seus limites, paywalls ou fluxos de aprovação.
- **Escopo mínimo** (direção do mantenedor): do flashei, pegar **só as funcionalidades principais** — entrar por link, subir fotos, aplicar filtros e navegar pelo feed do evento (+ admin criar evento/reprocessar). O resto que o flashei tiver é **corte, não backlog**; feature nova precisa se justificar contra o prazo (08/01/2027).
- O prazo curto manda: **MVP testável nos beta events > escopo completo.** Cortar feature é melhor do que atrasar o teste em aparelho real.

## 2. Princípios

1. **Custo baixo é a restrição principal.** Grátis (free tier) sempre que possível.
2. **Custo maior é aceitável quando justificado.** Regra de custo-benefício: sempre que uma escolha puder sair do free tier, o agente deve apresentar as alternativas (grátis vs. pagas), com custo estimado e trade-offs, e recomendar uma. Não assuma que "o mais barato" vence sem explicar o que se perde.
3. **Manter local o que é local.** Lint, formatação e testes rápidos rodam no pre-commit; o código sobe já formatado. CI apenas **verifica**, nunca conserta.
4. **Simples > over-engineering.** Poucos usuários, prazo real (o casamento). Escala de dezenas de usuários, não de milhões.
5. **Boas práticas de dev:** gitflow, conventional commits, ambientes de staging e produção, code review (por agentes e/ou humanos).
6. **Checagem estática é barata; verificação manual é cara.** Tudo que puder ser checado estaticamente (lint, typecheck, testes unitários) deve existir como ferramenta determinística: os tokens dos agentes **criam** esses recursos, e nunca "computam" manualmente o que eles verificam. Rodar o determinístico é sempre o primeiro passo antes de gastar tokens de agente ou de modelo.
7. **Nada é apagado sem pedido explícito do mantenedor (v1, 25/12/2026):** nenhuma ação destrutiva — apagar fotos/originais/derivados do Storage, docs de evento/foto/membro, zerar contadores, remover eventos ou buckets — em **staging OU produção**, salvo pedido explícito e inequívoco do mantenedor na conversa. O staging deixou de ser descartável: é ambiente de demonstração vivo (`festa-beta-x7k2` tem fotos reais e **nunca** é limpo). Workers de teste criam **evento próprio** (ex.: `testes-e2e-*`) e apagam apenas o que eles mesmos criaram.

## 3. Stack (decisões atuais)

Plataforma: **GCP via Firebase** (login do Google, domínio grátis, Functions, banco e infra). **Marca exibida: `CamParty`** (P maiúsculo) em todo texto visível ao usuário; identificadores técnicos (project IDs `camparty`/`camparty-staging`, domínio `*.web.app`, packages `@camparty/*`) permanecem minúsculos — são imutáveis/internos.

| Camada                            | Escolha                                                                                               | Status      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------- | ----------- |
| Hosting do frontend               | Firebase Hosting; links usam `<project-id>.web.app` (idem `authDomain`)                               | ✅ decidido |
| Login                             | Firebase Auth — Google Sign-In (principal) + **anônimo com nome** (fallback p/ convidados sem Google) | ✅ decidido |
| Banco de dados                    | Cloud Firestore                                                                                       | ✅ decidido |
| Arquivos/imagens                  | Cloud Storage for Firebase (bucket default `*.firebasestorage.app`)                                   | ✅ decidido |
| Workers / processamento de imagem | Cloud Functions (Node.js + `sharp`) disparadas por upload no Storage                                  | ✅ decidido |
| Framework frontend                | **React + Vite (SPA)** — feed tipo Instagram, app privado sem necessidade de SSR/SEO                  | ✅ decidido |
| Região                            | **us-central1** para Firestore, Storage e Functions (as cotas grátis de Storage só existem em `us-*`) | ✅ decidido |
| Filtros                           | **5–8 presets fixos**; preview CSS no cliente, render final no servidor                               | ✅ decidido |
| CI/CD                             | GitHub Actions (repo público → runners standard sem custo)                                            | ✅ decidido |
| Package manager / monorepo        | pnpm 12 workspaces — `apps/web` + `apps/functions`                                                    | ✅ decidido |
| Lint/format                       | Biome 2 (um binário para lint + format; pre-commit rápido)                                            | ✅ decidido |

## 4. Arquitetura (decidida)

Princípio central: **o original é subido primeiro e nunca muda**; todo derivado é cópia que pode ser reconstruída a partir dele.

Fluxo do upload:

1. O cliente gera `photoId` (UUID), enfileira a foto em IndexedDB e cria `photos/{photoId}` no Firestore com status `uploading`, `presetId` escolhido, `authorName`, `source` (`gallery`/`camera`) e `originalPath` (rules: só o autor cria, contrato de campos congelado — ver `docs/data-model.md`).
2. Upload direto do cliente para `originals/{eventId}/{uid}/{photoId}.<ext>` — rules **create-only** (nunca overwrite/delete), com limite de tamanho/tipo (≤25 MB, `image/*`) para proteger a fatura e a integridade.
3. O upload concluído dispara a Cloud Function (`sharp`), que grava em `derived/{eventId}/{photoId}/`: thumbnail 400px WebP (grid), feed/fullscreen **2048px WebP q85** (retina-crisp em iPhone/Samsung atuais e ainda rápido em rede fraca de festa) e a versão filtrada (preset id no nome do arquivo). Sempre renderizada **do original, uma única vez, sem re-compressão intermediária**. EXIF rotacionado, metadados/GPS removidos (default do sharp). Status → `ready`/`failed`, **só via Functions** (Admin SDK).
4. O feed mostra só `ready`, **em tempo real** (listener `onSnapshot` no query `eventId + status + createdAt`; índice composto versionado no repo); o autor vê as próprias pendentes. Quando a Function termina o processamento, a foto aparece **imediatamente para todos** — no feed e no destaque do fotógrafo.

Detalhes importantes:

- **Filtros:** preview via CSS no cliente — **sem canvas para renderizar fotos** (o limite de ~16,7M px do iOS Safari quebra fotos 48MP); render final no servidor a partir do preset id. A única exceção de canvas é o frame do stream da câmera ao vivo (ver "Fontes de foto"). A callable `reprocessPhoto(photoId, presetId?)` cobre tanto reprocessar falhas (botão admin) quanto trocar o filtro depois — editar o doc do Firestore **não** dispara o trigger do Storage. **Troca de filtro é exclusivamente via callable** (decisão R3: o update direto de photos pelo autor foi removido das rules — uma via só).
- **Retries:** com rules create-only, retry nunca sobrescreve; o cliente checa se o objeto já existe e, se sim, trata o upload como concluído.
- **IndexedDB não é garantia:** Safari pode evictar storage de script (ITP, 7 dias sem uso) — a foto só está segura quando o upload termina. Pedir `navigator.storage.persist()` e mostrar status claro na UI. Fechar a aba reinicia o upload do zero (o SDK não retoma entre sessões).
- **HEIC (decisão de qualidade):** aceitar HEIC/HEIF **nativamente** (`accept="image/heic,image/heif,image/jpeg,image/png,image/webp"`) — assim iPhone e Samsung entregam o **arquivo original sem transcode** (o iOS só re-encoda para JPEG quando o accept não inclui HEIC). O original HEIC fica intacto no Storage; a Function decodifica via `heic-convert`/libheif para os derivados. Dupla vantagem: zero perda na origem e upload menor (HEIC é mais eficiente que JPEG).
- **Qualidade (diretriz do mantenedor):** máxima fidelidade fim a fim — original sempre intacto; derivados de alta resolução a partir do original; HEIC sem transcode; e o caminho de qualidade máxima para o convidado é **câmera nativa + galeria** (a câmera web é para o momento espontâneo). Custo irrelevante: ~+2 GB de derivados (≈US$ 0,04/mês) e egress ordens de grandeza abaixo dos 100 GB/mês grátis. Validar em aparelhos reais nos betas.
- **Fontes de foto (decidida):** duas origens, **mesma fila e mesmo pipeline**: (1) **galeria** — file input (com HEIC nativo, ver bullet próprio); (2) **câmera ao vivo** estilo flashei — `getUserMedia` (traseira por padrão, com troca frontal/traseira; **resolução máxima que o browser entregar** — pedir ideal 3840×2160, com fallback 1080p), preset aplicado em tempo real via CSS no `<video>`, captura desenhando o frame do stream num canvas (seguro: resolução do stream, longe do limite de canvas do iOS) e enfileirando o blob como qualquer outra foto. Render final sempre no servidor.
- **Acesso por evento (membership):** o admin cria o evento e o app gera o link — **o link é a credencial**: `https://<pid>.web.app/e/{slug}`, com slug escolhido pelo admin + sufixo aleatório curto (ex.: `meu-casamento-k3x9`). **Decisão do modelo (dez/2026, Q1-b do `docs/data-model.md`): o `eventId` É o slug completo** (doc id = slug) — resolve link→evento e garante unicidade estrutural do slug; `events` legível por `get` para quem tem o id (o id imprevisível é a credencial), `list` **só admin** (UI `/admin`, E2b — convidados não enumeram). Após o sign-in, o cliente cria `events/{slug}/members/{uid}` com campo `slug == eventId` (rules comparam com o próprio id, sem `get()`). Leitura de fotos exige membership. QR opcional = mesma URL renderizada para impressos.
- **Login sem Google:** anonymous auth + nome de exibição. Cuidados: a identidade anônima morre se o storage for evictado (ITP) — por isso o `authorName` é gravado no doc da foto no upload, nunca dependendo de lookup de usuário; é possível oferecer upgrade para Google depois. V1: aceitar o risco (evento de uma noite); convidado que perder a sessão reentra pelo mesmo link.
- **Admin:** e-mails dos admins via **custom claims** — trigger `onUserCreate` compara com `ADMIN_EMAILS` (env/secret do CI, **nunca no repo público**) e marca `admin=true`; rules checam `request.auth.token.admin`.
- **Órfãos:** scheduled function diária marca `uploading` parado há >48h como `failed` (reprocessável pelo admin).
- **Sign-in:** `authDomain` **igual ao domínio dos links** (`<pid>.web.app` — sobrescrever o default `firebaseapp.com`), senão `signInWithRedirect` quebra em browsers que bloqueiam storage de terceiros, ex. Safari. Detectar in-app browsers (Instagram etc.) e pedir para abrir no browser normal.
- **Proteção dos originais:** rules create-only + soft delete e object versioning do bucket (soft delete já vem ativado por padrão) + backup diário para um segundo bucket (scheduled function, sync incremental) + download completo via `gcloud storage cp` após o casamento.
- **Exportação pós-evento (decidida):** como admin, baixar **tudo** — originais **e** versões com filtro aplicado. Dois níveis: (1) **desde já, sem código** — comandos `gcloud storage cp` prontos (área admin/docs) para `originals/` e para os derivados filtrados (preset id no nome do arquivo facilita o pattern); (2) **pós-evento, in-app** — página admin "Exportar" com ZIPs em lotes (~100 fotos por parte, estilo flashei) e re-render dos filtros **em resolução original** (renderização única a partir do original, q90) para `export/{eventId}/` — o keepsake em qualidade plena, não o 2048 do feed. Custo: pico ~24k GB-s (dentro do free tier mensal) + ~30 GB de egress no mês do download (dentro dos 100 GB/mês grátis). **Deadline pós-casamento**: construir depois de 08/01, sem competir com o MVP.
- **Vídeos:** fora do escopo do V1 (egress de vídeo seria o maior custo do projeto).
- **Telão ao vivo:** fora do escopo (decisão do mantenedor: não há como compartilhar em tela grande no evento).
- **UI do evento (decidida):** o álbum segue o padrão de **perfil do Instagram** — header com nome do evento + stats (X fotos · Y fotógrafos), grid de thumbs + feed, e **"destaques" por fotógrafo**: círculos (avatar com a inicial do nome) que filtram o álbum por pessoa, incluindo "Meu rolo" (as próprias fotos). Filtragem **no cliente** a partir do feed já carregado (sem query/índice extra por uid no V1); os "destaques" derivam de `authorName`/`uid` já gravados nos docs das fotos. **Tudo em tempo real:** o listener do feed já carrega `authorName`/`uid`, então o destaque de cada fotógrafo surge e os stats do header atualizam sozinhos quando a foto fica `ready` (contadores gerais exatos mantidos pela Function no doc do evento; nada de polling).

## 5. Ambientes

| Ambiente         | Onde                                                                                              | Deploy                                                              |
| ---------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| local            | Firebase Emulator Suite (Auth, Firestore, Storage, Functions) — custo zero                        | —                                                                   |
| teste por tarefa | Firebase Hosting **preview channel** por tarefa grande/PR — URL própria postada no PR             | automático no PR                                                    |
| staging          | Projeto Firebase **`camparty-staging`**                                                           | automático a cada merge em `develop`                                |
| produção         | Projeto Firebase **`camparty`** — domínio dos links: **`camparty.web.app`** (ID imutável, criado) | por tag `v*` / merge em `main`, via GitHub environment `production` |

- **Cada tarefa grande gera uma versão própria de teste**: preview channel do Hosting por PR (`--expires 30d` durante os betas; o default é 7d). Preview cobre o frontend — Functions/Firestore são compartilhados com o projeto de staging.
- **Nunca** apontar local/staging para dados/config de produção.
- Regras de segurança, índices e `firebase.json` versionados no repo e deployados pelo CI — nunca editados direto no console.
- Região **us-central1 explícita em tudo** (Firestore, Storage, Functions) — o default do Firebase já é us-central1, mas o erro clássico é misturar sem querer.
- **`docs/infra.md` é a fonte da verdade do estado da infra** (projetos, billing, secrets, passos manuais, changelog): toda mudança de infra atualiza esse documento no mesmo PR. Sem IaC por enquanto.

## 6. Custo e cotas (verificado em dez/2026 na página oficial de pricing)

- **Blaze desde o dia 1**: Cloud Storage e Cloud Functions não existem no plano Spark. Alertas de orçamento em **US$ 1 / 5 / 10** (avisam, não travam gastos).
- **Cotas grátis de Storage só existem em `us-central1/us-west1/us-east1`** (motivo da escolha da região): 5 GB armazenados + **100 GB/mês de download** + 5k uploads/mês. Fora delas, storage e egress são 100% medidos.
- Firestore (1 GiB, 50k leituras/dia, 20k escritas/dia), Hosting (10 GB, 360 MB/dia) e Auth (50k MAU, inclui anônimos) **mantêm o free tier no Blaze**.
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
- **Ritual de todo PR de feature:** (1) verificação **local no browser** (agent-browser + emuladores) antes do push — nada vai pro staging sem passar pelo browser local; (2) **revisão do modelo de dados** ao final da feature — precisa de campo, índice ou rule nova/alterada?; (3) testes unitários do núcleo tocado. **E todo deploy de staging/preview termina com o coordenador abrindo a URL deployada** (agent-browser na `camparty-staging.web.app` / channel do PR) — o dev server local com `.env.local` NÃO substitui o artefato publicado (o bug da tela branca de 24/12 veio exatamente dessa lacuna: env de build ausente no CI, invisível no dev local).
- **Deploy:** preview channel por tarefa grande (no PR, URL de teste no próprio PR); staging estável no merge em `develop`; produção em tag `v*`, com aprovação manual opcional via environment. Nenhum deploy manual fora do CI.

## 8. Qualidade local (pre-commit)

- **husky + lint-staged**: formatação/lint apenas nos arquivos staged — pre-commit rápido (< 5s).
- **commitlint** para Conventional Commits.
- **Biome 2** (decidido no scaffold): um binário para lint + format.
- Testes unitários (Vitest) no CI e sob demanda, nunca no pre-commit. **Foco nos núcleos** (slug, fila de upload, pipeline de imagens, presets, rules) — cobertura total não é objetivo.

## 9. Agentes (multi-modelo)

O mantenedor usa agentes/serviços diferentes para tarefas diferentes. Lineup atual:

| Serviço                                        | Plano                | Papel típico                                                                                                                  |
| ---------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **OpenCode** (GLM)                             | —                    | **Creator**: implementação principal, tarefas maiores, refactors, coordenação do repo                                         |
| **Codex** (GPT)                                | Go (pago, com quota) | **Reviewer / tarefas menores**: review de PRs, segunda opinião, correções pontuais; **verificação visual**                    |
| **Gemini**                                     | free                 | **GCP/Firebase**: dúvidas, configuração e troubleshooting da plataforma; também tarefas menores e reviews                     |
| **Muse Ember / DeepSeek V4.1 Flash 1214 Free** | free (OpenCode)      | **Scaffolds e testes**: tarefas simples (testes unitários, scaffolds, boilerplate) — modelo free sempre que a tarefa permitir |

Diretrizes de uso:

- **Match de tarefa → ferramenta:** código/substantivo → OpenCode/GLM; reviews e ajustes pontuais → Codex; temas GCP/Firebase (config, cotas, emulators, erros de deploy) → preferir Gemini, que tende a ter melhor familiaridade com a plataforma. **Roteamento correto dos modelos de outros provedores (nunca via OpenCode):** GPT roda via agente **`codex`** (modelos `gpt-6-luna`/`gpt-5.6-luna`) e Gemini via agente **`antigravity`** (AGY — modelos `gemini-helium`/`gemini-4-hydrogen`), ambos lançáveis com `--agent`/`--model` no `worker-start`/`agent launch`.
- **Modelos free/baratos primeiro** (orientação flexível — **não é regra fechada**): tarefas simples (testes, scaffolds, boilerplate) podem ir para **qualquer modelo free ou barato** disponível no momento (ex.: Muse Ember, DeepSeek V4.1 Flash 1214 Free — confirmar IDs na lista de modelos na hora); o agente decide o melhor custo-benefício caso a caso. Quota paga (GLM/Codex) fica para o substancial e reviews. **Escada de custo do plano Go** (US$/1M tokens in/out, via catálogo models.dev embutido no opencode — recarregar com `opencode models` + kv `models-dev:v10:catalog`): free `opencode/*` = $0 (quota POR MODELO); baratos p/ tarefas menores: `muse-ember-1.1` 0,07/0,35 · `hy4-flash` 0,07/0,28 · `mimo-v2.6-flash` 0,14/0,28 · `glm-5.3-flash` 0,15/0,50 · `deepseek-v4.1-flash` 0,15/0,60 (atenção: `deepseek-v4.1-flash-fast` é 0,30/1,20 — o "fast" custa o DOBRO do flash normal); intermediários: `gpt-6-luna`/`claude-haiku-5-5`/`subq-savant` 0,10/0,50; substantivo: `glm-5.3`/`glm-5.4` 1,40/4,40. Evitar `glm-5.3-fast` (2,80/8,80), kimi/gemini-4-argon (caríssimos) salvo necessidade real. Cache read é sempre quase de graça (≤$0,52/1M). O mesmo truque do `.opencode/opencode.json` serve para qualquer desses (ex.: `"model": "opencode-go/muse-ember-1.1"`). **Truque para workers `opencode2` (não aceitam `--model` no Orca):** antes do `worker-start`, grave `"model": "opencode/muse-ember-1.1-free"` (ou outro ID free de `opencode models`) no `.opencode/opencode.json` do worktree de destino; inicie o worker sem `--model`; depois do primeiro turno, restaure o arquivo (`git checkout -- .opencode/opencode.json`) — a sessão mantém o modelo escolhido e o worktree não suja o commit. **Quando um free retornar `OpenCode Go is active. Switch to an OpenCode Go model...`, o limite daquele modelo bateu** — troque para outro free (testados ok: `flint-v1.1-free`, `nemotron-3.5-lightning-free`, `iceman-free`) ou para um Go barato da escada acima.
- **Verificação visual com modelos de imagem (opcional):** **se** agregar valor, revisão visual de UI/UX e screenshots/preview channels pode ir para agentes multimodais (Codex, Antigravity/AGY) — o GLM atual não tem input de imagem. Se não forem úteis na situação, a verificação local no browser (§7) é suficiente.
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
5. Atualizar `docs/infra.md` no mesmo PR de qualquer mudança de infra.

## 10. Decisões abertas

- Idioma de commits e código (proposta: código em inglês, docs em pt-BR).
- UI/visual: layout do evento **decidido** — padrão perfil do Instagram com destaques por fotógrafo (§4); detalhes visuais finais a definir ao construir as telas.

Informações pendentes do mantenedor: **datas dos eventos beta** (casamento: 08/01/2027). Marca final: **Camparty** (ID/domínio `camparty`; e-mails admin guardados em `.local/`, entram como env `ADMIN_EMAILS` no deploy das Functions).

## 11. Comandos

Raiz (pnpm workspace — `apps/web` e `apps/functions`):

- `pnpm install` — dependências
- `pnpm lint` — biome (format + lint)
- `pnpm format` — `biome check --write`
- `pnpm typecheck` — `tsc --noEmit` em todos os packages
- `pnpm test` — vitest
- `pnpm build` — web (vite) + functions (tsc)
- `pnpm --filter @camparty/web dev` — vite dev server
- `pnpm emu` — build web + Firebase Emulator Suite (projeto local `demo-camparty`; UI em <http://localhost:4000>)

Deploy sempre via CI (preview por PR / staging / produção); nunca manual.

## 12. Referências

- [flashei.com.br](https://flashei.com.br/) + [tutorial](https://flashei.com.br/ajuda) — referência de produto (funcionalidades e visual).
- `docs/research/flashei-notes.md` (dez/2026) — estudo do flashei com conta de teste: fluxo real percorrido end-to-end (painel, câmera, álbum, telão), inventário de filtros e mapeamento do que adotamos/cortamos.
- `docs/wedding-photos-handoff.md` (dez/2026) — análise/planejamento inicial do mantenedor; pontos relevantes já incorporados e corrigidos neste arquivo.
- `docs/roadmap.md` — plano das primeiras entregas (E1–E8), mantido em revisão com o mantenedor.
