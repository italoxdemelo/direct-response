# Direct Response no n8n

Time de direct response para levar ofertas low ticket que escalaram no Brasil para outro país (começando por Portugal), montado no n8n local (`http://localhost:5678`) com a **Muse** (Meta, modelo Muse Spark) orientando e supervisionando cada etapa e conversando com os donos das etapas pelo WhatsApp. Até 08/12/2026 o supervisor era o GROK BOT (xAI), que saiu do fluxo em `H-20261208-italo-01`.

Este diretório é a **fonte da verdade** do fluxo (veio do PC do Italo em 27/11/2026, `H-20261127-italo-03`). Os JSON em `workflows/` são a exportação de 26/11 e são regravados pelo `gerar.mjs` ao publicar.

Todos os workflows têm a tag **Direct Response** e o prefixo `Direct Response ·`.

| Workflow | Integração da etapa | O que o código confere |
|---|---|---|
| 10 Muse · WhatsApp | recebe as mensagens do número da Muse (WhatsApp Cloud API) | só atende os números cadastrados; separa botão, ajuste e comando |
| 11 Muse · motor | lê e grava `config.json`, `estado.json` e `muse.json` do projeto; roda as etapas 01 a 07 | só o dono aprova a etapa dele, e só a versão pendente; Funil e Claquete em paralelo; Revisor automático |
| 12 Muse · enviar e salvar | WhatsApp Cloud API (mensagens com botões; modelo depois de 24 h) | avisos e falhas saem literais; a Muse só reescreve briefings e entregas |
| 00 Coordenador (manual) | chama as 7 etapas em ordem, sem WhatsApp | para na primeira etapa não aprovada e entrega o progresso em lista numerada, com prazos |
| 01 Radar (minerador) | Meta Ad Library API no país de destino (por termo e pela página BR) | a API respondeu; números BR sem print ficam "não verificado" |
| 02 Headline Killer (copywriter) | baixa a página original | 10 headlines, 5 roteiros, 3 briefings; sem preço riscado, sem claim de saúde, sem "você" em pt-PT |
| 03 Construtor (página) | grava `index.html`; publica no Netlify (opcional); Graph API do pixel (`last_fired_time`) | pixel com o ID certo, PageView e UTM na página publicada; pixel disparou |
| 04 Funil (Hotmart) | OAuth + API de produtos e de ofertas da Hotmart; checkout no ar; republica no Netlify | produto existe, preço e moeda da oferta principal iguais aos aprovados, checkout responde, botões com o link do checkout |
| 05 Claquete (criativos) | Muse Image (Meta Model API; xAI como reserva); grava as imagens no disco | imagens geradas e gravadas; vídeos roteirizados (render fica com o gerador que preferir) |
| 06 Revisor | página, checkout e pixel | checklist de 8 itens (inclui criativos aprovados e sem marcadores) + revisão de idioma; só aprova com 100% |
| 07 Tráfego (sempre PAUSADO) | Meta Marketing API | campanha, conjuntos e anúncios (imagens aprovadas + headlines aprovadas) criados PAUSED, reforço PAUSED e conferência na API |

Cada etapa: **integração → Muse orienta (briefing) → agente → verificações por código → Muse supervisiona → saída**. Uma etapa só é aprovada se o supervisor aprovar **e** todas as verificações por código passarem.

## Muse no WhatsApp (desde 08/12/2026)

Cada etapa tem um dono, e a Muse fala com ele pelo WhatsApp pessoal dele a partir de um número só para ela (ligado à WhatsApp Cloud API, não ao aplicativo):

| # | Etapa | Dono |
|---|---|---|
| 1 | Radar | Arthur |
| 2 | Headline Killer | Italo |
| 3 | Construtor | Italo |
| 4 | Funil | Arthur |
| 5 | Claquete | Italo |
| 6 | Revisor | automático (só passa com 100%) |
| 7 | Tráfego | Arthur (sobe PAUSADO; quem ativa é o Arthur) |

Fluxo de cada etapa: a Muse manda o **briefing** ao dono com os botões **Aprovar / Ajustar / Pausar** → Aprovar roda a etapa → a Muse manda a **entrega** com os mesmos botões → Aprovar libera as etapas seguintes. Ajustar pede uma mensagem com o que mudar (no Funil, `preço: 14,90 €` grava o preço aprovado). Funil e Claquete abrem juntos depois do Construtor; o Revisor roda sozinho quando os dois são aprovados.

Comandos para a Muse: `iniciar`, `status`, `pendentes`, `pausar`, `retomar`, `revisar` (com o slug do projeto quando houver mais de um).

Arquivos por projeto em `<pasta_base>\<slug>\`: `config.json` (copie o objeto do nó ⚙️ Configuração do 00 Coordenador), `estado.json` (o mesmo do coordenador manual) e `muse.json` (pendências e aprovações com quem, quando e qual versão). `muse-conversas.json` fica em `<pasta_base>`.

Para ligar:
1. **Meta Model API** (dev.meta.ai): conta, pagamento e chave → credencial **DR · Meta Muse** (tipo OpenAI, Base URL `https://api.meta.ai/v1`).
2. **Número da Muse** na WhatsApp Cloud API (app na Meta, produto WhatsApp). O número não pode estar ativo em nenhum aplicativo de WhatsApp. Token do usuário do sistema → **DR · WhatsApp (envio)**; App ID e App Secret → **DR · WhatsApp (gatilho)**.
3. **Modelo de mensagem** `muse_etapa_pronta` (categoria utilidade, pt_BR) no WhatsApp Manager, com o texto: `Olá {{1}}, a Muse tem uma etapa esperando você no projeto {{2}}. Responda "pendentes" para receber.` Sem ele, a Muse não consegue chamar quem não escreveu nas últimas 24 h.
4. **Endereço público** para o n8n (`WEBHOOK_URL`, ex.: Cloudflare Tunnel apontando para `localhost:5678`). Com o PC desligado, a Muse não responde.
5. Preencha o nó **⚙️ Muse** do workflow 10 (WhatsApp do Italo e do Arthur, `phone_number_id`, projetos), ative o 10 e mande `iniciar` para a Muse.

Não verificado (sem chamada real): o id `muse-spark-1.3` e o caminho `/v1/images/generations` da Meta Model API, a credencial do tipo OpenAI com outro Base URL no n8n 2.46.4 e o formato exato do item que o gatilho do WhatsApp entrega (o código aceita os dois formatos conhecidos). **OpenBot:** o nó **Executar etapa** do 11 ainda chama os sub-workflows do n8n; passa a chamar o agente do OpenBot quando a API dele estiver definida.

## Como usar (coordenador manual)

1. No n8n, abra **Credentials** e cole as chaves:
   - **DR · Meta Muse** — chave da Meta Model API (dev.meta.ai); Base URL `https://api.meta.ai/v1`.
   - **DR · xAI Grok** (opcional) — só se `provedor_imagem` for `xai`.
   - **DR · Meta (token de sistema)** — token de usuário do sistema do Business Manager com `ads_management`, `ads_read` e acesso à Ad Library API (identidade verificada em facebook.com/ID).
   - **DR · Hotmart** — campo JSON: `Authorization: Basic ...`, `client_id` e `client_secret` (Hotmart > Ferramentas > Credenciais de API).
   - **DR · Netlify** (opcional) — `Authorization: Bearer <token de acesso pessoal do Netlify>`. Só é usada se `netlify_site_id` estiver preenchido.
2. Abra **Direct Response · 00 Coordenador (manual)**, edite o nó **⚙️ Configuração** e clique em **Execute workflow**.
   - IDs: `pixel_id`, `ad_account_id`, `facebook_page_id`, `dsa_pagador`/`dsa_beneficiario` (UE), `hotmart_product_id`, `hotmart_checkout_url`, e `netlify_site_id` ou `url_pagina_publicada`.
   - Aprovações (campos, nunca automáticas): `copy_aprovada` + `copy_aprovada_hash`, `preco_aprovado`, `criativos_aprovados` + `criativos_aprovados_hash`. Os códigos de versão saem no relatório.
   - `decisoes` (formato, garantia, depoimentos...) são **opcionais**: vazias viram marcador na página e o Revisor segura até preencher. Nada é inventado.
3. Para rodar só algumas etapas, ajuste `etapas_ativas`.

Limites conhecidos (honestos):
- A Ad Library API só devolve anúncios comerciais de países da UE. Os números do Brasil vêm de prints (campo `ofertas_br`); sem print ficam "não verificado".
- A API pública da Hotmart não cria produto, checkout, bump nem upsell. O Funil entrega a ficha de configuração para o painel e confere o que dá pela API.
- O Construtor grava o HTML em `canal-dark-n8n/data/direct-response/<slug>/index.html` (pasta que o n8n pode escrever). Com `netlify_site_id`, publica sozinho no Netlify e usa o endereço dele; sem, publique você e preencha `url_pagina_publicada`.
- A Claquete grava as imagens em `<slug>/criativos/<id>-<versão>.jpg`. O Tráfego sobe essas imagens e cria os anúncios PAUSED; numa campanha reutilizada não cria nem confere anúncios.

## Robustez (desde 27/11/2026)

- **Erros:** o workflow `99 Erros` é o *Error workflow* de todos; grava um arquivo por erro em `canal-dark-n8n/data/direct-response/erros/` (Telegram opcional, desativado). Os nós da Muse tentam 3 vezes; se ainda falharem, a etapa reprova com motivo e a rodada chega ao relatório.
- **Estado entre rodadas:** o coordenador lê e grava `<pasta_saida>/<slug>/estado.json`. Uma etapa pulada mantém a entrega da rodada anterior.
- **Copy congelada:** o relatório mostra a versão da copy (`v1a2b3c4d`). Com `copy_aprovada: true` e `copy_aprovada_hash` igual a essa versão, o Headline Killer não gera de novo, e Construtor e Claquete só usam essa versão.
- **Sem duplicar campanha:** o Tráfego procura a campanha pelo nome (`campanha_nome` ou `DR | <oferta> | <país>`) antes de criar; se existe, reutiliza e não altera nada.
- **Radar paginado:** lê até 25 páginas de 200 anúncios por consulta.

## Manutenção

```powershell
node tools/testar-codigos.mjs   # testa a lógica dos nós Code com dados simulados
node tools/testar-muse.mjs      # testa a Muse no WhatsApp (rotear, aprovações, etapas em paralelo, envio)
node tools/gerar.mjs            # regenera e republica (atualiza pelo nome; precisa de N8N_API_KEY)
node tools/gerar.mjs --so-json  # só gera os JSON (sem publicar), para conferir com checar.mjs
node tools/checar.mjs           # confere sintaxe e referências dos JSON em workflows/
```

Prompts dos agentes, da supervisora e da Muse: `tools/prompts.mjs`. Lógica dos nós Code: `tools/codigos.mjs` (etapas) e `tools/muse.mjs` (Muse no WhatsApp).
Os sub-workflows ficam publicados (ativos) porque o n8n 2.x só deixa chamar sub-workflow publicado; eles só têm o gatilho "Execute Workflow Trigger", então não disparam sozinhos.
