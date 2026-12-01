# Relatório: Direct Response — o que foi feito, o que falta e como seguir
Data: 30/11/2026 (America/Bahia, UTC-3)

## Resumo

A parte técnica está montada. O fluxo do n8n está completo e testado offline, e o time de agentes agora existe também no OpenBot, coordenado pelo Bruno. **Nada rodou com credenciais reais ainda.** O primeiro teste depende de crédito na xAI. A primeira campanha depende de acessos e decisões do Arthur.

## O que foi feito

### Até 27/11 (ver `RELATORIO-2026-11-27.md`)
- Radar minerou 10 ofertas e o Arthur escolheu o **Desafio Pilates em Casa 50+** para Portugal.
- O Headline Killer entregou a copy em PT-PT, que **ainda não foi aprovada**.
- O n8n tem **9 workflows publicados**: Coordenador, etapas 01 a 07 e o workflow de erros. Testes offline passam. O Coordenador está desligado.
- Travas de segurança no fluxo:
  - campanhas e anúncios são criados sempre PAUSADOS e não duplicam;
  - a copy aprovada fica congelada;
  - o Revisor reprova página com preço errado, idioma errado ou marcadores esquecidos;
  - publicação no Netlify e conferência de preço e moeda pela API da Hotmart.

### Hoje, 30/11
1. **Bruno no OpenBot (`H-20261130-italo-01`).** O arquivo `openbot/BRUNO.md` define o Bruno como agente central do time no OpenBot. Ele usa este repositório como memória, segue o `AGENTS.md` e não substitui o Coordenador do n8n.
2. **Time recriado no OpenBot (`H-20261130-italo-02`).** Os 7 agentes viraram Radar, Headline Killer, Construtor, Funil, Claquete, Revisor e Tráfego, todos no Claude Opus 5.5. Uma primeira versão que criava agentes de funil genérico foi descartada, e o repositório local `low-ticket-ecossistema` não foi enviado ao GitHub.
3. **GitHub.** A Claude GitHub App foi instalada só no `direct-response` (**P-11 fechada**). O PR #9 foi mergeado.
4. **Conferência do n8n.** A credencial `DR · xAI Grok` **falha no teste de conexão**: a chave atual não funciona.
5. **xAI.** Foi criado o time "italo's team" em console.x.ai (login Google). A xAI exige comprar crédito antes de gerar a chave, e **não há crédito ainda**.

## O que falta

| # | O que | Quem | Bloqueia | Pendência |
|---|---|---|---|---|
| 1 | Crédito na xAI (mínimo US$ 5), criar a chave e colar em `DR · xAI Grok` | Italo | **todas as etapas** (todos os agentes usam o Grok) | P-12 |
| 2 | Token de sistema da Meta com Ad Library (identidade verificada), conta de anúncios, pixel, página do Facebook e dados DSA (UE) | Arthur + Italo | Radar, Construtor, Tráfego | P-09, P-12, P-14 |
| 3 | Credenciais da Hotmart e produto criado no painel | Arthur + Italo | Funil | P-09, P-12 |
| 4 | Preço em euro, formato das aulas, garantia, instrutora, depoimentos reais, entregáveis, bumps e upsell | Arthur | publicar página e criativos (o fluxo roda, mas o Revisor segura) | P-01 a P-07, P-13 |
| 5 | Aprovação da copy final | Arthur | Construtor e Claquete | P-08 |
| 6 | Conta e token do Netlify (grátis) ou domínio próprio | Italo | publicação automática da página | D-07 |
| 7 | Consentimento de cookies para o pixel (UE) | Arthur + jurista | página e PageView | P-15 |
| 8 | Orçamento diário e público de teste | Arthur | Tráfego | D-08 |

## Como seguir (ordem sugerida para rodar ainda nesta semana)

1. **Hoje ou amanhã — mandar ao Arthur** os itens 2, 4, 5 e 8. São os mais demorados, porque a verificação de identidade da Meta pode levar dias. As perguntas prontas estão em `plano/rascunhos/perguntas-arthur.md`.
2. **Assim que houver US$ 5 na xAI:** colar a chave no n8n. No mesmo dia o Claude roda **só o Headline Killer** (`etapas_ativas: ['headline']`) e registra o resultado.
3. **Com o token da Meta:** rodar **só o Radar** e conferir os números contra a Biblioteca de Anúncios.
4. **Com Netlify e pixel:** rodar o Construtor e conferir o PageView antes de qualquer anúncio.
5. **Com Hotmart e preço aprovado:** rodar o Funil.
6. **Com a copy e os criativos aprovados:** Claquete, depois Revisor (precisa de 100%), depois Tráfego, que sobe tudo **PAUSADO**.
7. **Só o Arthur ativa** as campanhas no Gerenciador.

Prazo realista: se os itens 1 e 2 chegarem até quarta (02/12), dá para ter as campanhas montadas e pausadas até sexta (04/12). Sem o token da Meta, a semana fecha só com a copy e a página prontas.

Repositório: https://github.com/italoxdemelo/direct-response
