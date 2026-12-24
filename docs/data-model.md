# Modelo de dados — referência (E1a)

> Fonte da verdade do **Firestore + Cloud Storage** do Camparty. Baseline v1 (dez/2026), derivado do `AGENTS.md` §4 e das rules versionadas no commit `34049d2` (`firestore.rules`, `storage.rules`, `firestore.indexes.json`) — os números de linha citados abaixo referem-se a esse baseline. Toda feature que criar/alterar **campo, índice ou rule atualiza este doc no mesmo PR** (ritual §7 do AGENTS.md); nada é criado direto no console.

## 1. Princípios do modelo

1. **O original é sagrado** — subido uma única vez, create-only nas rules (nunca overwrite/delete); todo derivado é cópia reconstruível a partir dele, renderizada uma única vez, sem re-compressão intermediária.
2. **O link é a credencial** — `inviteSlug` (base escolhida pelo admin + sufixo aleatório curto, ex. `meu-casamento-k3x9`) torna a URL `https://<pid>.web.app/e/{slug}` imprevisível. A entrada cria `members/{uid}`, validada pelas rules comparando o slug informado com o do evento.
3. **Estados e contadores só via Functions** — transições de `status`, paths dos derivados e contadores do evento são escritos apenas pela Cloud Function (Admin SDK ignora rules). O cliente **nunca** escreve status.
4. **`authorName` congela no upload** — a sessão anônima pode morrer (ITP/evicção), então o nome do autor é gravado no doc da foto no momento do create, nunca via lookup de usuário.
5. **IDs gerados pelo cliente** — `photoId` é UUID v4 criado no dispositivo (permite criar o doc antes do arquivo e retry idempotente). `eventId` é gerado na criação do evento — formato em aberto na [Q1](#8-questões-em-aberto-e-decisões-registradas).
6. **Timestamps sempre `serverTimestamp()`** — a rule de create de photos exige `createdAt == request.time`; timestamp de cliente é rejeitado.
7. **Não existe collection `users`** (por design) — identidade vive no Auth (Google/anônimo), o nome de exibição vive em `members` e nas fotos (`authorName`). Não criar uma no futuro sem decisão explícita.

## 2. Mapa geral

```mermaid
flowchart LR
  C["Cliente (membro)"] -- "create photos/{photoId} status=uploading" --> F[(Firestore)]
  C -- "upload originals/{eventId}/{uid}/{photoId}.ext (create-only)" --> S[(Storage)]
  S -- "trigger de upload" --> FN["Cloud Function (sharp, Admin SDK)"]
  FN -- "derived/{eventId}/{photoId}/*" --> S
  FN -- "status ready/failed + paths + contadores" --> F
  F -- "onSnapshot (feed ready)" --> C
```

| Coleção / prefixo                      | O que é                                                                                                                        | Escopo        |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------- |
| `events/{eventId}`                     | o evento (casamento/festa) e seus contadores                                                                                   | doc           |
| `events/{eventId}/members/{uid}`       | entrada do convidado (a "credencial" consumada)                                                                                | subcollection |
| `photos/{photoId}`                     | uma foto por doc, **collection raiz** (não subcollection de evento: um único índice composto serve o feed de todos os eventos) | collection    |
| `config/{docId}`                       | config operacional (ex.: slugs reservados)                                                                                     | collection    |
| `originals/…`, `derived/…`, `export/…` | arquivos no Storage (§4)                                                                                                       | prefixos      |

## 3. Collections

### 3.1 `events/{eventId}`

Criado pelo cliente do admin (custom claim `admin`, §5). Lido por membros (header do álbum, stats, listener para contadores em tempo real) e pelo admin (listagem em `/admin`).

| Campo               | Tipo              | Quem escreve          | Descrição                                                                                                         |
| ------------------- | ----------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `name`              | string            | admin (create)        | nome exibido no header do álbum                                                                                   |
| `inviteSlug`        | string            | admin (create)        | slug completo (base + sufixo aleatório) — **imutável, precisa ser único** (hoje não garantido — ver R2/Q1)        |
| `eventDate`         | timestamp \| null | admin (create/update) | data do evento para o header (E6) — opcional (Q8)                                                                 |
| `photoCount`        | int               | **Function**          | nº de fotos `ready` (incrementa na transição →ready; reprocesso não conta duas vezes — idempotente por transição) |
| `photographerCount` | int               | **Function**          | nº de fotógrafos distintos com ≥1 foto `ready` (mecânica em Q5)                                                   |
| `createdAt`         | timestamp         | admin (create)        | `serverTimestamp()` (não exigido pela rule em events — R7)                                                        |
| `createdBy`         | string            | admin (create)        | uid do admin que criou (auditoria)                                                                                |

Acesso (rules, linhas 23–24): **read** para membro do evento ou admin; **create/update/delete** só admin. Os contadores são escritos pela Function via Admin SDK; tecnicamente o cliente admin também poderia escrevê-los (confiança total no admin, sem validação de campos em events — R7).

### 3.2 `events/{eventId}/members/{uid}`

A entrada do convidado. Doc id = `uid` do Auth (anônimo ou Google — para as rules, anônimo logado é um convidado normal).

| Campo           | Tipo                      | Quem escreve       | Descrição                                                                             |
| --------------- | ------------------------- | ------------------ | ------------------------------------------------------------------------------------- |
| `slug`          | string                    | convidado (create) | slug usado para entrar — **exigido pela rule** (deve bater com `inviteSlug`)          |
| `name`          | string                    | convidado (create) | nome de exibição informado na entrada (obrigatório para anônimos; gravar sempre — Q8) |
| `joinedAt`      | timestamp                 | convidado (create) | recomendado `serverTimestamp()` (não exigido pela rule — R7)                          |
| `provider`      | `'google' \| 'anonymous'` | convidado (create) | opcional, só telemetria/debug (Q8)                                                    |
| `hasReadyPhoto` | bool                      | **Function**       | flag idempotente usada no cálculo de `photographerCount` (Q5)                         |

Acesso (rules, linhas 28–32):

- **read**: o próprio uid, qualquer membro do evento, ou admin.
- **create**: o próprio uid, logado, com `slug == get(events/{eventId}).inviteSlug`. O `get()` roda **dentro** da rule — o cliente não precisa de permissão de leitura no evento para entrar.
- **update/delete**: só admin (membro não sai do evento no V1).

Comportamentos esperados: re-entrar com o mesmo uid → create falha (doc já existe) → o cliente faz um get e trata como sucesso. Sessão anônima perdida → novo uid → novo member doc; as fotos antigas continuam atribuídas ao uid antigo, mas o `authorName` delas permanece intacto (princípio 4).

### 3.3 `photos/{photoId}`

Uma foto por doc. Criado pelo cliente **antes** do upload do arquivo (status `uploading`); a Function completa os campos de derivados e o status.

| Campo              | Tipo                                 | Quem escreve                                                                         | Descrição                                                                                                                                                            |
| ------------------ | ------------------------------------ | ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uid`              | string                               | autor (create)                                                                       | deve ser `== auth.uid` (rule)                                                                                                                                        |
| `authorName`       | string                               | autor (create)                                                                       | nome congelado no upload (rule exige string)                                                                                                                         |
| `eventId`          | string                               | autor (create)                                                                       | membership checado na rule via `isMember(eventId)`                                                                                                                   |
| `status`           | `'uploading' \| 'ready' \| 'failed'` | autor cria sempre `'uploading'` (fixo em rule); **Function** faz todas as transições | ciclo de vida abaixo                                                                                                                                                 |
| `presetId`         | string                               | autor (create)                                                                       | preset escolhido na captura (default `'normal'`); validado pela Function — a rule **não** exige hoje (R4)                                                            |
| `createdAt`        | timestamp                            | autor (create)                                                                       | `serverTimestamp()`, `== request.time` (rule)                                                                                                                        |
| `source`           | `'gallery' \| 'camera'`              | autor (create)                                                                       | **opcional — decidir na Q2**                                                                                                                                         |
| `originalPath`     | string                               | autor (create)                                                                       | `originals/{eventId}/{uid}/{photoId}.{ext}` — a extensão varia, então vale guardar; facilita listagem admin/export sem listar o Storage (não exigido pela rule — R4) |
| `thumbPath`        | string                               | **Function** (ao ficar ready)                                                        | `derived/{eventId}/{photoId}/thumb-400.webp`                                                                                                                         |
| `feedPath`         | string                               | **Function** (ao ficar ready)                                                        | `derived/{eventId}/{photoId}/feed-2048.webp` (neutro, q85)                                                                                                           |
| `filteredPath`     | string                               | **Function** (ao ficar ready)                                                        | `derived/{eventId}/{photoId}/{presetId}-2048.webp` (preset no nome: trocar filtro = path novo = URL nova)                                                            |
| `width` / `height` | int                                  | **Function**                                                                         | dimensões do original — grid sem layout shift (Q8)                                                                                                                   |
| `processedAt`      | timestamp                            | **Function**                                                                         | quando ficou `ready` (debug/auditoria)                                                                                                                               |
| `failureReason`    | string                               | **Function**                                                                         | por que falhou (quando `failed`)                                                                                                                                     |

Qual derivado o feed/fullscreen exibe (neutro vs. filtrado) é decisão de UI da E6 — o modelo registra todos os paths.

Ciclo de vida do `status`:

| De        | Para      | Quem                | Gatilho                                                         |
| --------- | --------- | ------------------- | --------------------------------------------------------------- |
| —         | uploading | autor               | create do doc, antes do upload do arquivo                       |
| uploading | ready     | Function            | derivados gravados com sucesso                                  |
| uploading | failed    | Function            | erro no processamento (decode, render, write)                   |
| uploading | failed    | scheduled function  | órfão parado há >48h                                            |
| failed    | ready     | Function (callable) | admin reprocessa (`reprocessPhoto`)                             |
| ready     | ready     | Function (callable) | troca de filtro: nova render, paths novos, status não muda (Q3) |

Acesso (rules, linhas 36–55):

- **read**: admin, ou membro do `eventId` **da foto** (o feed filtra por `eventId` na query — rules não são filtro).
- **create**: logado + membro do evento + `uid` próprio + `status == 'uploading'` + `authorName is string` + `createdAt == request.time`. Campos extras não são validados (R4).
- **update**: admin, ou o autor mudando **apenas** `presetId` (caminho duplicado/arriscado — R3).
- **delete**: só admin (sem cascata no Storage — R6).

Exemplo de doc `ready`:

```json
{
  "uid": "aBc123anonymous",
  "authorName": "Tia Márcia",
  "eventId": "meu-casamento-k3x9",
  "status": "ready",
  "presetId": "dourado",
  "source": "camera",
  "createdAt": "2027-01-08T22:41:03Z",
  "originalPath": "originals/meu-casamento-k3x9/aBc123anonymous/9f0c….heic",
  "thumbPath": "derived/meu-casamento-k3x9/9f0c…/thumb-400.webp",
  "feedPath": "derived/meu-casamento-k3x9/9f0c…/feed-2048.webp",
  "filteredPath": "derived/meu-casamento-k3x9/9f0c…/dourado-2048.webp",
  "width": 4032,
  "height": 3024,
  "processedAt": "2027-01-08T22:41:19Z"
}
```

### 3.4 `config/{docId}`

Config operacional, uso futuro, **só admin** (rules linhas 57–61). Exemplos planejados:

| Doc                     | Campos              | Uso                                                                     |
| ----------------------- | ------------------- | ----------------------------------------------------------------------- |
| `config/reserved-slugs` | `{ values: [...] }` | cliente admin consulta ao gerar slug (evitar palavras feias/reservadas) |

Presets **não** moram no banco: são código (CSS ≡ sharp, E7) — em DB seria porta para divergência entre preview e render.

## 4. Storage (layout de arquivos)

| Prefixo                                  | Exemplo de path                          | Quem cria                                      | Quem lê                                    | Update/Delete via SDK                            |
| ---------------------------------------- | ---------------------------------------- | ---------------------------------------------- | ------------------------------------------ | ------------------------------------------------ |
| `originals/{eventId}/{uid}/{fileName}`   | `originals/e1/u1/{photoId}.heic`         | autor (membro), create-only, ≤25 MB, `image/*` | o próprio autor (dono do prefixo) ou admin | **nunca** (rules `false` — R9)                   |
| `derived/{eventId}/{photoId}/{fileName}` | `derived/e1/{photoId}/dourado-2048.webp` | **Function** (Admin SDK)                       | membros do evento ou admin                 | **nunca** via rules                              |
| `export/{eventId}/…`                     | (pós-evento, E8+)                        | Function                                       | admin                                      | rules ainda bloqueiam — definir quando construir |

Notas:

- **Derivados** (sempre renderizados do original, uma única vez, EXIF rotacionado, GPS/metadados removidos): `thumb-400.webp` (grid), `feed-2048.webp` q85 (feed/fullscreen), `{presetId}-2048.webp` (filtrado). HEIC original fica intacto; decodificação via libheif na Function.
- **Preset no nome do arquivo**: trocar filtro gera um path/URL novo — o cache do browser nunca serve o render antigo.
- **Retry do upload**: create-only + leitura pelo dono permitem o fluxo "checa se o objeto já existe (getMetadata) e, se sim, trata como concluído" sem nunca sobrescrever.
- **Download URLs (token) não passam pelas rules — trade-off aceito (decisão dez/2026, ver Q6)**: `getDownloadURL()` devolve URL com token de acesso — **quem tiver a URL lê o objeto**, membro ou não, mesmo que as rules mudem depois. As rules protegem o acesso via SDK (upload/download/`getBytes`) e a listagem — **não** as URLs tokenizadas. O token é longo e imprevisível (mesmo nível de sigilo do invite link) e pode ser rotacionado via Admin SDK se um dia precisar. Tokens existem para **todos** os objetos, inclusive originals — nunca expor/servir URL de original. `getBytes()`/`getBlob()` (SDK ≥ 9.5) são a alternativa validada pelas rules (exige CORS no bucket, abre mão do cache HTTP) — plano B documentado.
- Catch-all: qualquer path fora desses prefixos é negado (`storage.rules` linhas 39–41).

## 5. Acesso por papel × rules

Papéis: **visitante** (não autenticado) · **convidado não-membro** (logado, ainda não entrou no evento) · **membro** (tem `members/{uid}` no evento; "autor" é o membro dono da foto) · **admin** (custom claim `admin`, setado pelo trigger `onUserCreate` contra `ADMIN_EMAILS`) · **Function** (Admin SDK — ignora todas as rules, usada para status, derivados, contadores e callable `reprocessPhoto`).

### 5.1 Matriz por recurso

| Recurso            | Visitante | Não-membro                        | Membro                                                                   | Admin                                |
| ------------------ | --------- | --------------------------------- | ------------------------------------------------------------------------ | ------------------------------------ |
| `events/{eventId}` | —         | — (só via resolução do link — Q1) | leitura (header/stats)                                                   | tudo                                 |
| `…/members/{uid}`  | —         | criar o **próprio** (slug válido) | leitura (todos os members do evento)                                     | update/delete                        |
| `photos/{photoId}` | —         | —                                 | leitura; create próprio (`uploading`); update próprio só `presetId` (R3) | leitura + update/delete              |
| `config/*`         | —         | —                                 | —                                                                        | tudo                                 |
| `originals/…`      | —         | —                                 | create próprio (create-only, ≤25 MB, `image/*`); leitura dos próprios    | leitura de todos (sem update/delete) |
| `derived/…`        | —         | —                                 | leitura                                                                  | leitura                              |

### 5.2 Regra por regra — `firestore.rules`

| Linhas | Regra (resumo)                                                                                      | Quem ganha       | Efeito no produto                                       |
| ------ | --------------------------------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------- |
| 23     | `events read: isMember(eventId) \|\| isAdmin()`                                                     | membro, admin    | header do álbum, stats em tempo real, listagem `/admin` |
| 24     | `events create, update, delete: isAdmin()`                                                          | admin            | criar evento (E2)                                       |
| 28     | `members read: uid próprio \|\| isMember(eventId) \|\| isAdmin()`                                   | membro, admin    | ver quem já entrou (UI admin/futuro)                    |
| 29–31  | `members create: uid próprio && slug == get(event).inviteSlug`                                      | convidado logado | **auto-entrada**: o link é a credencial (E3)            |
| 32     | `members update, delete: isAdmin()`                                                                 | admin            | membro não sai sozinho no V1                            |
| 37–38  | `photos read: isAdmin() \|\| isMember(resource.data.eventId)`                                       | membro, admin    | feed (query filtra `eventId` — rules não são filtro)    |
| 41–46  | `photos create: membro + uid próprio + status 'uploading' + authorName + createdAt == request.time` | membro           | fila de upload (E4)                                     |
| 49–52  | `photos update: admin \|\| autor com hasOnly(['presetId'])`                                         | autor, admin     | troca de filtro — caminho duplicado (R3)                |
| 54     | `photos delete: isAdmin()`                                                                          | admin            | exceção, sem cascata (R6)                               |
| 58–60  | `config read/write: isAdmin()`                                                                      | admin            | slugs reservados etc.                                   |

### 5.3 Regra por regra — `storage.rules`

| Linhas | Regra (resumo)                                                         | Quem ganha      | Efeito no produto                                              |
| ------ | ---------------------------------------------------------------------- | --------------- | -------------------------------------------------------------- |
| 24     | `originals read: isAdmin() \|\| uid do path == auth.uid`               | autor, admin    | retry-exists e download do próprio original                    |
| 25–28  | `originals create: isMember(eventId) + uid do path + <25 MB + image/*` | membro          | upload direto do cliente (E4); guardrails técnicos §4          |
| 29     | `originals update, delete: if false`                                   | ninguém via SDK | imutabilidade do original (cleanup só via console/gcloud — R9) |
| 34     | `derived read: isAdmin() \|\| isMember(eventId)`                       | membro, admin   | grid/feed/fullscreen (Q6: token URLs, decidido)                |
| 35     | `derived write: if false`                                              | —               | só a Function (Admin SDK) escreve derivados                    |
| 39–41  | catch-all `read, write: if false`                                      | —               | bloqueia `export/` e qualquer outro path                       |

### 5.4 Limites e custo das lookups nas rules (verificado na doc oficial, dez/2026)

- `get()`/`exists()` nas rules **executam leituras cobradas** (mesmo se a request for negada) e têm limite por avaliação: **10** acessos para request de doc único ou query, **20** para multi-doc/transações/batches; chamadas atendidas do cache **não contam**. Nossas rules fazem **1–2 lookups por avaliação** (membership via `exists()`/`get()`) — folga enorme.
- No feed, cada doc avalia `isMember(resource.data.eventId)` → `exists()` no **mesmo** member doc (mesmo uid + eventId para todas as fotos da query) → cacheado após a primeira → a query passa com folga. **Alerta para o futuro**: uma rule que faça lookup de caminho **diferente por doc** derruba a query no limite de 10/20.
- Rules do Storage acessam no máximo **2 docs do Firestore por avaliação** — as nossas usam 1 (`firestore.exists(members/…)`) ✓.
- Custo: cada re-avaliação de listener (`onSnapshot`) refaz o `exists()` → leitura cobrada por snapshot por cliente. Com ~15 convidados, ordens de grandeza abaixo do free tier (50k leituras/dia); monitorar nos betas.

### 5.5 Fluxo de entrada (E3) e fluxo do upload (E4)

```mermaid
flowchart LR
  L["Link /e/{slug}"] --> RS["Resolver slug → eventId<br/>(Q1: callable ou id = slug)"]
  RS --> S["Sign-in: Google ou anônimo + nome"]
  S --> M["create events/{eventId}/members/{uid}<br/>rule: slug == inviteSlug"]
  M --> F["Feed: onSnapshot photos (eventId + ready + createdAt desc)"]
```

```mermaid
flowchart LR
  C["photoId UUID + fila IndexedDB + preset"] --> D["create photos/{photoId} (uploading)"]
  D --> U["upload original (create-only, ≤25 MB)"]
  U --> N["Function sharp: EXIF, strip GPS, HEIC decode"]
  N --> P["derived/ thumb-400 · feed-2048 · {preset}-2048"]
  P --> R["status ready + paths + contadores do evento"]
  R --> O["Feed de todos atualiza em tempo real"]
```

## 6. Índices

### Existe hoje (`firestore.indexes.json`)

| collectionGroup | scope      | campos                                          |
| --------------- | ---------- | ----------------------------------------------- |
| `photos`        | COLLECTION | `eventId` ASC · `status` ASC · `createdAt` DESC |

### Queries do produto × índice necessário

| Query                                                                                           | Índice                              | Status                                                         |
| ----------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------- |
| Feed: `eventId == X && status == 'ready'` orderBy `createdAt desc` (tempo real, E4/E6)          | (eventId, status, createdAt)        | ✅ coberto pelo existente                                      |
| Admin: todas as fotos de um evento — `eventId == X && status in ['ready','failed','uploading']` | (eventId, status, createdAt)        | ✅ coberto (`in` expande em igualdades sobre o mesmo composto) |
| Minhas fotos/pendentes: `eventId == X && uid == Y` orderBy `createdAt desc` (2º listener — Q4)  | (eventId, uid, createdAt)           | ❌ novo, se a Q4 adotar o listener                             |
| Criação de evento: checar duplicidade de `inviteSlug` (query por igualdade em campo único)      | single-field (automático)           | ✅ sem composite                                               |
| Listar members de um evento (subcollection de doc)                                              | —                                   | ✅ não precisa                                                 |
| Function: "já existe foto ready deste uid?" (Q5)                                                | evitável com a flag `hasReadyPhoto` | — (recomendado não precisar)                                   |

Política: índices sempre versionados no repo e deployados pelo CI; nunca criados no console. Se o Firestore sugerir um link de índice em runtime, é bug de modelagem — abrir PR adicionando ao `firestore.indexes.json`.

## 7. Revisão das rules — achados (baseline v1)

- **R1 🔴 Resolução slug → eventId não existe nas rules.** `events` só é legível por membro/admin; um convidado logado **não consegue descobrir** qual `eventId` corresponde ao slug do link (query em events é negada — rules não são filtro), mas o create de member precisa do `eventId` no caminho. **Bloqueia a E3** como escrita. Soluções e trade-offs na Q1.
- **R2 🔴 Unicidade do `inviteSlug` não é garantida.** Firestore não tem unique constraint em campos; dois eventos com o mesmo slug tornam o link ambíguo. Hoje depende do cliente admin checar (query por `inviteSlug`) antes do create. Se a Q1 decidir id = slug, a unicidade vira garantia estrutural (doc id é único por construção).
- **R3 🟡 Update de `presetId` pelo autor duplica o caminho oficial e pode desincronizar.** A troca de filtro "de verdade" é a callable `reprocessPhoto(photoId, presetId?)` (Admin SDK: doc + re-render + paths, atômico). O update direto muda o `presetId` **sem** disparar render → o doc diz preset X enquanto os arquivos derivados ainda são do preset Y. Recomendo remover o update do autor (ou restringir a `status == 'uploading'`, antes da primeira render) e concentrar tudo na callable (E7).
- **R4 🟡 Create de photos não exige `presetId` nem limita campos.** Sem `hasOnly([...])` o cliente pode anexar campos arbitrários — aceitável no V1 (grupo pequeno, §1), mas endurecer quando os campos congelarem (E4/E5): exigir `presetId is string` + `hasOnly` da lista final (lembrar de `source`, Q2).
- **R5 🟢 `resource.data != null` redundante** na leitura de photos (doc existente sempre tem data; doc inexistente nem chega a avaliar). Cosmético, remover na próxima edição das rules.
- **R6 🟡 Delete de photos/events sem cascata.** Apagar o doc não apaga `originals/`/`derived/` (órfãos no Storage). V1: não deletar evento; delete de photo pelo admin é exceção (cleanup manual via gcloud ou Function futura). Alternativa soft-delete na Q7.
- **R7 🟢 Events/members sem validação de campos no create** (slug à parte). Admin e convidados são confiados (§1); registrar e endurecer só se valer a pena.
- **R8 🟢 Originals: nome de arquivo livre.** O create exige só ≤25 MB + `image/*`; não amarra `{photoId}.{ext}` nem checa o doc da foto (as rules não extraem o photoId do nome com facilidade). Risco aceito — os caps técnicos protegem a fatura.
- **R9 🟡 Admin não faz update/delete de originals pelas rules** (`if false` é para todos). Intencional (imutabilidade), mas significa que limpeza/recuperação é via console/gcloud com IAM — registrar no runbook (`docs/infra.md`).

## 8. Questões em aberto e decisões registradas

1. **Resolução do link (bloqueia E3 — R1/R2).** Opções: **(a)** callable `resolveInvite(slug)` → `{eventId, name}` via Admin SDK — rules intactas, `eventId` opaco, +1 roundtrip, e dá base para preview do evento antes do sign-in; **(b)** **`eventId` = slug completo** — zero callables, unicidade do slug garantida por construção (R2), mesmo nível de sigilo (o slug já é a credencial e já está na URL), custo: ids longos e a rule de members simplificaria para comparar com o próprio `eventId`. **Recomendo (b) pela simplicidade** (uma peça a menos, unicidade estrutural), com (a) como fallback se o preview pré-login importar.
2. **Campo `source` (`gallery` \| `camera`)?** Custo ~zero (uma string no create), valor: telemetria dos betas (qual fluxo domina?) e debug. **Recomendo gravar desde a E4** e incluir no `hasOnly` de R4.
3. **Reprocesso precisa de status intermediário (`processing`)?** Recomendo **não** no V1: `failed → ready` direto, e troca de filtro com status `ready` + paths trocados atomicamente (o listener reage aos paths novos). Reavaliar se o beta mostrar confusão de UI.
4. **Pendentes do autor: 2º listener ou só fila local?** O listener `eventId + uid` sobrevive a reload/evicção do IndexedDB e ainda serve "Meu rolo" completo (além das páginas já carregadas do feed). Custa o índice (eventId, uid, createdAt). **Recomendo o 2º listener.**
5. **`photographerCount`: flag no member ou query por uid?** Flag `hasReadyPhoto` escrita pela Function = 1 write idempotente, sem query/índice; query "existe ready deste uid?" custa índice (eventId, uid, status) + leitura por foto. **Recomendo a flag.**
6. **Imagens do feed: token URLs ou `getBytes`? — DECIDIDO (dez/2026, coordenação): trade-off aceito.** Derivados são servidos por token URLs (`getDownloadURL`): cache HTTP bom e zero infra extra; em troca, quem tem a URL lê o objeto — as rules não alcançam URLs tokenizadas (protegem acesso via SDK e listagem, §4). Aceitável porque o evento é entre amigos, o token é longo e imprevisível (mesmo nível de sigilo do invite link) e é **rotacionável via Admin SDK** se um dia precisar. **URLs de originals nunca são expostas/servidas.** `getBytes()` + CORS no bucket fica registrado como plano B; validar cache/perf nos betas.
7. **Deleção/moderação.** V1 não tem fluxos de moderação (§1). Delete de photo pelo admin: hard delete + órfãos aceitos (R6), ou flag `hidden` (reversível, "nenhuma foto perdida")? **Recomendo flag apenas se o beta pedir.**
8. **Campos opcionais a confirmar** antes do `hasOnly` (R4): (i) `width`/`height` no photo doc — **recomendo** (grid sem layout shift); (ii) member: `name` (**recomendo gravar sempre** — admin vê quem entrou), `joinedAt` (recomendo), `provider` (opcional); (iii) `eventDate` no event (header E6 — recomendado, nullable).

## 9. Convenções (referência rápida)

| Convenção        | Valor                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| IDs              | `photoId` UUID v4 no cliente; `eventId` auto-id **ou** slug (Q1); doc id de member = `uid`                                             |
| Timestamps       | sempre `FieldValue.serverTimestamp()` (a rule de create exige `createdAt == request.time`)                                             |
| Nomes de campo   | lowerCamelCase; enums como strings minúsculas (`'uploading'`, `'gallery'`, `'anonymous'`)                                              |
| Paths no Storage | `originals/{eventId}/{uid}/{photoId}.{ext}` · `derived/{eventId}/{photoId}/thumb-400.webp \| feed-2048.webp \| {presetId}-2048.webp`   |
| Manutenção       | este doc é atualizado **no mesmo PR** de qualquer feature que toque campos/índices/rules (ritual §7); rules e índices só via repo + CI |
