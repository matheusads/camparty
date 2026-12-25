# Modelo de dados — referência (E1a)

> Fonte da verdade do **Firestore + Cloud Storage** do Camparty. Baseline **v2** (dez/2026), derivado do `AGENTS.md` §4 e das rules versionadas: `firestore.rules` **v3** (E2b — única mudança vs. v2: `events` `list` agora é `isAdmin()` para a UI `/admin`; commit v2 original `c03ca17`, já deployada no staging; a v3 sobe via CI no merge) e `storage.rules` + `firestore.indexes.json` (v1, inalterados) — os números de linha citados referem-se a esses arquivos. As decisões do mantenedor (dez/2026) aparecem marcadas **DECIDIDO / APROVADO / ADIADO** no texto. Toda feature que criar/alterar **campo, índice ou rule atualiza este doc no mesmo PR** (ritual §7 do AGENTS.md); nada é criado direto no console.

## 1. Princípios do modelo

1. **O original é sagrado** — subido uma única vez, create-only nas rules (nunca overwrite/delete); todo derivado é cópia reconstruível a partir dele, renderizada uma única vez, sem re-compressão intermediária.
2. **O link é a credencial** — o **`eventId` É o slug completo** (decidido, Q1-b): base escolhida pelo admin + sufixo aleatório curto, ex. `meu-casamento-k3x9`, usado como doc id e na URL `https://<pid>.web.app/e/{slug}`. Quem tem o id lê o evento (`get` por id é público; `list` só admin desde a v3/E2b — UI `/admin` — convidados não enumeram). A entrada cria `members/{uid}`, validada por rules que comparam o slug informado com o próprio `eventId`.
3. **Estados e contadores só via Functions** — transições de `status`, paths dos derivados e contadores do evento são escritos apenas pela Cloud Function (Admin SDK ignora rules). O cliente **nunca** escreve status.
4. **`authorName` congela no upload** — a sessão anônima pode morrer (ITP/evicção), então o nome do autor é gravado no doc da foto no momento do create, nunca via lookup de usuário.
5. **IDs gerados pelo cliente** — `photoId` é UUID v4 criado no dispositivo (permite criar o doc antes do arquivo e retry idempotente). `eventId` é o slug completo, gerado na criação do evento (decidido, Q1-b — [§8](#8-questões-em-aberto-e-decisões-registradas)).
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
| `events/{eventId}` (= slug)            | o evento (casamento/festa) e seus contadores — **doc id é o slug completo** (Q1-b)                                             | doc           |
| `events/{eventId}/members/{uid}`       | entrada do convidado (a "credencial" consumada)                                                                                | subcollection |
| `photos/{photoId}`                     | uma foto por doc, **collection raiz** (não subcollection de evento: um único índice composto serve o feed de todos os eventos) | collection    |
| `config/{docId}`                       | config operacional (ex.: slugs reservados)                                                                                     | collection    |
| `originals/…`, `derived/…`, `export/…` | arquivos no Storage (§4)                                                                                                       | prefixos      |

## 3. Collections

### 3.1 `events/{eventId}`

Criado pelo cliente do admin (custom claim `admin`, §5). **Doc id = slug completo** (decidido, Q1-b): o `eventId` é o próprio `meu-casamento-k3x9` da URL — o link resolve direto no doc, sem tradução. Legível por `get` por **qualquer um** que tenha o id (inclusive sem sign-in — serve de preview e validação do link na E3); `list` é só admin (UI `/admin`, E2b — rules v3), convidados não enumeram. Membros ouvem os contadores em tempo real; admin lista em `/admin`.

| Campo               | Tipo              | Quem escreve          | Descrição                                                                                                                                                                                             |
| ------------------- | ----------------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`              | string            | admin (create)        | nome exibido no header do álbum                                                                                                                                                                       |
| `description`       | string (opcional) | admin (create/update) | bio exibida no header do álbum no lugar do subtítulo padrão — a UI normaliza (trim/quebras simples), limita a 280 caracteres e omite/remove quando vazia; eventos antigos sem o campo usam o fallback |
| `deletedAt`         | timestamp \| null | admin (update)        | soft delete: presente = festa excluída (entrada e listagem admin a tratam como inexistente/oculta); o doc, as fotos e o slug são preservados — o link nunca é reciclado                               |
| `inviteSlug`        | string            | admin (create)        | slug completo — **imutável e único por construção**: a rule de create exige `inviteSlug == eventId` (igual ao id do doc; espelho explícito p/ legibilidade)                                           |
| `eventDate`         | timestamp \| null | admin (create/update) | data do evento para o header (E6) — opcional (Q8)                                                                                                                                                     |
| `photoCount`        | int               | **Function**          | nº de fotos `ready` (incrementa na transição →ready; reprocesso não conta duas vezes — idempotente por transição)                                                                                     |
| `photographerCount` | int               | **Function**          | nº de fotógrafos distintos com ≥1 foto `ready` (mecânica em Q5)                                                                                                                                       |
| `createdAt`         | timestamp         | admin (create)        | `serverTimestamp()` (não exigido pela rule em events — R7)                                                                                                                                            |
| `createdBy`         | string            | admin (create)        | uid do admin que criou (auditoria)                                                                                                                                                                    |

Acesso (rules v3, linhas 26–31): **get** por id para qualquer um que saiba o slug (`allow get: if true` — o id imprevisível é a credencial; expõe nome/data/contadores, sem dado sensível); **list só admin** (`allow list: if isAdmin()`, E2b — alimenta a listagem da UI `/admin`; convidados seguem sem enumeração); **create** só admin, exigindo `inviteSlug == eventId` e `name is string` (o create do admin semeia `photoCount`/`photographerCount` em 0 — a Function é a escritora autoritária daí em diante); a `description` é opcional — a UI só a envia quando preenchida (string normalizada, ≤280 caracteres) e leitores tratam ausência/não-string como `null`, com o header usando o subtítulo padrão; **update/delete** só admin (a exclusão do painel é soft delete via `deletedAt`, sem apagar o doc); Os contadores são escritos pela Function via Admin SDK; tecnicamente o cliente admin também poderia escrevê-los (confiança total no admin — R7).

### 3.2 `events/{eventId}/members/{uid}`

A entrada do convidado. Doc id = `uid` do Auth (anônimo ou Google — para as rules, anônimo logado é um convidado normal).

| Campo           | Tipo                      | Quem escreve       | Descrição                                                                                                                           |
| --------------- | ------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------- |
| `slug`          | string                    | convidado (create) | slug usado para entrar — **exigido pela rule**: deve ser igual ao próprio `eventId` (= slug do link)                                |
| `name`          | string                    | convidado (create) | nome de exibição informado na entrada (obrigatório para anônimos; gravar sempre — Q8)                                               |
| `joinedAt`      | timestamp                 | convidado (create) | recomendado `serverTimestamp()` (não exigido pela rule — R7)                                                                        |
| `provider`      | `'google' \| 'anonymous'` | convidado (create) | opcional, só telemetria/debug (Q8)                                                                                                  |
| `hasReadyPhoto` | bool                      | **Function**       | proposta para o cálculo de `photographerCount` (Q5) — tende a ser substituída pelo doc per-uid `readyCount` da E5; decidir no merge |

Acesso (rules v2, linhas 35–39):

- **read**: o próprio uid, qualquer membro do evento, ou admin.
- **create**: o próprio uid, logado, com `slug == eventId` — comparação **direta com o id do caminho**, sem `get()` na rule (v2, Q1-b: zero lookups, longe dos limites 10/20 do §5.4). A igualdade com `inviteSlug` vem em cascata da rule de create de events.
- **update/delete**: só admin (membro não sai do evento no V1).

Comportamentos esperados: re-entrar com o mesmo uid → create falha (doc já existe) → o cliente faz um get e trata como sucesso. Sessão anônima perdida → novo uid → novo member doc; as fotos antigas continuam atribuídas ao uid antigo, mas o `authorName` delas permanece intacto (princípio 4). Nota: a rule de create **não checa existência do evento** (de propósito, zero lookups) — o fluxo do cliente valida o link antes com o `get` público; um member eventual sob evento inexistente é inócuo (R10), porque a trigger de upload da E5 faz `get` do evento e da membership **antes de qualquer render** — upload sob evento inexistente vira `failed` sem decodificar nada.

### 3.3 `photos/{photoId}`

Uma foto por doc. Criado pelo cliente **antes** do upload do arquivo (status `uploading`); a Function completa os campos de derivados e o status.

| Campo              | Tipo                                                 | Quem escreve                                                                         | Descrição                                                                                                                                                                                                                                                                                                                                                                      |
| ------------------ | ---------------------------------------------------- | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `uid`              | string                                               | autor (create)                                                                       | deve ser `== auth.uid` (rule)                                                                                                                                                                                                                                                                                                                                                  |
| `authorName`       | string                                               | autor (create)                                                                       | nome congelado no upload (rule exige string)                                                                                                                                                                                                                                                                                                                                   |
| `eventId`          | string                                               | autor (create)                                                                       | membership checado na rule via `isMember(eventId)`                                                                                                                                                                                                                                                                                                                             |
| `status`           | `'uploading' \| 'processing' \| 'ready' \| 'failed'` | autor cria sempre `'uploading'` (fixo em rule); **Function** faz todas as transições | ciclo de vida abaixo (Q3: `processing` é o lock anti-duplicação da trigger)                                                                                                                                                                                                                                                                                                    |
| `presetId`         | string                                               | autor (create)                                                                       | preset escolhido na captura (default `'normal'`) — **exigido pela rule** (`is string`) desde a v2 (R4)                                                                                                                                                                                                                                                                         |
| `createdAt`        | timestamp                                            | autor (create)                                                                       | `serverTimestamp()`, `== request.time` (rule)                                                                                                                                                                                                                                                                                                                                  |
| `source`           | `'gallery' \| 'camera'`                              | autor (create)                                                                       | origem da foto — **exigido pela rule** (`in ['gallery','camera']`); decidido na Q2: gravar desde a E4                                                                                                                                                                                                                                                                          |
| `originalPath`     | string                                               | autor (create)                                                                       | `originals/{eventId}/{uid}/{photoId}.{ext}` — a extensão varia, então vale guardar; facilita listagem admin/export — **parte do contrato congelado** da rule (R4)                                                                                                                                                                                                              |
| `derivatives`      | `{ thumb, feed, filtered? }`                         | **Function** (ao ficar ready)                                                        | paths dos derivados (§4): `derived/{eventId}/{photoId}/thumb.webp` (grid, 400px no lado maior), `feed.webp` (feed/fullscreen, 2048px q85) e `{presetId}__feed.webp` (filtrado, 2048px q85 — só quando preset ≠ `normal`; preset no nome: trocar filtro = path novo = URL nova). Contrato do feed (E5): fullscreen exibe `filtered ?? feed`; o grid usa `thumb` + CSS do preset |
| `width` / `height` | int                                                  | — (não gravado na E5)                                                                | dimensões do original para grid sem layout shift — **pendente (Q8)**: a E5 não grava; decidir antes de depender                                                                                                                                                                                                                                                                |
| `processedAt`      | timestamp                                            | **Function**                                                                         | quando ficou `ready` (debug/auditoria)                                                                                                                                                                                                                                                                                                                                         |
| `processingAt`     | timestamp                                            | **Function** (lock)                                                                  | quando a trigger assumiu o render (`processing`) — auditoria do lock anti-duplicação (Q3)                                                                                                                                                                                                                                                                                      |
| `error`            | string                                               | **Function**                                                                         | por que falhou (quando `failed`; truncado em 500 chars — inclui os erros das guardas pré-render)                                                                                                                                                                                                                                                                               |

Qual derivado o feed exibe é contrato da E5 (o código manda): fullscreen usa `filtered ?? feed`; o grid usa `thumb` + CSS do preset (preview ≡ render). Os campos escritos pela Function (`derivatives`, `processingAt`, `processedAt`, `failedAt`, `error` — e `presetId` normalizado quando o valor original era inválido) ficam **fora** do `hasOnly` do create — entram no doc depois, via Admin SDK. `width`/`height` não são gravados na E5 (Q8 pendente).

Ciclo de vida do `status`:

| De                      | Para       | Quem                | Gatilho                                                                                                                                                                                                             |
| ----------------------- | ---------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| —                       | uploading  | autor               | create do doc, antes do upload do arquivo                                                                                                                                                                           |
| uploading ou failed     | processing | Function            | **lock anti-duplicação** (transação, review E5): invocações concorrentes do finalize passam juntas pela checagem de status — só uma ganha e paga o download/render; quem encontra `ready`/`processing` retorna cedo |
| processing              | ready      | Function            | derivados gravados com sucesso                                                                                                                                                                                      |
| processing              | failed     | Function            | erro no processamento (decode, render, write)                                                                                                                                                                       |
| uploading               | failed     | Function            | rejeição pré-render: doc×caminho divergente, evento/membership inexistente (review E5)                                                                                                                              |
| uploading ou processing | failed     | scheduled function  | órfão parado há >48h (`processing` = holder do lock morto sem catch — timeout/OOM kill)                                                                                                                             |
| failed                  | ready      | Function (callable) | admin ou autor (própria foto) reprocessa via `reprocessPhoto` (E7b: botão na UI)                                                                                                                                    |
| ready                   | ready      | Function (callable) | troca de filtro (autor/admin via `reprocessPhoto`): nova render, paths novos, status não muda (Q3)                                                                                                                  |

`ready` é terminal na trigger: uma invocação duplicada que falhe depois de outra ter concluído **não** reverte o status — a transição para `failed` é transacional e condicional ao status atual, e o render só começa sob o lock `processing` (review E5).

Acesso (rules v2, linhas 43–68):

- **read**: admin, ou membro do `eventId` **da foto** (o feed filtra por `eventId` na query — rules não são filtro).
- **create** (linhas 47–64): logado + membro do evento + `uid` próprio + `status == 'uploading'` + `presetId is string` + `originalPath is string` (review E5) + `authorName is string` + `source in ['gallery','camera']` + `createdAt == request.time` + **`keys().hasOnly([uid, authorName, eventId, status, presetId, createdAt, source, originalPath])`** — contrato congelado (R4): campo novo no create = rule + este doc no mesmo PR. A coerência profunda de `originalPath` com `eventId`/`uid`/`photoId` (o caminho tem que ser o do objeto mesmo) fica na trigger, que valida o binding doc×caminho antes de renderizar (review E5).
- **update**: **admin-only** (v2, R3) — troca de filtro/reprocesso é **exclusivamente via callable** `reprocessPhoto(photoId, presetId?)` (Admin SDK: presetId + re-render + paths, atômico); o cliente nunca edita photos.
- **delete**: admin-only; cascata no Storage adiada pós-V1 (R6).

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
  "derivatives": {
    "thumb": "derived/meu-casamento-k3x9/9f0c…/thumb.webp",
    "feed": "derived/meu-casamento-k3x9/9f0c…/feed.webp",
    "filtered": "derived/meu-casamento-k3x9/9f0c…/dourado__feed.webp"
  },
  "processedAt": "2027-01-08T22:41:19Z"
}
```

### 3.4 `config/{docId}`

Config operacional, uso futuro, **só admin** (rules v2, linha 72). Exemplos planejados:

| Doc                     | Campos              | Uso                                                                     |
| ----------------------- | ------------------- | ----------------------------------------------------------------------- |
| `config/reserved-slugs` | `{ values: [...] }` | cliente admin consulta ao gerar slug (evitar palavras feias/reservadas) |

Presets **não** moram no banco: são código (CSS ≡ sharp, E7) — em DB seria porta para divergência entre preview e render.

## 4. Storage (layout de arquivos)

| Prefixo                                  | Exemplo de path                           | Quem cria                                      | Quem lê                                    | Update/Delete via SDK                            |
| ---------------------------------------- | ----------------------------------------- | ---------------------------------------------- | ------------------------------------------ | ------------------------------------------------ |
| `originals/{eventId}/{uid}/{fileName}`   | `originals/e1/u1/{photoId}.heic`          | autor (membro), create-only, ≤25 MB, `image/*` | o próprio autor (dono do prefixo) ou admin | **nunca** (rules `false` — R9)                   |
| `derived/{eventId}/{photoId}/{fileName}` | `derived/e1/{photoId}/dourado__feed.webp` | **Function** (Admin SDK)                       | membros do evento ou admin                 | **nunca** via rules                              |
| `export/{eventId}/…`                     | (pós-evento, E8+)                         | Function                                       | admin                                      | rules ainda bloqueiam — definir quando construir |

Notas:

- **Derivados** (sempre renderizados do original, uma única vez, EXIF rotacionado, GPS/metadados removidos): `thumb.webp` (grid, 400px no lado maior), `feed.webp` (feed/fullscreen, 2048px q85), `{presetId}__feed.webp` (filtrado, 2048px q85 — só quando preset ≠ `normal`). HEIC original fica intacto; decodificação via libheif na Function.
- **HEIC anti decode-bomb (review E5)**: as dimensões declaradas no header do HEIC são lidas (modo `all` do heic-decode, sem decodificar) e checadas contra o cap **~80 MP** (`MAX_PIXELS` do pipeline) **antes** de qualquer alocação de pixels — arquivo malicioso com dimensões gigantes declaradas (para estourar os 2 GiB da Function na alocação RGBA `width×height×4`) falha como erro comum e vira `failed`, sem derrubar a instância. iPhone atual entrega no máximo 48 MP; o mesmo cap já vigora para o caminho pós-decode.
- **Preset no nome do arquivo**: trocar filtro gera um path/URL novo — o cache do browser nunca serve o render antigo.
- **Retry do upload**: create-only + leitura pelo dono permitem o fluxo "checa se o objeto já existe (getMetadata) e, se sim, trata como concluído" sem nunca sobrescrever.
- **Download URLs (token) não passam pelas rules — trade-off aceito (decisão dez/2026, ver Q6)**: `getDownloadURL()` devolve URL com token de acesso — **quem tiver a URL lê o objeto**, membro ou não, mesmo que as rules mudem depois. As rules protegem o acesso via SDK (upload/download/`getBytes`) e a listagem — **não** as URLs tokenizadas. O token é longo e imprevisível (mesmo nível de sigilo do invite link) e pode ser rotacionado via Admin SDK se um dia precisar. Tokens existem para **todos** os objetos, inclusive originals — nunca expor/servir URL de original. `getBytes()`/`getBlob()` (SDK ≥ 9.5) são a alternativa validada pelas rules (exige CORS no bucket, abre mão do cache HTTP) — plano B documentado.
- Catch-all: qualquer path fora desses prefixos é negado (`storage.rules` linhas 39–41).

## 5. Acesso por papel × rules

Papéis: **visitante** (não autenticado) · **convidado não-membro** (logado, ainda não entrou no evento) · **membro** (tem `members/{uid}` no evento; "autor" é o membro dono da foto) · **admin** (custom claim `admin`, setado pelo trigger `onUserCreate` contra `ADMIN_EMAILS`) · **Function** (Admin SDK — ignora todas as rules, usada para status, derivados, contadores e callable `reprocessPhoto`).

### 5.1 Matriz por recurso

| Recurso                     | Visitante                          | Não-membro                              | Membro                                                                | Admin                                |
| --------------------------- | ---------------------------------- | --------------------------------------- | --------------------------------------------------------------------- | ------------------------------------ |
| `events/{eventId}` (= slug) | get por id (ter o link = ter o id) | get por id (list só admin, E2b)         | get por id                                                            | tudo (inclui list)                   |
| `…/members/{uid}`           | —                                  | criar o **próprio** (`slug == eventId`) | leitura (todos os members do evento)                                  | update/delete                        |
| `photos/{photoId}`          | —                                  | —                                       | leitura; create próprio (contrato `hasOnly`, R4)                      | leitura + update/delete              |
| `config/*`                  | —                                  | —                                       | —                                                                     | tudo                                 |
| `originals/…`               | —                                  | —                                       | create próprio (create-only, ≤25 MB, `image/*`); leitura dos próprios | leitura de todos (sem update/delete) |
| `derived/…`                 | —                                  | —                                       | leitura                                                               | leitura                              |

### 5.2 Regra por regra — `firestore.rules` (v3)

| Linhas | Regra (resumo)                                                                                                                                                                      | Quem ganha             | Efeito no produto                                             |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------- |
| 26     | `events get: if true`                                                                                                                                                               | qualquer um com o slug | validação do link + preview do evento antes do sign-in (E3)   |
| 27     | `events list: if isAdmin()`                                                                                                                                                         | admin                  | listar eventos na UI `/admin` (E2b); convidados não enumeram  |
| 28–30  | `events create: isAdmin() && inviteSlug == eventId && name is string`                                                                                                               | admin                  | criar evento (E2); unicidade estrutural do slug (R2)          |
| 31     | `events update, delete: isAdmin()`                                                                                                                                                  | admin                  | editar nome/data (contadores ficam com a Function)            |
| 35     | `members read: uid próprio \|\| isMember(eventId) \|\| isAdmin()`                                                                                                                   | membro, admin          | ver quem já entrou (UI admin/futuro)                          |
| 36–38  | `members create: uid próprio && slug == eventId`                                                                                                                                    | convidado logado       | **auto-entrada** sem `get()` na rule (E3, Q1-b)               |
| 39     | `members update, delete: isAdmin()`                                                                                                                                                 | admin                  | membro não sai sozinho no V1                                  |
| 44     | `photos read: isAdmin() \|\| isMember(resource.data.eventId)`                                                                                                                       | membro, admin          | feed (query filtra `eventId` — rules não são filtro)          |
| 47–66  | `photos create: membro + uid próprio + status 'uploading' + presetId is string + authorName + source in [gallery, camera] + createdAt == request.time + keys().hasOnly([8 campos])` | membro                 | fila de upload (E4); contrato congelado (R4)                  |
| 67     | `photos update, delete: isAdmin()`                                                                                                                                                  | admin                  | troca de filtro só via callable (R3); delete sem cascata (R6) |
| 72     | `config read, write: isAdmin()`                                                                                                                                                     | admin                  | slugs reservados etc.                                         |

### 5.3 Regra por regra — `storage.rules` (v1, inalterado)

| Linhas | Regra (resumo)                                                         | Quem ganha      | Efeito no produto                                              |
| ------ | ---------------------------------------------------------------------- | --------------- | -------------------------------------------------------------- |
| 24     | `originals read: isAdmin() \|\| uid do path == auth.uid`               | autor, admin    | retry-exists e download do próprio original                    |
| 25–28  | `originals create: isMember(eventId) + uid do path + <25 MB + image/*` | membro          | upload direto do cliente (E4); guardrails técnicos §4          |
| 29     | `originals update, delete: if false`                                   | ninguém via SDK | imutabilidade do original (cleanup só via console/gcloud — R9) |
| 34     | `derived read: isAdmin() \|\| isMember(eventId)`                       | membro, admin   | grid/feed/fullscreen (Q6: token URLs, decidido)                |
| 35     | `derived write: if false`                                              | —               | só a Function (Admin SDK) escreve derivados                    |
| 39–41  | catch-all `read, write: if false`                                      | —               | bloqueia `export/` e qualquer outro path                       |

### 5.4 Limites e custo das lookups nas rules (verificado na doc oficial, dez/2026)

- `get()`/`exists()` nas rules **executam leituras cobradas** (mesmo se a request for negada) e têm limite por avaliação: **10** acessos para request de doc único ou query, **20** para multi-doc/transações/batches; chamadas atendidas do cache **não contam**. Nossas rules fazem **no máximo 1 lookup por avaliação** (membership via `exists()`; a v2 eliminou o `get()` do create de members — Q1-b) — folga enorme.
- No feed, cada doc avalia `isMember(resource.data.eventId)` → `exists()` no **mesmo** member doc (mesmo uid + eventId para todas as fotos da query) → cacheado após a primeira → a query passa com folga. **Alerta para o futuro**: uma rule que faça lookup de caminho **diferente por doc** derruba a query no limite de 10/20.
- Rules do Storage acessam no máximo **2 docs do Firestore por avaliação** — as nossas usam 1 (`firestore.exists(members/…)`) ✓.
- Custo: cada re-avaliação de listener (`onSnapshot`) refaz o `exists()` → leitura cobrada por snapshot por cliente. Com ~15 convidados, ordens de grandeza abaixo do free tier (50k leituras/dia); monitorar nos betas.

### 5.5 Fluxo de entrada (E3) e fluxo do upload (E4)

```mermaid
flowchart LR
  L["Link /e/{slug} — o slug É o eventId"] --> G["GET events/{slug} (público)<br/>valida o link + nome do evento"]
  G --> S["Sign-in: Google ou anônimo + nome"]
  S --> M["create events/{slug}/members/{uid}<br/>rule: slug == eventId (sem get)"]
  M --> F["Feed: onSnapshot photos (eventId + ready + createdAt desc)"]
```

```mermaid
flowchart LR
  C["photoId UUID + fila IndexedDB + preset"] --> D["create photos/{photoId} (uploading)"]
  D --> U["upload original (create-only, ≤25 MB)"]
  U --> N["Function sharp: EXIF, strip GPS, HEIC decode"]
  N --> P["derived/ thumb · feed · {preset}__feed (webp)"]
  P --> R["status ready + paths + contadores do evento"]
  R --> O["Feed de todos atualiza em tempo real"]
```

## 6. Índices

### Existe hoje (`firestore.indexes.json`)

| collectionGroup | scope      | campos                                          |
| --------------- | ---------- | ----------------------------------------------- |
| `photos`        | COLLECTION | `eventId` ASC · `status` ASC · `createdAt` DESC |

### Queries do produto × índice necessário

| Query                                                                                                                                                           | Índice                                         | Status                                                                                                                                 |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Feed/widget E4: `eventId == X && status in [uploading, processing, ready, failed]` orderBy `createdAt desc` limit 30 (listener compartilhado — ver nota abaixo) | (eventId, status, createdAt)                   | ✅ coberto pelo existente (`in` expande em igualdades sobre o mesmo composto)                                                          |
| Admin: todas as fotos de um evento — `eventId == X && status in ['ready','failed','uploading']`                                                                 | (eventId, status, createdAt)                   | ✅ coberto (`in` expande em igualdades sobre o mesmo composto)                                                                         |
| Minhas fotos/pendentes: `eventId == X && uid == Y` orderBy `createdAt desc` (2º listener — **Q4, listener adiado p/ E6**)                                       | (eventId, uid, createdAt)                      | ✅ índice criado no staging (manual, dez/2026) e **versionado no repo desde a E4** — o listener uid-scoped fica para a E6 ("Meu rolo") |
| Criação de evento: unicidade do slug                                                                                                                            | — (doc id = slug)                              | ✅ obsoleta a checagem por query — create falha se o id já existe (Q1-b)                                                               |
| Admin: listar eventos — `events` orderBy `createdAt desc` (E2b)                                                                                                 | — (índice de campo único, automático)          | ✅ coberto pelo índice automático de campo único                                                                                       |
| Listar members de um evento (subcollection de doc)                                                                                                              | —                                              | ✅ não precisa                                                                                                                         |
| Function: "1ª foto ready deste uid?" (transição do `photographerCount`, Q5)                                                                                     | — (doc `events/{eventId}/photographers/{uid}`) | ✅ implementado na E5 (merge)                                                                                                          |
| Scheduled de órfãos (E5): `status == 'uploading' && createdAt < cutoff`                                                                                         | (status, createdAt)                            | ✅ versionado e deployado                                                                                                              |

Política: índices sempre versionados no repo e deployados pelo CI; nunca criados no console. Se o Firestore sugerir um link de índice em runtime, é bug de modelagem — abrir PR adicionando ao `firestore.indexes.json`.

> **Nota E4 (dez/2026, decisão da coordenação):** a E4 usa **um único listener compartilhado** — `eventId + status in [uploading, processing, ready, failed] + createdAt desc limit 30` — para alimentar o grid (renderiza só `ready`) **e** o widget da fila (estado por foto, incluindo `processing`, o lock da E5). O 2º listener uid-scoped da Q4 (evicção do IndexedDB, "Meu rolo") ficou para a E6; o índice `(eventId, uid, createdAt)` que o acompanhava já existe no staging (criado manualmente pela coordenação) e passou a ser versionado no repo no PR da E4 — sem isso, o próximo deploy do CI o apagaria.

## 7. Revisão das rules — baseline v1 e status na v2 (dez/2026)

- **R1 ✅ RESOLVIDO na v2 (Q1-b).** A v1 não permitia resolver slug → eventId (events era ilegível para não-membros, e o create de member precisava do id no caminho — bloqueava a E3). Decidido: **`eventId` é o slug completo** — o link resolve direto; `get` por id é público (linha 26), `list` negado (linha 27).
- **R2 ✅ RESOLVIDO na v2 (Q1-b).** Firestore não tem unique constraint em campos, mas o doc id tem: id = slug dá unicidade **estrutural**, e o create de events ainda exige `inviteSlug == eventId` (linhas 28–30). Create com slug repetido simplesmente falha.
- **R3 ✅ RESOLVIDO na v2.** O update de photos pelo autor foi **removido** (update/delete admin-only, linha 67): troca de filtro é exclusivamente via callable `reprocessPhoto` — uma via só, sem risco de desincronizar doc × derivados.
- **R4 ✅ RESOLVIDO na v2.** O create de photos agora exige `presetId is string`, `source in ['gallery','camera']`, `createdAt == request.time` e `keys().hasOnly([uid, authorName, eventId, status, presetId, createdAt, source, originalPath])` (linhas 47–66) — contrato congelado; campo novo = rule + este doc no mesmo PR.
- **R5 ✅ RESOLVIDO na v2.** O `resource.data != null` redundante saiu da leitura de photos (linha 44).
- **R6 🟡 Delete sem cascata — ADIADO pós-V1 (decidido).** Apagar o doc não apaga `originals/`/`derived/` (órfãos no Storage). No V1: não deletar evento; delete de photo pelo admin é exceção (cleanup manual via gcloud ou Function futura). Ver Q7.
- **R7 🟢 Events/members: campos opcionais sem validação.** A v2 passou a exigir `name is string` + `inviteSlug == eventId` no create de events (linhas 28–30); `name`/`joinedAt`/`provider` do member seguem livres (confiança, §1) — decidir na Q8 antes de endurecer.
- **R8 🟢 Originals: nome de arquivo livre.** O create exige só ≤25 MB + `image/*`; não amarra `{photoId}.{ext}` nem checa o doc da foto (as rules não extraem o photoId do nome com facilidade). Risco aceito — os caps técnicos protegem a fatura.
- **R9 🟡 Admin não faz update/delete de originals pelas rules** (`if false` é para todos). Intencional (imutabilidade), mas significa que limpeza/recuperação é via console/gcloud com IAM — registrar no runbook (`docs/infra.md`).
- **R10 🟢 Members create não checa existência do evento (v2, de propósito).** Sem `get()`/`exists()` na rule, um cliente desonesto pode criar `members/{uid}` sob um evento inexistente (e, em cascata, photos/originals "fantasma" sob esse id — `isMember` passaria). Impacto mínimo: grupo confiado, caps técnicos (≤25 MB, `image/*`), nada legível por outros membros; e o fluxo oficial valida o link antes com o `get` público. Aceito como trade-off da Q1-b; se um dia importar, um `exists(events/{eventId})` na rule custa 1 lookup.

## 8. Questões em aberto e decisões registradas

1. **Resolução do link — DECIDIDO (dez/2026): opção (b), `eventId` = slug completo.** Doc id = slug (ex.: `events/meu-casamento-k3x9`); `get` por id é público (o id imprevisível é a credencial — dá preview do evento antes do sign-in), `list` só admin desde a v3/E2b (UI `/admin`; convidados não enumeram); create de events exige `inviteSlug == eventId` + `name is string` (unicidade estrutural, R2); members create compara `slug == eventId` **sem `get()`** (zero lookups — §5.4; nota residual R10). Registrado no `AGENTS.md` §4, no changelog do `docs/infra.md` e no `firestore.rules` (v2 deployada no staging; v3 sobe via CI no merge da E2b).
2. **`source` — DECIDIDO (dez/2026): gravar desde a E4.** Exigido pela rule (`in ['gallery','camera']`) e incluído no `hasOnly` do create (R4). Valor: telemetria dos betas (qual fluxo domina?) e debug.
3. **Status intermediário `processing` — DECIDIDO (dez/2026, review E5): sim, como lock anti-duplicação da trigger.** O `processing` não é estado de UI nem de reprocesso: é o lock que impede invocações duplicadas concorrentes do finalize (entrega at-least-once do Storage) de pagarem download+render duplo — transação inicial `uploading|failed → processing`; quem encontra `ready`/`processing` retorna antes de qualquer download; sucesso → `ready` (transação já existente), falha → `failed` condicional (nunca reverte `ready`). Todas as transições via Admin SDK; o scheduled de órfãos também varre `processing` (holder morto por timeout/OOM sem passar pelo catch). Troca de filtro segue como antes: `ready → ready` com paths trocados atomicamente (o listener reage aos paths novos).
4. **Pendentes do autor — APROVADO p/ E4, listener ADIADO p/ E6 (dez/2026, coordenação).** A E4 entrega o feedback de processamento via o **listener compartilhado** do evento (`status in [uploading, processing, ready, failed]` — §6): o widget da fila mostra a máquina de estados por foto, incluindo `processing` (lock da E5, status não erro). O 2º listener `eventId + uid` (sobrevive a evicção do IndexedDB e serve o "Meu rolo" completo) fica para a E6; o índice `(eventId, uid, createdAt)` que o acompanha **já existe no staging** (criado manualmente pela coordenação em 24/12) e passou a ser versionado no `firestore.indexes.json` no PR da E4 — sem versionar, o próximo deploy do CI o removeria.
5. **`photographerCount`: como distinguir o 1º ready de cada uid? — implementação E5 em curso.** Em vez da flag `hasReadyPhoto` no member (recomendação anterior) ou de query por uid, a E5 (branch em curso, `ba56ed2`) mantém `events/{eventId}/photographers/{uid}` com `readyCount`, incrementado em **transação atômica** junto com status + `photoCount`/`photographerCount` — uploads em rajada não contam duas vezes. Sem query, sem índice extra; confirmar e promover ao §3 quando a E5 mergear.
6. **Imagens do feed: token URLs ou `getBytes`? — DECIDIDO (dez/2026, coordenação): trade-off aceito.** Derivados são servidos por token URLs (`getDownloadURL`): cache HTTP bom e zero infra extra; em troca, quem tem a URL lê o objeto — as rules não alcançam URLs tokenizadas (protegem acesso via SDK e listagem, §4). Aceitável porque o evento é entre amigos, o token é longo e imprevisível (mesmo nível de sigilo do invite link) e é **rotacionável via Admin SDK** se um dia precisar. **URLs de originals nunca são expostas/servidas.** `getBytes()` + CORS no bucket fica registrado como plano B; validar cache/perf nos betas.
7. **Deleção/moderação — ADIADO pós-V1 (junto com R6).** V1 não tem fluxos de moderação (§1); delete de photo pelo admin fica hard delete com órfãos aceitos. Flag `hidden` (reversível) só se o beta pedir.
8. **Campos opcionais a confirmar** antes do `hasOnly` (R4): (i) `width`/`height` no photo doc — **recomendo** (grid sem layout shift); (ii) member: `name` (**recomendo gravar sempre** — admin vê quem entrou), `joinedAt` (recomendo), `provider` (opcional); (iii) `eventDate` no event (header E6 — recomendado, nullable).

## 9. Convenções (referência rápida)

| Convenção        | Valor                                                                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| IDs              | `photoId` UUID v4 no cliente; `eventId` = **slug completo** (Q1-b, decidido); doc id de member = `uid`                                 |
| Timestamps       | sempre `FieldValue.serverTimestamp()` (a rule de create exige `createdAt == request.time`)                                             |
| Nomes de campo   | lowerCamelCase; enums como strings minúsculas (`'uploading'`, `'gallery'`, `'anonymous'`)                                              |
| Paths no Storage | `originals/{eventId}/{uid}/{photoId}.{ext}` · `derived/{eventId}/{photoId}/thumb.webp \| feed.webp \| {presetId}__feed.webp`           |
| Manutenção       | este doc é atualizado **no mesmo PR** de qualquer feature que toque campos/índices/rules (ritual §7); rules e índices só via repo + CI |
