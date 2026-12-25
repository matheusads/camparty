# Arquitetura atual — CamParty v1.0.0

> **Última atualização:** 25/12/2026  
> **Objetivo:** mostrar como as peças se encaixam hoje, por que existem seis Cloud Functions e onde ficam os limites de segurança, confiabilidade e custo.

## 1. Desenho geral

O CamParty é uma SPA React/Vite sem servidor de API próprio. O navegador fala diretamente com os serviços Firebase permitidos pelas rules; as Cloud Functions executam apenas as partes privilegiadas ou pesadas: processar imagens, alterar status/contadores, trocar filtros, conceder claims de admin e fazer rotinas agendadas.

```mermaid
flowchart LR
    Admin["Admin / noivos"] --> SPA["React SPA<br/>Firebase Hosting"]
    Guest["Convidado"] --> SPA

    SPA -->|"Google ou anônimo + nome"| Auth["Firebase Auth"]
    SPA -->|"ouvir eventos, fotos e contadores"| Firestore[("Firestore")]
    SPA -->|"criar doc uploading + enviar original"| StoreMain[("Cloud Storage<br/>bucket principal")]
    SPA -->|"ler derivados via URL tokenizada"| StoreMain

    StoreMain -->|"finalize: originals/{eventId}/{uid}/{photoId}.ext"| Process["processPhotoUpload<br/>sharp + libheif"]
    Process -->|"thumb.webp, feed.webp, {preset}__feed.webp"| StoreMain
    Process -->|"status ready/failed + contadores"| Firestore

    SPA -->|"callable reprocessPhoto"| Reprocess["reprocessPhoto"]
    Reprocess -->|"renderizar novamente do original"| StoreMain
    Reprocess -->|"novo preset/path e status"| Firestore

    Auth -->|"novo usuário"| OnCreate["onUserCreate"]
    OnCreate -->|"claim admin se e-mail configurado"| Auth

    Scheduler["Cloud Scheduler"] --> Orphans["markOrphanedUploads<br/>diária 04:00 BRT"]
    Orphans -->|"uploading/processing > 48h → failed"| Firestore

    Scheduler --> Backup["syncOriginalsBackup<br/>diária 03:00 BRT"]
    Backup -->|"cópia incremental de originals/"| StoreBackup[("Bucket de backup")]
    Backup -->|"resumo operacional"| Firestore

    SPA -.->|"health check de wiring"| Ping["ping"]
```

## 2. Peças do sistema

| Peça            | Tecnologia                  | Responsabilidade                                                                                               |
| --------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Frontend        | React + Vite + TypeScript   | telas mobile-first, câmera ao vivo, fila IndexedDB, listeners em tempo real e chamadas às functions permitidas |
| Hosting         | Firebase Hosting            | serving da SPA e da página estática `/privacidade`; HTML com `no-cache`, assets com hash `immutable`           |
| Identidade      | Firebase Auth               | Google Sign-In e login anônimo com nome; sessão usada pelas rules                                              |
| Banco           | Firestore `us-central1`     | `events`, `members`, `photographers`, `photos` e `config/backup`                                               |
| Arquivos        | Cloud Storage `us-central1` | originais imutáveis e derivados WebP gerados pelas functions                                                   |
| Backend pontual | Cloud Functions             | processamento de imagem, reprocesso callable, claims de admin e rotinas agendadas                              |
| CI/CD           | GitHub Actions              | CI em PR; `develop` → staging; tag `v*` → produção                                                             |

Não há servidor HTTP próprio, fila externa, Redis ou banco relacional. A fila de uploads vive no navegador (IndexedDB); o gatilho assíncrono de processamento é o finalize do objeto no Storage.

## 3. Por que seis Cloud Functions?

Cada exportação em `apps/functions/src/index.ts` vira uma function independente no deploy. Isso não é duplicação: os gatilhos são incompatíveis entre si e cada unidade tem timeout, memória, permissões e ciclo de vida próprios. O código compartilhado fica em módulos importados (`pipeline`, `upload-guard`, `derived-store`, `reprocess`, `backup`, `orphans`).

| Function              | Gatilho / geração                             | Quando roda                | Responsabilidade                                                                                                                                                               |
| --------------------- | --------------------------------------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `processPhotoUpload`  | Storage gen2 (`onObjectFinalized`)            | a cada original finalizado | valida doc/evento/membership antes do decode, assume o lock `processing`, baixa o original, renderiza derivados, publica os arquivos e fecha `ready` + contadores em transação |
| `reprocessPhoto`      | Callable HTTPS gen2                           | sob demanda do autor/admin | única via para reprocessar falhas e trocar filtro; renderiza do original com lock e contadores idempotentes                                                                    |
| `onUserCreate`        | Firebase Auth **v1** (`auth.user().onCreate`) | na criação de cada usuário | concede `admin=true` somente se o e-mail estiver em `ADMIN_EMAILS`; o claim vale a partir do próximo ID token                                                                  |
| `markOrphanedUploads` | Scheduler gen2, diária 04:00 BRT              | uma vez ao dia             | marca `uploading`/`processing` parado há mais de 48h como `failed` reprocessável                                                                                               |
| `syncOriginalsBackup` | Scheduler gen2, diária 03:00 BRT              | uma vez ao dia             | copia incrementalmente `originals/` para o segundo bucket e grava resumo em `config/backup`                                                                                    |
| `ping`                | Callable gen2                                 | sob demanda                | health check simples de wiring (`{ ok: true }`); não é regra de negócio                                                                                                        |

### Por que não juntar tudo em uma function?

- **Gatilhos diferentes:** Storage (Eventarc/gen2), Auth v1, HTTPS callable e Cloud Scheduler não são expressos pela mesma API.
- **Perfis diferentes:** processamento de imagem usa 2 GiB/120s; o backup usa 512 MiB/540s; as demais são leves.
- **Isolamento:** um pico de uploads não precisa escalar o endpoint de reprocesso; um erro de build/agendamento compromete só a sua unidade.
- **Deploy granular:** o Firebase enxerga cada export como uma function; consolidar exigiria migrar para outro modelo (ex.: Cloud Run) sem benefício prático para a escala e o custo atuais.

Seis functions também **não significam seis processos sempre ligados**. Elas escalam sob demanda; as duas agendadas executam uma vez ao dia em produção vazia/pouco usada, e `ping` praticamente não é chamado.

## 4. Fluxo principal de uma foto

```mermaid
sequenceDiagram
    participant C as Cliente do convidado
    participant F as Firestore
    participant S as Storage principal
    participant P as processPhotoUpload

    C->>F: cria photos/{photoId} com status=uploading
    C->>S: envia originals/{eventId}/{uid}/{photoId}.ext (create-only)
    S-->>P: evento de objeto finalizado
    P->>F: lê foto + evento + membership (guarda pré-render)
    P->>F: transição uploading → processing (lock)
    P->>S: baixa o original
    P->>P: sharp/libheif gera thumb, feed e filtrado
    P->>S: grava derivados antes de concluir
    P->>F: transação ready + derivatives + contadores
    F-->>C: onSnapshot entrega a foto para todos os membros
```

Pontos importantes:

1. O cliente **não escreve** `status`, `derivatives` nem contadores; isso é só via Admin SDK nas functions.
2. Os derivados sobem antes do `ready`: doc pronto sem arquivo seria pior do que uma falha reprocessável.
3. A trava `processing` garante que duas invocações concorrentes do mesmo upload não paguem dois renders nem contem duas vezes.
4. Trocar o filtro também passa pelo callable e renderiza **do original**, gerando um novo path (`{presetId}__feed.webp`).
5. Downloads exibidos usam as URLs tokenizadas dos derivados (trade-off consciente, documentado no modelo de dados); URLs de originais nunca são expostas na UI.

## 5. Segurança e fronteiras

| Quem                  | Pode                                                                                                         | Não pode                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------- |
| Cliente visitante     | ler `events/{slug}` pelo id para validar o link                                                              | listar eventos ou ler fotos                                       |
| Cliente membro        | criar o próprio membership, criar foto inicial no contrato congelado e enviar o próprio original create-only | marcar `ready`, alterar derivados/contadores ou apagar originais  |
| Admin (claim)         | gerenciar eventos nas rules, listar eventos, ver falhas e reprocessar qualquer foto                          | — (ainda assim, operação destrutiva exige pedido explícito)       |
| Functions (Admin SDK) | transições de status, derivados, contadores, claims e backup                                                 | — (por isso as validações de caminho/autoria acontecem no código) |

Defesas relevantes:

- `eventId` é o próprio slug do link; quem tem o link tem a credencial do evento.
- O create de `photos` tem contrato fechado por rules; campos de derivado/status não nascem no cliente.
- A function valida a amarração doc×caminho e existência de evento/membership **antes** de baixar/decodificar.
- HEIC tem checagem de dimensões antes da alocação de pixels para evitar decode-bomb.
- Originais são create-only nas rules e protegidos por versionamento + soft delete nos dois buckets.
- O backup é uma cópia server-side incremental e idempotente de `originals/`; derivados são reconstruíveis e não entram no backup.

## 6. Ambientes e deploy

| Ambiente | Projeto            | URL                              | Origem do deploy  |
| -------- | ------------------ | -------------------------------- | ----------------- |
| Staging  | `camparty-staging` | https://camparty-staging.web.app | push em `develop` |
| Produção | `camparty`         | https://camparty.web.app         | tag `v*`          |

Ambos ficam em `us-central1`, com o mesmo código, rules e índices versionados; secrets/vars e buckets são separados por ambiente. A infra manual está documentada em [`infra.md`](./infra.md), o modelo completo em [`data-model.md`](./data-model.md) e o histórico de entregas em [`roadmap.md`](./roadmap.md) e [`release-notes.md`](./release-notes.md).

## 7. O que continua fora da arquitetura

- **Exportação pós-evento em ZIP/alta resolução:** adiada para depois do casamento; hoje dá para baixar originais/derivados via `gcloud` como admin.
- **Vídeos e telão ao vivo:** fora do escopo da v1.
- **Um serviço HTTP único:** não existe; as rules + functions cobrem as fronteiras atuais com menos peças operacionais.

Em uma frase: **o navegador coleta e ouve; o Firestore guarda o estado; o Storage guarda os bytes; as seis functions são os poucos pontos privilegiados que transformam upload em foto segura, visível e recuperável.**
