# Estudo do flashei — dez/2026

Como foi feito: conta de teste gratuita (plano grátis, 5 pessoas × 8 fotos), percorrendo painel, câmera, álbum e telão em browser automatizado, incluindo **1 captura real** no fluxo de convidado (câmera fake headless) que apareceu no álbum ao vivo com atribuição. Credenciais/links da conta de teste **não** versionados aqui (repo público).

## O conceito do produto

- **Câmera descartável da festa**: cada convidado é um rolo de filme. A UI é literalmente uma descartável ("FLASHEI DOURADO 400 · 8 EXP"): filtro = **filme** que se troca, contador de fotos restantes, flash, temporizador, virar câmera.
- **Sem prévia, sem apagar, sem galeria**: fotos tiradas às cegas (nem quem tirou vê); a mágica é a revelação conjunta no álbum.
- **Login: nenhum.** O convidado só escreve o nome ("Seu nome (aparece no álbum)"). Identidade = dispositivo+navegador — os docs deles avisam que trocar de navegador "conta como outra pessoa".
- **Compartilhamento 100% WhatsApp**: botões `wa.me` com mensagem pronta em cada ação; o QR é só o link da câmera renderizado; cartões A4 para imprimir nas mesas (colorido/P&B, plaquinhas de mesa).

## Fluxo end-to-end observado

1. **Painel** (`/h#<token-mestre>`, sem login — o link É a credencial): estado do álbum, link da câmera/QR, link do álbum, telões, ajustes (senha do álbum, data/revelação, missões secretas), planos, "testar sem gastar foto".
2. **Câmera** (`/e?e=<id>`, pública): intro "Você é fotógrafo desta festa" + nome + "Abrir a câmera" → câmera ao vivo com 5 filmes; captura → toast curto "Clique! Guardado no filme." + contador 8→7; detecção de in-app browser ("Copiar link / Abra no navegador"); **fila offline** (foto guardada no celular, sobe quando o sinal volta, até 12h depois).
3. **Álbum** (`/a?e=<id>#k=<key>`, chave no fragment): contadores fotos/fotógrafos; feed com "📸 por <nome>" + hora; toggle **Grade/Feed**; **"Meu rolo"** + filtro por fotógrafo; selecionar fotos → baixar/postar; modo anfitrião local (remover com 2 toques, flag no aparelho); telão com atraso de 5 min para moderação; countdown de revelação.
4. **Telão** (`/telao?e=<id>#t=<token>&k=<key>`): parede fullscreen ao vivo, fotos chegando em tempo real, fundo customizável, botão tela cheia.

## Filtros (5 presets)

**Normal, Dourado, Anos 90, Noite, P&B** — nomes em pt-BR, estética de filme. Valida nossa decisão de 5–8 presets; usar esses como ponto de partida de naming/tuning.

### Parâmetros observados (dez/2026, extraídos da página de câmera)

| Filme   | Preview CSS (ao vivo)                            | Render final (observado em fotos de teste)                                                           |
| ------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Normal  | `none`                                           | neutro, gama tonal completa (p1≈12, p99≈233)                                                         |
| Dourado | `saturate(1.2) contrast(1.05)`                   | render adiciona cast dourado ausente no preview                                                      |
| Anos 90 | `saturate(0.8) contrast(0.85) brightness(1.08)`  | cast quente (R≈+12 vs G/B), pretos erguidos (p1≈45, "faded"), contraste suave, saturação ~10% abaixo |
| Noite   | `saturate(0.95) contrast(1.12) brightness(0.96)` | —                                                                                                    |
| P&B     | `grayscale(1) contrast(1.25) brightness(1.03)`   | —                                                                                                    |

**Lição para o Click:** o preview CSS do flashei é só uma aproximação — o render final adiciona tom/cast que o CSS dele não expressa. Nosso design deve manter **preview ≈ render** (§4): definir cada preset como um conjunto único de parâmetros mapeados 1:1 para CSS filter (cliente) e `sharp` (servidor: `modulate` + linear/contrast + tint), aceitando que presets com cast de cor usem `sepia()`/`hue-rotate()` no CSS e equivalente no sharp.

Outras observações das fotos de teste: plano grátis entrega **900px** no lado maior (o pago seria 1600), com marca d'água; URLs servidas como `img/<eid>/<id>.p.jpg?t=<key>`; JPEG.

### O que adotamos (mapeado para o Click)

| Flashei                                                     | No Click                                              |
| ----------------------------------------------------------- | ----------------------------------------------------- |
| Nome do fotógrafo no álbum                                  | `authorName` gravado no doc da foto (§4)              |
| Link como credencial (painel/câmera/álbum com chave na URL) | slug + sufixo aleatório (§4) — mesma filosofia        |
| 5 presets escolhidos na captura                             | presets 5–8, preview CSS (§4)                         |
| Fila offline ("sobe sozinho quando o sinal volta")          | fila IndexedDB (§4) — padrão validado                 |
| Detecção de in-app browser                                  | §4                                                    |
| Grade + Feed                                                | grid de thumbs + feed 1440 (§4)                       |
| "Meu rolo" (minhas fotos)                                   | fotos próprias/pendentes por uid (§4)                 |
| Toast curto pós-captura                                     | estilo de feedback a copiar                           |
| Botões WhatsApp com mensagem pronta                         | **adotar**: botões `wa.me` na área admin (custo zero) |

Nota: flashei é **só captura** (sem upload da galeria). Nós mantemos o upload de galeria — para casamento, convidados vão querer mandar fotos que já tiraram; a "descartável pura" é uma escolha estética deles.

## O que cortamos (direções do mantenedor: sem limites, só o principal)

- Planos/cotas por pessoa (5/8/10/15/20/36 fotos), "lotou", upgrades, top-up por convidado
- Paywall de alta resolução (R$ 19) + marca d'água — nossos originais ficam íntegros para sempre
- Mercado Pago, reembolso, desistência
- Prazo do álbum (7/30/90 dias + apagar tudo)
- Senha do álbum (link imprevisível cobre)
- Missões secretas (fora do núcleo; custo real ~1 linha rotativa na câmera — reverter só se sobrar tempo)
- Postar no story (polaroides/filme), avisos por e-mail, área de cerimonialistas
- Revelação programada + countdown + "me lembra" — nosso álbum é ao vivo (§4); o momento compartilhado fica por conta do telão

## Telão ao vivo — recomendação custo-benefício (decisão do mantenedor)

- **O que é:** uma rota fullscreen exibindo as fotos ao vivo numa TV na festa.
- **Custo:** ~zero (mesmas leituras do Firestore; nenhuma infra nova; 1 página no SPA + listener realtime + fullscreen API).
- **Esforço:** pequeno.
- **Benefício no casamento:** alto — é o momento coletivo ver as fotos subindo na TV durante a festa.
- **Recomendação:** incluir no MVP se o cronograma permitir; senão, primeiro fast-follow. O atraso de 5 min para moderação é opcional e pode vir depois.

## Notas técnicas

- Esquema de URLs: `/e?e=<id>` (câmera, pública) · `/a?e=<id>#k=<key>` (álbum, chave no fragment — nunca vai ao servidor) · `/h#<master>` (painel) · `/telao?e=…#t=<token>&k=<key>`. Chaves em fragment = mesmo padrão que escolhemos.
- Identidade só por dispositivo tem exatamente os problemas que documentamos para o anonymous auth — o flashei convive avisando nos docs. Nosso Google (para o casal admin) + anônimo é mais robusto.
- Fotos do álbum ≤1600px com "acabamento de filme" (os filtros emulam filme); alta só no pago. Nós: feed 1440 WebP + original intacto.
- Loop de captura confirmado end-to-end: nome → câmera → filme escolhido → captura → toast + contador → foto no álbum ao vivo com "📸 por <nome>" e hora.
