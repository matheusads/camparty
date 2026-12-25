# Release Notes — CamParty v1.0.0

**Data:** 25/12/2026  
**Produção:** https://camparty.web.app  
**Staging:** https://camparty-staging.web.app  
**Tag:** `v1.0.0`

## Resumo

A v1 entrega o álbum colaborativo completo para o casamento de 08/01/2027: o admin cria um evento, gera um link privado, os convidados entram pelo link, enviam fotos da galeria ou pela câmera ao vivo, aplicam filtros e veem o álbum atualizar em tempo real — sem limite de convidados ou de fotos por convidado.

## O que entrou na v1

### Para os convidados

- **Entrada por link privado** (`/e/{slug}`), sem precisar instalar aplicativo.
- **Login com Google** ou **login anônimo somente com o nome**.
- **Galeria e câmera ao vivo** como fontes de foto, usando a mesma fila de upload.
- **5 filtros de filme** — Normal, Dourado, Anos 90, Noite e P&B — com preview CSS no cliente e renderização final equivalente no servidor.
- **Fila persistente de upload** em IndexedDB, com status visível, retries seguros e retomada após fechar/reabrir a página, conforme o navegador permite.
- **Álbum em tempo real**, com visual mobile-first inspirado no Flashei: header do evento, estatísticas, toggles Grade/Feed, destaques por fotógrafo e “Meu rolo”.
- **Troca de filtro depois do upload** nas próprias fotos.
- **Botão “Tentar novamente”** para fotos do autor que falharam no processamento.

### Para os organizadores/admins

- Painel `/admin` protegido por custom claim `admin`, atribuída automaticamente aos e-mails configurados em `ADMIN_EMAILS`.
- Criação de evento com slug único, link completo, botão de copiar e compartilhamento por WhatsApp.
- **Visão de falhas de processamento**, com ação **Reprocessar**.
- **Reparo administrativo** de fotos cujo documento não existia quando o upload terminou.
- Página pública de privacidade em `/privacidade`, adequada ao aviso exibido no link de login e ao OAuth consent screen.

### Pipeline e confiabilidade

- O original é enviado uma única vez, de forma **create-only**, e nunca é alterado pelo cliente.
- A Cloud Function de imagem gera, a partir do original:
  - miniatura 400px WebP para a grade;
  - imagem 2048px WebP para o feed;
  - versão filtrada 2048px WebP, quando um preset diferente de Normal é usado.
- HEIC/HEIF é aceito nativamente; EXIF é rotacionado e GPS/metadados não são expostos nos derivados.
- Lock transacional `processing` evita processar a mesma foto duas vezes.
- Contadores de fotos e fotógrafos são idempotentes: reprocessar uma foto pronta ou trocar o filtro não conta a foto novamente.
- Uploads ou processamentos parados por mais de 48h são marcados como `failed` e podem ser reprocessados.
- **Backup diário dos originais** para um segundo bucket, com sync incremental/idempotente, versionamento e soft delete.
- Headers de cache do Hosting corrigidos: HTML sempre revalida; assets com hash usam cache imutável.

## Verificação realizada

- **335 testes automatizados verdes** no código da v1: 216 web + 119 functions.
- Lint, typecheck e build verdes.
- Fluxos reais validados no staging com browser, incluindo entrada por link, login por nome, upload, câmera, feed em tempo real, troca de filtro, destaques, gate do `/admin`, privacidade e backup.
- O mantenedor validou o app em um Android real, incluindo fotos pela câmera e pela galeria.
- Produção verificada após o deploy: hosting, `/privacidade`, rules/índices, seis Cloud Functions e jobs agendados ativos.

## Fora do escopo da v1 (decisões deliberadas)

- Sem limite de fotos, sem paywall, sem moderação e sem fluxos anti-abuse de produto.
- Sem vídeos.
- Sem telão ao vivo.
- Sem exportação pós-evento em ZIP/alta resolução — essa entrega foi adiada para depois do casamento.

## Pendências operacionais pós-lançamento

1. **Publicar o OAuth consent screen do projeto de produção** no Google Cloud Console. A v1 está no ar, mas esse passo é necessário para liberar o login Google além dos usuários de teste.
2. Completar o teste em um **iPhone real** (login Google, câmera, HEIC e rede ruim), além do Android já testado.
3. Criar o evento definitivo do casamento e conferir o link antes de divulgá-lo aos convidados.

## Ambientes

| Ambiente | URL                              | Projeto Firebase   |
| -------- | -------------------------------- | ------------------ |
| Produção | https://camparty.web.app         | `camparty`         |
| Staging  | https://camparty-staging.web.app | `camparty-staging` |

O staging continua sendo o ambiente vivo de demonstração/testes. Conforme a regra registrada no `AGENTS.md`, **nenhuma foto ou evento deve ser apagado sem pedido explícito do mantenedor**.
