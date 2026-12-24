# Roadmap — primeiras entregas (v1, para revisão do mantenedor)

Contexto: casamento em 08/01/2027, betas antes. Cada entrega sai como **PR com preview channel** (testável no celular) e só sobe depois de **verificada no browser local** (emuladores/agent-browser). Infra, CI/CD, Firebase (Blaze, auth Google+anônimo, Storage, Firestore) e staging já estão prontos e no ar — este plano começa no produto.

> Nota: "React puro vs Next.js" **já está decidido** (AGENTS.md §3): React + Vite SPA — app privado, sem SSR/SEO, Hosting clássico no free tier. Não reabrimos.

## E1 — Modelo de dados + login

**Status: ✅ entregue (24/12) + revisado/endurecido** — data-model doc + rules v2 (Q1-b: eventId=slug); login Google+anônimo em produção de staging.

**Fundações de dados e identidade.**

- `docs/data-model.md`: collections completas (`events`, `events/{id}/members`, `photos`, `config`) com campos, tipos, status e o índice; como cada acesso casa com as rules já versionadas.
- Fluxo de login: Google (você, admin) + anônimo com nome (convidado); detecção de in-app browser (Instagram etc.).
- Tela mínima de identidade: "quem é você" (nome para anônimo) + estado logado visível.
- **Pronto quando:** browser local (emuladores) mostra login Google e anônimo funcionando; modelo de dados revisado com você.

## E2 — Admin: criar evento e gerar o link

**Status: ✅ E2a entregue (claims + env CI, revisada); 🔄 E2b (UI criar/listar/link+WhatsApp) em andamento.**

- Trigger `onUserCreate` lendo `ADMIN_EMAILS` (secret do CI) e marcando custom claim `admin`.
- Página `/admin`: criar evento (nome → slug + sufixo aleatório), listagem de eventos, link completo com botões **copiar** e **mandar no WhatsApp** (wa.me com mensagem pronta).
- **Pronto quando:** você cria um evento pelo preview channel e o link abre no seu celular.

## E3 — Página inicial + entrar por link

**Status: ✅ entregue (24/12) — verificado em emuladores + staging real.**

- Home Camparty: o que é + campo pra colar/abrir link de evento.
- Rota `/e/{slug}`: valida o link → sign-in (Google/anônimo+nome) → cria `members/{uid}` (rules comparam o slug) → entra no feed do evento.
- Estados de erro claros: link inválido, evento inexistente.
- **Pronto quando:** fluxo completo "abrir link → virar membro → ver feed vazio" funciona no preview.

## E4 — Upload do cliente (fila + feed em tempo real)

**Status: 🔄 em andamento — inclui o primeiro e2e real (foto → trigger → sharp → feed ao vivo no staging).**

- Fila IndexedDB + upload direto pro Storage + retry por existência + status visível ("só segura quando o upload termina").
- Feed mínimo em tempo real (`onSnapshot`): grid com as fotos `ready` — começa vazio e se enche conforme a E5 processa.
- **Pronto quando:** upload termina com status claro na UI e o doc `photos` criado (status `uploading`) aparece como pendente para o autor.

## E5 — Function de processamento de imagem (sharp)

**Status: ✅ entregue (24/12) + hardening completo do review (lock processing, cap HEIC 80MP, ghost events, binding).**

**A peça que transforma upload em foto visível** — disparada pelo Storage, gera os derivados e marca `ready` (feed e destaques só mostram `ready`).

- Trigger de upload em `originals/`: thumb 400 + feed 2048 WebP q85, EXIF rotacionado, GPS removido, HEIC decodificado (libheif), preset id no nome dos derivados.
- Status → `ready`/`failed` **só via Admin SDK**; contadores do evento atualizados; scheduled function marca órfãos >48h como `failed`.
- Testes unitários do pipeline (sharp em amostras: EXIF, HEIC, dimensões, strip de GPS) — núcleo prioritário (§8).
- **Pronto quando:** foto tirada no celular aparece no feed de outro dispositivo em segundos.

## E6 — Feed tipo perfil do Instagram + destaques

**Status: ⏳ na fila — dispara assim que a E4 pousar (precisa do listener e de uploads reais).**

- Header do evento (nome, data, stats X fotos · Y fotógrafos), toggle **Grade/Feed**, **destaques por fotógrafo** (círculo com inicial do nome), "Meu rolo", "📸 por {nome}".
- UI de upload final: **galeria** + **câmera ao vivo** com filtro CSS no preview do vídeo.
- **Pronto quando:** a página se parecer com um perfil do Instagram e você navegar pelos destaques no celular.

## E7 — Filtros (presets) + reprocess

- 5–8 presets com **CSS ≡ sharp** (partindo dos parâmetros observados do flashei: Normal/Dourado/Anos 90/Noite/P&B); escolha na captura e no upload da galeria.
- Callable `reprocessPhoto`: admin reprocessa falhas; autor troca o filtro depois (nova render, novo nome de arquivo).
- **Pronto quando:** o que o convidado vê no preview é o que chega no feed.

## E8 — Hardening pro primeiro beta

- Página de privacidade estática → OAuth consent em **produção** (sai do Testing).
- Teste em aparelhos reais (um iPhone e um Samsung, como você pediu): login, câmera, HEIC, rede ruim, perda de sessão anônima.
- Fixes do que o beta revelar.

## Ritual de toda entrega (direções do mantenedor, já no AGENTS.md)

1. **Browser local antes do push** — nada vai pro staging sem verificação local (§7).
2. **Revisar o modelo de dados após cada feature** — precisa de campo/índice/rule? (§7).
3. **Testes unitários nos núcleos** (slug, fila, pipeline, presets) — sem obsessão de cobertura (§8).
4. **Modelos free primeiro** para scaffolds/testes (Muse Ember, DeepSeek V4.1 Flash 1214 Free); GLM no substantivo; **Codex/AGY na verificação visual**; Gemini em GCP (§9).
5. **Tudo checável estaticamente vira ferramenta determinística** — tokens criam os checks, não os computam (§2.6).
