// Gera e publica no n8n local os workflows do time "Direct Response".
// Uso: node tools/gerar.mjs            (gera JSON em workflows/ e publica via API)
//      node tools/gerar.mjs --so-json  (só gera os arquivos)
// Precisa de N8N_API_KEY no ambiente. n8n em http://localhost:5678 (ou N8N_URL).
import { writeFileSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AGENTES, supervisorBriefing, supervisorRevisao, COORDENADOR_PLANO, COORDENADOR_RELATORIO, MUSE_MENSAGEM } from './prompts.mjs';
import * as C from './codigos.mjs';
import * as M from './muse.mjs';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const N8N = (process.env.N8N_URL || 'http://localhost:5678').replace(/\/$/, '');
const KEY = process.env.N8N_API_KEY;
const SO_JSON = process.argv.includes('--so-json');
const TAG = 'Direct Response';
const PREFIXO = 'Direct Response · ';
// Modelo de texto dos agentes e do supervisor: Muse Spark, pela Meta Model API (compatível com OpenAI).
// O id do modelo vem da documentação pública de set/2026 (não conferido numa chamada real); troque por DR_MODELO_TEXTO se mudar.
const MODELO_TEXTO = process.env.DR_MODELO_TEXTO || 'muse-spark-1.3';
const MUSE_BASE_URL = 'https://api.meta.ai/v1';
// Onde o workflow 99 Erros grava um arquivo por erro (pasta que o n8n pode escrever)
const PASTA_ERROS = process.env.DR_PASTA_ERROS || 'C:\\Users\\italo\\Downloads\\claude\\canal-dark-n8n\\data\\direct-response\\erros';
// Repetições: nós de modelo (Muse) e leituras HTTP tentam 3 vezes, 5 s entre tentativas
const RETRY = { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000 };

// ---------- API ----------
async function api(method, path, body) {
  const r = await fetch(N8N + '/api/v1' + path, {
    method, headers: { 'X-N8N-API-KEY': KEY, 'content-type': 'application/json', accept: 'application/json' },
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await r.text();
  if (!r.ok) throw new Error(`${method} ${path} -> ${r.status}: ${t.slice(0, 500)}`);
  return t ? JSON.parse(t) : {};
}
async function listarTudo(path) {
  let out = [], cursor;
  do {
    const r = await api('GET', path + (path.includes('?') ? '&' : '?') + 'limit=100' + (cursor ? '&cursor=' + cursor : ''));
    out = out.concat(r.data || []); cursor = r.nextCursor;
  } while (cursor);
  return out;
}

// ---------- credenciais (placeholders; o usuário cola as chaves no n8n) ----------
const CREDS = {
  // Muse (Meta Model API): agentes, supervisor e Muse do WhatsApp. Credencial do tipo OpenAI com o endereço da Meta.
  muse: { name: 'DR · Meta Muse', type: 'openAiApi', data: { apiKey: 'COLE_AQUI_A_CHAVE_DA_META_MODEL_API', url: MUSE_BASE_URL } },
  // xAI: só reserva para imagens (config.provedor_imagem = 'xai')
  xai: { name: 'DR · xAI Grok', type: 'xAiApi', data: { apiKey: 'COLE_AQUI_A_CHAVE_DA_XAI' } },
  meta: { name: 'DR · Meta (token de sistema)', type: 'facebookGraphApi', data: { accessToken: 'COLE_AQUI_O_TOKEN_DA_META' } },
  hotmart: { name: 'DR · Hotmart', type: 'httpCustomAuth', data: { json: JSON.stringify({ headers: { Authorization: 'Basic COLE_AQUI_O_BASIC_DA_HOTMART' }, qs: { client_id: 'COLE_AQUI_O_CLIENT_ID', client_secret: 'COLE_AQUI_O_CLIENT_SECRET' } }) } },
  // Opcional: só é usada se config.netlify_site_id estiver preenchido
  netlify: { name: 'DR · Netlify', type: 'httpHeaderAuth', data: { name: 'Authorization', value: 'Bearer COLE_AQUI_O_TOKEN_DO_NETLIFY' } },
  // Muse no WhatsApp (Cloud API): envio com o token do usuário do sistema; o gatilho usa o App ID e o App Secret do app da Meta
  whatsapp: { name: 'DR · WhatsApp (envio)', type: 'httpHeaderAuth', data: { name: 'Authorization', value: 'Bearer COLE_AQUI_O_TOKEN_DO_WHATSAPP' } },
  whatsappGatilho: { name: 'DR · WhatsApp (gatilho)', type: 'whatsAppTriggerApi', data: { clientId: 'COLE_AQUI_O_APP_ID', clientSecret: 'COLE_AQUI_O_APP_SECRET' } }
};
const credRef = {}; // chave -> {id, name}

async function garantirCredenciais() {
  let existentes = [];
  try { existentes = await listarTudo('/credentials'); } catch (e) { console.warn('não listou credenciais:', e.message); }
  for (const [k, c] of Object.entries(CREDS)) {
    const ja = existentes.find(x => x.name === c.name && x.type === c.type);
    if (ja) { credRef[k] = { id: ja.id, name: ja.name }; console.log('credencial já existe:', c.name); continue; }
    try {
      const r = await api('POST', '/credentials', c);
      credRef[k] = { id: r.id, name: r.name };
      console.log('credencial criada (placeholder):', c.name);
    } catch (e) {
      // Ex.: o esquema da credencial mudou nesta versão do n8n. O workflow sai sem credencial nesse nó; crie-a à mão com este nome.
      credRef[k] = { id: '', name: c.name };
      console.warn('NÃO criou a credencial', c.name, '— crie à mão no n8n com esse nome:', e.message);
    }
  }
}

// ---------- construtor de workflow ----------
class WF {
  constructor(name, nomesAntigos = []) { this.name = name; this.nomesAntigos = nomesAntigos; this.nodes = []; this.connections = {}; this.x = 0; this.errorWorkflow = null; }
  add(name, type, typeVersion, parameters, pos, extra = {}) {
    this.nodes.push({ id: randomUUID(), name, type, typeVersion, position: pos, parameters, ...extra });
    return name;
  }
  link(a, b, out = 0, kind = 'main', inIdx = 0) {
    this.connections[a] = this.connections[a] || {};
    this.connections[a][kind] = this.connections[a][kind] || [];
    while (this.connections[a][kind].length <= out) this.connections[a][kind].push([]);
    this.connections[a][kind][out].push({ node: b, type: kind, index: inIdx });
  }
  json() {
    const settings = { executionOrder: 'v1', saveManualExecutions: true, callerPolicy: 'workflowsFromSameOwner' };
    if (this.errorWorkflow) settings.errorWorkflow = this.errorWorkflow;
    return { name: this.name, nodes: this.nodes, connections: this.connections, settings };
  }
}

const code = (wf, name, js, pos, extra) => wf.add(name, 'n8n-nodes-base.code', 2, { jsCode: js.trim() }, pos, extra);
const museModel = (wf, name, pos) => wf.add(name, '@n8n/n8n-nodes-langchain.lmChatOpenAi', 1.2,
  { model: { __rl: true, mode: 'id', value: MODELO_TEXTO }, options: { temperature: 0.2 } }, pos, { credentials: { openAiApi: credRef.muse } });
// onError: 'continueErrorOutput' cria a saída 1 (erro), ligada ao nó "Falha do modelo" da etapa;
// no coordenador usa 'continueRegularOutput' para a rodada seguir até o relatório.
const agente = (wf, name, sistema, texto, pos, onError = 'continueErrorOutput') => wf.add(name, '@n8n/n8n-nodes-langchain.agent', 2.2,
  { promptType: 'define', text: '=' + texto, options: { systemMessage: sistema, maxIterations: 4 } }, pos, { ...RETRY, onError });
const sticky = (wf, name, content, pos, w = 420, h = 260, color = 5) =>
  wf.add(name, 'n8n-nodes-base.stickyNote', 1, { content, width: w, height: h, color }, pos);

// retry: por padrão só leituras (GET). POST de criação na Meta NUNCA repete (evita duplicar; regra 4 da seção 13 do plano).
// binario: nome do campo binário enviado como corpo (zip do Netlify); multipart: [campo do formulário, campo binário] (imagem na Meta)
function http(wf, name, pos, { method = 'GET', url, cred, qsJson, headers, bodyJson, texto = false, full = false, retry = method === 'GET', paginarCursor = false, binario, multipart }) {
  const p = { method, url: '=' + url, options: {} };
  if (cred === 'meta') { p.authentication = 'predefinedCredentialType'; p.nodeCredentialType = 'facebookGraphApi'; }
  if (cred === 'xai') { p.authentication = 'predefinedCredentialType'; p.nodeCredentialType = 'xAiApi'; }
  if (cred === 'muse') { p.authentication = 'predefinedCredentialType'; p.nodeCredentialType = 'openAiApi'; }
  if (cred === 'whatsapp') { p.authentication = 'genericCredentialType'; p.genericAuthType = 'httpHeaderAuth'; }
  if (cred === 'hotmart') { p.authentication = 'genericCredentialType'; p.genericAuthType = 'httpCustomAuth'; }
  if (cred === 'netlify') { p.authentication = 'genericCredentialType'; p.genericAuthType = 'httpHeaderAuth'; }
  if (qsJson) { p.sendQuery = true; p.specifyQuery = 'json'; p.jsonQuery = '=' + qsJson; }
  if (headers) { p.sendHeaders = true; p.headerParameters = { parameters: headers.map(([n, v]) => ({ name: n, value: v })) }; }
  if (bodyJson) { p.sendBody = true; p.specifyBody = 'json'; p.jsonBody = '=' + bodyJson; }
  if (binario) { p.sendBody = true; p.contentType = 'binaryData'; p.inputDataFieldName = binario; }
  if (multipart) { p.sendBody = true; p.contentType = 'multipart-form-data'; p.bodyParameters = { parameters: [{ parameterType: 'formBinaryData', name: multipart[0], inputDataFieldName: multipart[1] }] }; }
  if (texto || full) p.options.response = { response: { fullResponse: full, neverError: true, responseFormat: texto ? 'text' : 'json' } };
  p.options.timeout = 60000;
  if (paginarCursor) {
    // Graph API: segue paging.cursors.after até não haver paging.next (no máximo 25 páginas)
    p.options.pagination = { pagination: {
      paginationMode: 'updateAParameterInEachRequest',
      parameters: { parameters: [{ type: 'qs', name: 'after', value: '={{ $response.body.paging && $response.body.paging.cursors ? $response.body.paging.cursors.after : "" }}' }] },
      paginationCompleteWhen: 'other',
      completeExpression: '={{ !$response.body.paging || !$response.body.paging.next }}',
      limitPagesFetched: true, maxRequests: 25
    } };
  }
  const extra = { onError: 'continueRegularOutput', alwaysOutputData: true, ...(retry ? RETRY : {}) };
  if (cred === 'meta') extra.credentials = { facebookGraphApi: credRef.meta };
  if (cred === 'xai') extra.credentials = { xAiApi: credRef.xai };
  if (cred === 'muse') extra.credentials = { openAiApi: credRef.muse };
  if (cred === 'whatsapp') extra.credentials = { httpHeaderAuth: credRef.whatsapp };
  if (cred === 'hotmart') extra.credentials = { httpCustomAuth: credRef.hotmart };
  if (cred === 'netlify') extra.credentials = { httpHeaderAuth: credRef.netlify };
  return wf.add(name, 'n8n-nodes-base.httpRequest', 4.2, p, pos, extra);
}

function ifTrue(wf, name, expr, pos) {
  return wf.add(name, 'n8n-nodes-base.if', 2.2, {
    conditions: {
      options: { caseSensitive: true, leftValue: '', typeValidation: 'loose', version: 2 },
      conditions: [{ id: randomUUID(), leftValue: '=' + expr, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }],
      combinator: 'and'
    },
    looseTypeValidation: true, options: {}
  }, pos);
}

const sub = (s, map) => Object.entries(map).reduce((a, [k, v]) => a.split(k).join(v), s);

// Publicação no Netlify (opcional): antes -> IF netlify_site_id -> zip -> POST deploy -> espera -> confere -> depois.
// Sem netlify_site_id, vai direto para "depois". Devolve o x livre seguinte.
function deployNetlify(wf, antes, origemHtml, depois, x, y) {
  ifTrue(wf, 'Netlify configurado?', "{{ !!$('Entrada').first().json.config.netlify_site_id }}", [x, y]);
  code(wf, 'Preparar deploy', sub(C.PREPARAR_DEPLOY, { __ORIGEM__: origemHtml }), [x + 220, y - 200]);
  wf.add('HTML → index.html', 'n8n-nodes-base.convertToFile', 1.1, { operation: 'toText', sourceProperty: 'html', options: { fileName: 'index.html' } }, [x + 440, y - 200]);
  wf.add('Compactar (zip)', 'n8n-nodes-base.compression', 1.1, { operation: 'compress', binaryPropertyName: 'data', outputFormat: 'zip', fileName: 'site.zip', binaryPropertyOutput: 'data' }, [x + 660, y - 200]);
  http(wf, 'Netlify · publicar', [x + 880, y - 200], { method: 'POST', url: "https://api.netlify.com/api/v1/sites/{{ $('Entrada').first().json.config.netlify_site_id }}/deploys", cred: 'netlify',
    headers: [['Content-Type', 'application/zip']], binario: 'data' });
  wf.add('Esperar publicação', 'n8n-nodes-base.wait', 1.1, { resume: 'timeInterval', amount: 20, unit: 'seconds' }, [x + 1100, y - 200], { webhookId: randomUUID() });
  http(wf, 'Netlify · conferir deploy', [x + 1320, y - 200], { url: "https://api.netlify.com/api/v1/deploys/{{ $('Netlify · publicar').first().json.id || 'sem-id' }}", cred: 'netlify' });
  wf.link(antes, 'Netlify configurado?');
  wf.link('Netlify configurado?', 'Preparar deploy', 0); wf.link('Preparar deploy', 'HTML → index.html'); wf.link('HTML → index.html', 'Compactar (zip)');
  wf.link('Compactar (zip)', 'Netlify · publicar'); wf.link('Netlify · publicar', 'Esperar publicação'); wf.link('Esperar publicação', 'Netlify · conferir deploy');
  wf.link('Netlify · conferir deploy', depois); wf.link('Netlify configurado?', depois, 1);
  return x + 1540;
}

// Abertura padrão: Entrada -> Pré-requisitos -> IF -> (false) Bloqueado
function abertura(wf, chave, preReqBody) {
  const a = AGENTES[chave];
  wf.add('Entrada', 'n8n-nodes-base.executeWorkflowTrigger', 1.1, { inputSource: 'passthrough' }, [0, 300]);
  code(wf, 'Pré-requisitos', sub(C.preReq(preReqBody), { __ETAPA__: chave }), [220, 300]);
  ifTrue(wf, 'Pode rodar?', '{{ $json.ok }}', [440, 300]);
  code(wf, 'Bloqueado / pulada', sub(C.BLOQUEADO, { __ETAPA__: chave, __AGENTE__: a.nome }), [660, 520]);
  wf.link('Entrada', 'Pré-requisitos'); wf.link('Pré-requisitos', 'Pode rodar?');
  wf.link('Pode rodar?', 'Bloqueado / pulada', 1);
  sticky(wf, 'Sobre este agente', `## ${a.nome} (${a.papel})\n${a.descricao}\n\n**Fluxo:** integração → Muse orienta → ${a.nome} trabalha → verificações por código → Muse supervisiona → saída para o Coordenador.\n\nO prompt completo com as regras está no nó **Agente · ${a.nome}** (System Message).`, [-40, -40], 520, 300, 4);
  return 'Pode rodar?';
}

// Fechamento padrão: Dados da etapa -> Muse briefing -> Agente -> [pós...] -> Muse revisão -> Saída
// pos: lista de nomes já criados que formam a cadeia após o agente (o último precisa devolver {saida, verificacoes})
function fechamento(wf, chave, x0, montarPos) {
  const a = AGENTES[chave];
  const y = 300;
  const agenteNome = 'Agente · ' + a.nome;
  museModel(wf, 'Muse (modelo)', [x0 + 340, y + 260]);
  agente(wf, 'Muse · briefing', supervisorBriefing(chave),
    "{{ 'CONFIGURAÇÃO:\\n' + JSON.stringify($('Entrada').first().json.config) + '\\n\\nESTADO DO PROJETO (resumo):\\n' + JSON.stringify($('Entrada').first().json.estado || {}).slice(0, 6000) + '\\n\\nDADOS DA INTEGRAÇÃO:\\n' + JSON.stringify($('Dados da etapa').first().json).slice(0, 15000) }}",
    [x0, y]);
  agente(wf, agenteNome, a.sistema,
    "{{ 'BRIEFING DA MUSE (supervisora):\\n' + $json.output + '\\n\\nCONFIGURAÇÃO:\\n' + JSON.stringify($('Entrada').first().json.config) + '\\n\\nDADOS DA INTEGRAÇÃO:\\n' + JSON.stringify($('Dados da etapa').first().json.dados).slice(0, 40000) }}",
    [x0 + 300, y]);
  wf.link('Dados da etapa', 'Muse · briefing');
  wf.link('Muse · briefing', agenteNome);
  wf.link('Muse (modelo)', 'Muse · briefing', 0, 'ai_languageModel');
  wf.link('Muse (modelo)', agenteNome, 0, 'ai_languageModel');
  const { primeiro, ultimo, xFim } = montarPos(x0 + 600, y, agenteNome);
  wf.link(agenteNome, primeiro);
  agente(wf, 'Muse · supervisão', supervisorRevisao(chave),
    "{{ 'DADOS BRUTOS DA INTEGRAÇÃO:\\n' + JSON.stringify($('Dados da etapa').first().json.dados).slice(0, 20000) + '\\n\\nVERIFICAÇÕES AUTOMÁTICAS (código):\\n' + JSON.stringify(Object.assign({}, $('Dados da etapa').first().json.verificacoes, $('" + ultimo + "').first().json.verificacoes)) + '\\n\\nSAÍDA DO AGENTE:\\n' + JSON.stringify($('" + ultimo + "').first().json.saida).slice(0, 25000) }}",
    [xFim, y]);
  museModel(wf, 'Muse (modelo) supervisor', [xFim + 40, y + 260]);
  wf.link('Muse (modelo) supervisor', 'Muse · supervisão', 0, 'ai_languageModel');
  wf.link(ultimo, 'Muse · supervisão');
  code(wf, 'Saída da etapa', sub(C.SAIDA, { __ETAPA__: chave, __AGENTE__: a.nome, __POS__: ultimo }), [xFim + 300, y]);
  wf.link('Muse · supervisão', 'Saída da etapa');
  // Falha do modelo: depois de 3 tentativas, a etapa reprova com motivo (a rodada segue até o relatório)
  code(wf, 'Falha do modelo', sub(C.FALHA_MODELO, { __ETAPA__: chave, __AGENTE__: a.nome }), [xFim + 300, y + 300]);
  for (const n of ['Muse · briefing', agenteNome, 'Muse · supervisão']) wf.link(n, 'Falha do modelo', 1);
}

const posSimples = (wf, nomePos, js) => (x, y) => { code(wf, nomePos, js, [x, y]); return { primeiro: nomePos, ultimo: nomePos, xFim: x + 260 }; };

// ---------- 7 etapas ----------
function wfRadar() {
  const wf = new WF(PREFIXO + '01 Radar (minerador)');
  const ok = abertura(wf, 'radar', `if (!(cfg.termos_busca || []).length && !(cfg.ofertas_br || []).length) faltando.push('termos_busca ou ofertas_br');
if (!cfg.pais_destino) faltando.push('pais_destino');`);
  code(wf, 'Consultas → itens', C.RADAR_ITENS, [660, 300]);
  http(wf, 'Meta Ad Library · país de destino', [880, 300], { url: '{{ $json.url }}', cred: 'meta', qsJson: '{{ JSON.stringify($json.qs) }}', paginarCursor: true });
  code(wf, 'Dados da etapa', C.RADAR_DADOS, [1100, 300]);
  wf.link(ok, 'Consultas → itens', 0); wf.link('Consultas → itens', 'Meta Ad Library · país de destino'); wf.link('Meta Ad Library · país de destino', 'Dados da etapa');
  fechamento(wf, 'radar', 1320, posSimples(wf, 'Conferência pós-agente', C.POS_SIMPLES));
  return wf;
}

function wfHeadline() {
  const wf = new WF(PREFIXO + '02 Headline Killer (copywriter)');
  const ok = abertura(wf, 'headline', `if (cfg.copy_aprovada === true && cfg.copy_aprovada_hash && estado.headline && estado.headline.saida_hash === cfg.copy_aprovada_hash) return [{ json: { ok: false, pulada: true, congelada: true, versao: cfg.copy_aprovada_hash, faltando: [] } }];
if (!(cfg.oferta_escolhida && cfg.oferta_escolhida.url_pagina_original)) faltando.push('oferta_escolhida.url_pagina_original (o dono escolhe a oferta)');
if (!cfg.idioma) faltando.push('idioma');`);
  http(wf, 'Página original · baixar', [660, 300], { url: "{{ $('Entrada').first().json.config.oferta_escolhida.url_pagina_original }}", texto: true });
  code(wf, 'Dados da etapa', C.HEADLINE_DADOS, [880, 300]);
  wf.link(ok, 'Página original · baixar', 0); wf.link('Página original · baixar', 'Dados da etapa');
  fechamento(wf, 'headline', 1100, posSimples(wf, 'Conferência pós-agente', C.HEADLINE_POS));
  return wf;
}

function wfConstrutor() {
  const wf = new WF(PREFIXO + '03 Construtor (página)');
  const ok = abertura(wf, 'construtor', `if (cfg.copy_aprovada !== true) faltando.push('copy_aprovada = true (aprovação do dono)');
if (!(estado.headline && estado.headline.saida)) faltando.push('entrega do Headline Killer');
else if (!cfg.copy_aprovada_hash || estado.headline.saida_hash !== cfg.copy_aprovada_hash) faltando.push('copy_aprovada_hash igual à versão da copy (' + (estado.headline.saida_hash || 'sem versão') + '): só a versão aprovada vira página');
if (!cfg.pixel_id) faltando.push('pixel_id');
if (!cfg.pasta_saida) faltando.push('pasta_saida');`);
  code(wf, 'Dados da etapa', C.CONSTRUTOR_DADOS, [660, 300]);
  wf.link(ok, 'Dados da etapa', 0);
  fechamento(wf, 'construtor', 880, (x, y) => {
    code(wf, 'Montar HTML final', C.CONSTRUTOR_HTML, [x, y]);
    wf.add('HTML → arquivo', 'n8n-nodes-base.convertToFile', 1.1, { operation: 'toText', sourceProperty: 'html', options: { fileName: 'index.html' } }, [x + 220, y]);
    wf.add('Gravar index.html', 'n8n-nodes-base.readWriteFile', 1, { operation: 'write', fileName: "={{ $('Montar HTML final').first().json.arquivo }}", dataPropertyName: 'data', options: {} }, [x + 440, y], { onError: 'continueRegularOutput' });
    const x2 = deployNetlify(wf, 'Gravar index.html', 'Montar HTML final', 'URL da página', x + 660, y);
    code(wf, 'URL da página', C.URL_DA_PAGINA, [x2, y]);
    http(wf, 'Página publicada · baixar', [x2 + 220, y], { url: "{{ $('URL da página').first().json.url || 'http://invalid.local' }}", texto: true, full: true });
    http(wf, 'Pixel · último disparo', [x2 + 440, y], { url: "https://graph.facebook.com/{{ $('Entrada').first().json.config.graph_version }}/{{ $('Entrada').first().json.config.pixel_id }}", cred: 'meta', qsJson: "{{ JSON.stringify({ fields: 'name,last_fired_time,is_unavailable' }) }}" });
    code(wf, 'Conferência do PageView', C.CONSTRUTOR_PAGEVIEW, [x2 + 660, y]);
    wf.link('Montar HTML final', 'HTML → arquivo'); wf.link('HTML → arquivo', 'Gravar index.html');
    wf.link('URL da página', 'Página publicada · baixar'); wf.link('Página publicada · baixar', 'Pixel · último disparo');
    wf.link('Pixel · último disparo', 'Conferência do PageView');
    return { primeiro: 'Montar HTML final', ultimo: 'Conferência do PageView', xFim: x2 + 880 };
  });
  return wf;
}

function wfFunil() {
  const wf = new WF(PREFIXO + '04 Funil (Hotmart)');
  const ok = abertura(wf, 'funil', `if (!String(cfg.preco_aprovado || '').trim()) faltando.push('preco_aprovado (o dono aprova o preço)');
if (!(estado.construtor && estado.construtor.saida && estado.construtor.saida.html)) faltando.push('página do Construtor');
if (!cfg.hotmart_checkout_url) faltando.push('hotmart_checkout_url');
if (!cfg.hotmart_product_id) faltando.push('hotmart_product_id');`);
  http(wf, 'Hotmart · token', [660, 300], { method: 'POST', url: 'https://api-sec-vlc.hotmart.com/security/oauth/token?grant_type=client_credentials', cred: 'hotmart' });
  const bearer = [['Authorization', "=Bearer {{ $('Hotmart · token').first().json.access_token }}"]];
  http(wf, 'Hotmart · produtos', [880, 300], { url: 'https://developers.hotmart.com/products/api/v1/products', headers: bearer,
    qsJson: "{{ JSON.stringify({ id: $('Entrada').first().json.config.hotmart_product_id }) }}" });
  // Preço e moeda ficam na oferta (G-01): GET /products/{ucode}/offers
  http(wf, 'Hotmart · ofertas', [1100, 300], { url: "https://developers.hotmart.com/products/api/v1/products/{{ ((($json.items || []).find(p => String(p.id) === String($('Entrada').first().json.config.hotmart_product_id) || String(p.ucode) === String($('Entrada').first().json.config.hotmart_product_id))) || {}).ucode || 'produto-nao-encontrado' }}/offers", headers: bearer });
  http(wf, 'Checkout · conferir', [1320, 300], { url: "{{ $('Entrada').first().json.config.hotmart_checkout_url }}", texto: true, full: true });
  code(wf, 'Dados da etapa', C.FUNIL_DADOS, [1540, 300]);
  wf.link(ok, 'Hotmart · token', 0); wf.link('Hotmart · token', 'Hotmart · produtos'); wf.link('Hotmart · produtos', 'Hotmart · ofertas'); wf.link('Hotmart · ofertas', 'Checkout · conferir'); wf.link('Checkout · conferir', 'Dados da etapa');
  fechamento(wf, 'funil', 1760, (x, y) => {
    code(wf, 'Link do checkout nos botões', C.FUNIL_LINK, [x, y]);
    wf.add('HTML → arquivo', 'n8n-nodes-base.convertToFile', 1.1, { operation: 'toText', sourceProperty: 'html', options: { fileName: 'index.html' } }, [x + 220, y]);
    wf.add('Regravar index.html', 'n8n-nodes-base.readWriteFile', 1, { operation: 'write', fileName: "={{ $('Link do checkout nos botões').first().json.arquivo }}", dataPropertyName: 'data', options: {} }, [x + 440, y], { onError: 'continueRegularOutput' });
    const x2 = deployNetlify(wf, 'Regravar index.html', 'Link do checkout nos botões', 'Conferência pós-agente', x + 660, y);
    code(wf, 'Conferência pós-agente', C.FUNIL_FIM, [x2, y]);
    wf.link('Link do checkout nos botões', 'HTML → arquivo'); wf.link('HTML → arquivo', 'Regravar index.html');
    return { primeiro: 'Link do checkout nos botões', ultimo: 'Conferência pós-agente', xFim: x2 + 220 };
  });
  return wf;
}

function wfClaquete() {
  const wf = new WF(PREFIXO + '05 Claquete (criativos)');
  const ok = abertura(wf, 'claquete', `if (cfg.criativos_aprovados === true && cfg.criativos_aprovados_hash && estado.claquete && estado.claquete.saida_hash === cfg.criativos_aprovados_hash) return [{ json: { ok: false, pulada: true, congelada: true, versao: cfg.criativos_aprovados_hash, faltando: [] } }];
if (cfg.copy_aprovada !== true) faltando.push('copy_aprovada = true (roteiros aprovados)');
if (!(estado.headline && estado.headline.saida)) faltando.push('roteiros do Headline Killer');
else if (!cfg.copy_aprovada_hash || estado.headline.saida_hash !== cfg.copy_aprovada_hash) faltando.push('copy_aprovada_hash igual à versão da copy (' + (estado.headline.saida_hash || 'sem versão') + ')');`);
  code(wf, 'Dados da etapa', C.CLAQUETE_DADOS, [660, 300]);
  wf.link(ok, 'Dados da etapa', 0);
  fechamento(wf, 'claquete', 880, (x, y) => {
    code(wf, 'Imagens → itens', C.CLAQUETE_ITENS, [x, y]);
    // Provedor de imagem: Muse Image (padrão) ou xAI (reserva), escolhido em config.provedor_imagem.
    // O caminho /images/generations da Meta segue o padrão OpenAI e não foi conferido numa chamada real.
    ifTrue(wf, 'Imagem pela xAI?', "{{ $('Entrada').first().json.config.provedor_imagem === 'xai' }}", [x + 220, y]);
    http(wf, 'Muse · gerar imagem', [x + 440, y + 120], { method: 'POST', url: MUSE_BASE_URL + '/images/generations', cred: 'muse',
      bodyJson: "{{ JSON.stringify({ model: $('Entrada').first().json.config.modelo_imagem || 'muse-image-1.0', prompt: $json.prompt, n: 1, response_format: 'b64_json' }) }}" });
    http(wf, 'xAI · gerar imagem', [x + 440, y - 120], { method: 'POST', url: 'https://api.x.ai/v1/images/generations', cred: 'xai',
      bodyJson: "{{ JSON.stringify({ model: $('Entrada').first().json.config.modelo_imagem_xai || 'grok-2-image', prompt: $json.prompt, n: 1, response_format: 'b64_json' }) }}" });
    // O link da imagem expira: a imagem é gravada no disco (pasta_saida\<slug>\criativos) e é esse arquivo que o Tráfego sobe na Meta
    code(wf, 'Imagens → arquivos', C.CLAQUETE_ARQUIVOS, [x + 660, y]);
    wf.add('Gravar criativos', 'n8n-nodes-base.readWriteFile', 1, { operation: 'write', fileName: '={{ $json.arquivo }}', dataPropertyName: 'data', options: {} }, [x + 880, y], { onError: 'continueRegularOutput', alwaysOutputData: true });
    code(wf, 'Conferência pós-agente', C.CLAQUETE_POS, [x + 1100, y]);
    wf.link('Imagens → itens', 'Imagem pela xAI?');
    wf.link('Imagem pela xAI?', 'xAI · gerar imagem', 0); wf.link('Imagem pela xAI?', 'Muse · gerar imagem', 1);
    wf.link('xAI · gerar imagem', 'Imagens → arquivos'); wf.link('Muse · gerar imagem', 'Imagens → arquivos');
    wf.link('Imagens → arquivos', 'Gravar criativos'); wf.link('Gravar criativos', 'Conferência pós-agente');
    sticky(wf, 'Vídeos', '### Vídeos\nA Claquete devolve o plano de cada vídeo (cenas, texto na tela, locução). Para renderizar, ligue aqui o gerador de vídeo que preferir (fal.ai, Higgsfield ou o estúdio de vídeo local) com os campos de `saida.plano.videos`.', [x + 180, y + 260], 380, 200, 6);
    return { primeiro: 'Imagens → itens', ultimo: 'Conferência pós-agente', xFim: x + 1320 };
  });
  return wf;
}

function wfRevisor() {
  const wf = new WF(PREFIXO + '06 Revisor');
  const ok = abertura(wf, 'revisor', `if (!cfg.url_pagina_publicada) faltando.push('url_pagina_publicada');
if (!cfg.hotmart_checkout_url) faltando.push('hotmart_checkout_url');
if (!cfg.pixel_id) faltando.push('pixel_id');`);
  http(wf, 'Revisor · página no ar', [660, 300], { url: "{{ $('Entrada').first().json.config.url_pagina_publicada }}", texto: true, full: true });
  http(wf, 'Revisor · checkout', [880, 300], { url: "{{ $('Entrada').first().json.config.hotmart_checkout_url }}", texto: true, full: true });
  http(wf, 'Revisor · pixel', [1100, 300], { url: "https://graph.facebook.com/{{ $('Entrada').first().json.config.graph_version }}/{{ $('Entrada').first().json.config.pixel_id }}", cred: 'meta', qsJson: "{{ JSON.stringify({ fields: 'name,last_fired_time' }) }}" });
  code(wf, 'Dados da etapa', C.REVISOR_DADOS, [1320, 300]);
  wf.link(ok, 'Revisor · página no ar', 0); wf.link('Revisor · página no ar', 'Revisor · checkout'); wf.link('Revisor · checkout', 'Revisor · pixel'); wf.link('Revisor · pixel', 'Dados da etapa');
  fechamento(wf, 'revisor', 1540, posSimples(wf, 'Conferência pós-agente', C.REVISOR_POS));
  return wf;
}

function wfTrafego() {
  const wf = new WF(PREFIXO + '07 Tráfego (gestor, sempre PAUSADO)');
  const ok = abertura(wf, 'trafego', `if (!(estado.revisor && estado.revisor.aprovado === true && !estado.revisor.de_rodada_anterior)) faltando.push('aprovação do Revisor nesta rodada');
if (!/^act_\\d+$/.test(String(cfg.ad_account_id || ''))) faltando.push('ad_account_id no formato act_123');
if (!cfg.pixel_id) faltando.push('pixel_id');
if (!(Number(cfg.orcamento_diario_centavos) > 0)) faltando.push('orcamento_diario_centavos');
const UE = ['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE'];
if (UE.includes(String(cfg.pais_destino || '').toUpperCase()) && !(cfg.dsa_pagador && cfg.dsa_beneficiario)) faltando.push('dsa_pagador e dsa_beneficiario (exigidos pela Meta para anunciar na UE)');
if (!/^\\d+$/.test(String(cfg.facebook_page_id || ''))) faltando.push('facebook_page_id (página do Facebook que assina os anúncios)');
if (!cfg.url_pagina_publicada) faltando.push('url_pagina_publicada (ou netlify_site_id para o Construtor publicar)');
const imgs = ((estado.claquete && estado.claquete.saida && estado.claquete.saida.imagens_geradas) || []).filter(i => i && i.arquivo);
if (!imgs.length) faltando.push('imagens da Claquete gravadas no disco');
if (!(cfg.criativos_aprovados === true && cfg.criativos_aprovados_hash && estado.claquete && estado.claquete.saida_hash === cfg.criativos_aprovados_hash)) faltando.push('criativos_aprovados = true e criativos_aprovados_hash igual à versão dos criativos (' + ((estado.claquete && estado.claquete.saida_hash) || 'sem versão') + ')');`);
  code(wf, 'Dados da etapa', C.TRAFEGO_DADOS, [660, 300]);
  wf.link(ok, 'Dados da etapa', 0);
  const g = "https://graph.facebook.com/{{ $('Entrada').first().json.config.graph_version }}";
  fechamento(wf, 'trafego', 880, (x, y) => {
    code(wf, 'Payload PAUSADO', C.TRAFEGO_PAYLOAD, [x, y - 200]);
    // Idempotência: procura a campanha pelo nome antes de criar
    http(wf, 'Meta · buscar campanha', [x, y], { url: g + "/{{ $('Entrada').first().json.config.ad_account_id }}/campaigns", cred: 'meta',
      qsJson: "{{ JSON.stringify({ fields: 'id,name,status,effective_status', limit: 500 }) }}" });
    code(wf, 'Campanha existente', C.TRAFEGO_EXISTENTE, [x + 110, y + 150]);
    ifTrue(wf, 'Campanha já existe?', '{{ $json.existe === true }}', [x + 110, y + 300]);
    http(wf, 'Meta · conjuntos existentes', [x + 330, y + 400], { url: g + "/{{ $json.campanha.id }}/adsets", cred: 'meta', qsJson: "{{ JSON.stringify({ fields: 'id,name,status,effective_status', limit: 100 }) }}" });
    code(wf, 'Reusar campanha', C.TRAFEGO_REUSAR, [x + 550, y + 400]);
    http(wf, 'Meta · conferir status (existente)', [x + 770, y + 400], { url: g + '/{{ $json.id }}', cred: 'meta', qsJson: "{{ JSON.stringify({ fields: 'id,name,status,effective_status' }) }}" });
    http(wf, 'Meta · criar campanha (PAUSED)', [x + 220, y], { method: 'POST', url: g + "/{{ $('Entrada').first().json.config.ad_account_id }}/campaigns", cred: 'meta',
      bodyJson: "{{ JSON.stringify(Object.assign({}, $('Payload PAUSADO').first().json.campanha, { status: 'PAUSED' })) }}" });
    code(wf, 'Conjuntos → itens', C.TRAFEGO_CONJUNTOS, [x + 440, y]);
    http(wf, 'Meta · criar conjunto (PAUSED)', [x + 660, y], { method: 'POST', url: g + "/{{ $('Entrada').first().json.config.ad_account_id }}/adsets", cred: 'meta',
      bodyJson: "{{ JSON.stringify(Object.assign({}, $json.body, { status: 'PAUSED' })) }}" });
    // Anúncios (só no caminho de criação): imagem aprovada -> /adimages -> criativo -> anúncio PAUSED em cada conjunto
    const act = g + "/{{ $('Entrada').first().json.config.ad_account_id }}";
    code(wf, 'Criativos → arquivos', C.TRAFEGO_CRIATIVOS_ARQUIVOS, [x + 880, y]);
    wf.add('Criativo · ler arquivo', 'n8n-nodes-base.readWriteFile', 1, { operation: 'read', fileSelector: '={{ $json.arquivo }}', options: {} }, [x + 1100, y], { onError: 'continueRegularOutput', alwaysOutputData: true });
    http(wf, 'Meta · subir imagem', [x + 1320, y], { method: 'POST', url: act + '/adimages', cred: 'meta', multipart: ['filename', 'data'] });
    code(wf, 'Anúncios → criativos', C.TRAFEGO_CRIATIVOS, [x + 1540, y]);
    http(wf, 'Meta · criar criativo', [x + 1760, y], { method: 'POST', url: act + '/adcreatives', cred: 'meta', bodyJson: "{{ JSON.stringify($json.criativo || {}) }}" });
    code(wf, 'Anúncios → itens', C.TRAFEGO_ANUNCIOS, [x + 1980, y]);
    http(wf, 'Meta · criar anúncio (PAUSED)', [x + 2200, y], { method: 'POST', url: act + '/ads', cred: 'meta', bodyJson: "{{ JSON.stringify(Object.assign({}, $json.body || {}, { status: 'PAUSED' })) }}" });
    code(wf, 'IDs criados', C.TRAFEGO_IDS, [x + 2420, y]);
    http(wf, 'Meta · reforçar PAUSED', [x + 2640, y], { method: 'POST', url: g + '/{{ $json.id }}', cred: 'meta', bodyJson: "{{ JSON.stringify({ status: 'PAUSED' }) }}" });
    http(wf, 'Meta · conferir status', [x + 2860, y], { url: g + "/{{ $('IDs criados').all()[$itemIndex].json.id }}", cred: 'meta', qsJson: "{{ JSON.stringify({ fields: 'id,name,status,effective_status' }) }}" });
    code(wf, 'Conferência PAUSADO', C.TRAFEGO_POS, [x + 3080, y]);
    wf.link('Payload PAUSADO', 'Meta · buscar campanha'); wf.link('Meta · buscar campanha', 'Campanha existente'); wf.link('Campanha existente', 'Campanha já existe?');
    wf.link('Campanha já existe?', 'Meta · conjuntos existentes', 0); wf.link('Meta · conjuntos existentes', 'Reusar campanha');
    wf.link('Reusar campanha', 'Meta · conferir status (existente)'); wf.link('Meta · conferir status (existente)', 'Conferência PAUSADO');
    wf.link('Campanha já existe?', 'Meta · criar campanha (PAUSED)', 1); wf.link('Meta · criar campanha (PAUSED)', 'Conjuntos → itens');
    wf.link('Conjuntos → itens', 'Meta · criar conjunto (PAUSED)'); wf.link('Meta · criar conjunto (PAUSED)', 'Criativos → arquivos');
    wf.link('Criativos → arquivos', 'Criativo · ler arquivo'); wf.link('Criativo · ler arquivo', 'Meta · subir imagem'); wf.link('Meta · subir imagem', 'Anúncios → criativos');
    wf.link('Anúncios → criativos', 'Meta · criar criativo'); wf.link('Meta · criar criativo', 'Anúncios → itens'); wf.link('Anúncios → itens', 'Meta · criar anúncio (PAUSED)');
    wf.link('Meta · criar anúncio (PAUSED)', 'IDs criados');
    wf.link('IDs criados', 'Meta · reforçar PAUSED'); wf.link('Meta · reforçar PAUSED', 'Meta · conferir status'); wf.link('Meta · conferir status', 'Conferência PAUSADO');
    sticky(wf, 'Trava PAUSADO', '### Nunca ativa nada\n1. O nó **Payload PAUSADO** quebra a execução se qualquer status for diferente de PAUSED.\n2. Os nós de criação (campanha, conjuntos e anúncios) forçam `status: PAUSED` no corpo; **Anúncios → itens** também quebra se achar outro status.\n3. **Reforçar PAUSED** manda PAUSED de novo para cada ID criado.\n4. **Conferir status** lê da API e a etapa só aprova se tudo estiver pausado.\n5. **Buscar campanha** procura pelo nome antes de criar: se já existe, reutiliza e não mexe em nada (sem duplicar).\nQuem ativa é sempre o dono, no Gerenciador de Anúncios.', [x + 200, y - 300], 520, 240, 3);
    return { primeiro: 'Payload PAUSADO', ultimo: 'Conferência PAUSADO', xFim: x + 3300 };
  });
  return wf;
}

// ---------- Coordenador ----------
const ORDEM = [['radar', '01'], ['headline', '02'], ['construtor', '03'], ['funil', '04'], ['claquete', '05'], ['revisor', '06'], ['trafego', '07']];

function wfCoordenador(ids) {
  // Rodada manual de todas as etapas (sem WhatsApp). O fluxo do dia a dia é a Muse (10 e 11).
  const wf = new WF(PREFIXO + '00 Coordenador (manual)', [PREFIXO + '00 Coordenador (GROK BOT)']);
  wf.add('Iniciar rodada', 'n8n-nodes-base.manualTrigger', 1, {}, [0, 300]);
  code(wf, '⚙️ Configuração', C.CONFIG_PADRAO, [220, 300]);
  // Estado entre rodadas: <pasta_saida>\<slug>\estado.json (se não existir, começa vazio)
  code(wf, 'Arquivo de estado', C.COORD_ARQUIVO_ESTADO, [220, 520]);
  wf.add('Estado salvo · ler', 'n8n-nodes-base.readWriteFile', 1, { operation: 'read', fileSelector: '={{ $json.arquivo_estado }}', options: {} }, [440, 520], { onError: 'continueRegularOutput', alwaysOutputData: true });
  wf.add('Estado salvo · extrair', 'n8n-nodes-base.extractFromFile', 1, { operation: 'fromJson', binaryPropertyName: 'data', options: {} }, [660, 520], { onError: 'continueRegularOutput', alwaysOutputData: true });
  museModel(wf, 'Muse (modelo)', [920, 560]);
  agente(wf, 'Coordenador · plano', COORDENADOR_PLANO, "{{ 'CONFIGURAÇÃO DA RODADA:\\n' + JSON.stringify($('⚙️ Configuração').first().json) }}", [880, 300], 'continueRegularOutput');
  wf.link('Muse (modelo)', 'Coordenador · plano', 0, 'ai_languageModel');
  code(wf, 'Estado inicial', C.COORD_ESTADO_INICIAL, [1100, 300]);
  wf.link('Iniciar rodada', '⚙️ Configuração'); wf.link('⚙️ Configuração', 'Arquivo de estado'); wf.link('Arquivo de estado', 'Estado salvo · ler');
  wf.link('Estado salvo · ler', 'Estado salvo · extrair'); wf.link('Estado salvo · extrair', 'Coordenador · plano'); wf.link('Coordenador · plano', 'Estado inicial');
  sticky(wf, 'Como usar', `## Time Direct Response — Coordenador manual\nO dia a dia roda pela **Muse no WhatsApp** (workflows 10 e 11). Este coordenador roda todas as etapas de uma vez, sem aprovação pelo WhatsApp.\n1. Cole as chaves nas credenciais **DR · Meta Muse**, **DR · Meta (token de sistema)**, **DR · Hotmart** e (opcional) **DR · Netlify**.\n2. Edite **⚙️ Configuração** (país, oferta, IDs, aprovações). As decisões do produto são opcionais: vazias viram marcador e o Revisor segura a página.\n3. Clique em **Execute workflow**.\n\nCada etapa chama um sub-workflow: integração → Muse orienta → agente → verificações → Muse supervisiona. Se uma etapa não for aprovada, o fluxo para e o relatório numerado diz o que falta.\n\n**Campanhas: sempre PAUSADAS.** Nada é ativado por este fluxo.`, [-60, -60], 640, 320, 4);

  let prev = 'Estado inicial', x = 1340;
  const falsos = [];
  for (const [k, n] of ORDEM) {
    const a = AGENTES[k];
    const exec = `${n} · ${a.nome}`;
    wf.add(exec, 'n8n-nodes-base.executeWorkflow', 1.2, {
      source: 'database',
      workflowId: { __rl: true, value: ids[k], mode: 'id' },
      options: { waitForSubWorkflow: true }
    }, [x, 300]);
    const est = `Estado · ${a.nome}`;
    code(wf, est, sub(C.COORD_ESTADO, { __PREV__: prev, __ETAPA__: k }), [x + 220, 300]);
    const gate = `${a.nome} liberou?`;
    ifTrue(wf, gate, `{{ $json.estado['${k}'].seguir }}`, [x + 440, 300]);
    wf.link(prev === 'Estado inicial' ? 'Estado inicial' : prev, exec, prev.endsWith('liberou?') ? 0 : 0);
    wf.link(exec, est); wf.link(est, gate);
    falsos.push(gate);
    prev = gate; x += 700;
  }
  // corrige: a entrada de cada exec é a saída "true" do gate anterior (já ligada acima com out 0)
  code(wf, 'Prazos e resumo', C.COORD_PRAZOS, [x, 600]);
  for (const g of falsos) wf.link(g, 'Prazos e resumo', 1);
  wf.link(prev, 'Prazos e resumo', 0);
  museModel(wf, 'Muse (modelo) relatório', [x + 260, 860]);
  agente(wf, 'Coordenador · relatório', COORDENADOR_RELATORIO,
    "{{ 'PRAZOS E STATUS:\\n' + JSON.stringify($json.prazos) + '\\n\\nRESUMO POR ETAPA:\\n' + JSON.stringify($json.resumo).slice(0, 30000) + '\\n\\nPLANO DO INÍCIO DA RODADA:\\n' + ($json.estado.plano_do_coordenador || '') }}",
    [x + 220, 600], 'continueRegularOutput');
  wf.link('Muse (modelo) relatório', 'Coordenador · relatório', 0, 'ai_languageModel');
  wf.link('Prazos e resumo', 'Coordenador · relatório');
  code(wf, 'Progresso (lista numerada)', C.COORD_PROGRESSO, [x + 520, 600]);
  wf.link('Coordenador · relatório', 'Progresso (lista numerada)');
  code(wf, 'Estado → salvar', C.COORD_SALVAR, [x + 760, 820]);
  wf.add('Estado → arquivo', 'n8n-nodes-base.convertToFile', 1.1, { operation: 'toText', sourceProperty: 'texto', options: { fileName: 'estado.json' } }, [x + 980, 820]);
  wf.add('Gravar estado.json', 'n8n-nodes-base.readWriteFile', 1, { operation: 'write', fileName: "={{ $('Estado → salvar').first().json.arquivo }}", dataPropertyName: 'data', options: {} }, [x + 1200, 820], { onError: 'continueRegularOutput' });
  wf.link('Progresso (lista numerada)', 'Estado → salvar'); wf.link('Estado → salvar', 'Estado → arquivo'); wf.link('Estado → arquivo', 'Gravar estado.json');
  wf.add('Enviar no Telegram (opcional)', 'n8n-nodes-base.telegram', 1.2, {
    chatId: 'COLE_AQUI_O_CHAT_ID', text: '={{ $json.progresso }}', additionalFields: { appendAttribution: false }
  }, [x + 760, 600], { disabled: true, credentials: { telegramApi: { id: 'HhIgeNHoT7zTSUiM', name: 'Telegram account' } } });
  wf.link('Progresso (lista numerada)', 'Enviar no Telegram (opcional)');
  return wf;
}

// ---------- 99 Erros ----------
function wfErros() {
  const wf = new WF(PREFIXO + '99 Erros');
  wf.add('Erro em workflow DR', 'n8n-nodes-base.errorTrigger', 1, {}, [0, 300]);
  code(wf, 'Montar alerta', C.ERROS_ALERTA.split('__PASTA__').join(PASTA_ERROS.replace(/\\/g, '\\\\')), [220, 300]);
  wf.add('Alerta → arquivo', 'n8n-nodes-base.convertToFile', 1.1, { operation: 'toText', sourceProperty: 'registro', options: { fileName: '={{ $json.nome_arquivo }}' } }, [440, 300]);
  wf.add('Gravar erro no disco', 'n8n-nodes-base.readWriteFile', 1, { operation: 'write', fileName: "={{ $('Montar alerta').first().json.arquivo }}", dataPropertyName: 'data', options: {} }, [660, 300], { onError: 'continueRegularOutput' });
  wf.add('Enviar alerta no Telegram (opcional)', 'n8n-nodes-base.telegram', 1.2, {
    chatId: 'COLE_AQUI_O_CHAT_ID', text: "={{ $('Montar alerta').first().json.texto }}", additionalFields: { appendAttribution: false }
  }, [880, 300], { disabled: true, credentials: { telegramApi: { id: 'HhIgeNHoT7zTSUiM', name: 'Telegram account' } } });
  wf.link('Erro em workflow DR', 'Montar alerta'); wf.link('Montar alerta', 'Alerta → arquivo'); wf.link('Alerta → arquivo', 'Gravar erro no disco'); wf.link('Gravar erro no disco', 'Enviar alerta no Telegram (opcional)');
  sticky(wf, 'Sobre os erros', '## 99 Erros\nRecebe o erro de qualquer workflow Direct Response (configurado como *Error workflow* em todos).\nGrava um arquivo por erro na pasta `erros` e, se ligado, avisa no Telegram (ative o nó e ponha o chat ID).\nNão guarda chave nem token: só workflow, nó, mensagem e link da execução.', [-40, -40], 520, 240, 3);
  return wf;
}

// ---------- Muse no WhatsApp (10, 11, 12) ----------
// Lê um JSON do disco: "<base> · ler" -> "<base> · extrair" (arquivo que não existe vira item com erro, tratado no código)
function lerJson(wf, ler, extrair, arquivoExpr, pos) {
  wf.add(ler, 'n8n-nodes-base.readWriteFile', 1, { operation: 'read', fileSelector: '=' + arquivoExpr, options: {} }, pos, { onError: 'continueRegularOutput', alwaysOutputData: true });
  wf.add(extrair, 'n8n-nodes-base.extractFromFile', 1, { operation: 'fromJson', binaryPropertyName: 'data', options: {} }, [pos[0] + 220, pos[1]], { onError: 'continueRegularOutput', alwaysOutputData: true });
  wf.link(ler, extrair);
}

// 12: grava config/estado/muse/conversas e manda as mensagens (a Muse escreve, o código põe botões e versão)
function wfMuseEnviar() {
  const wf = new WF(PREFIXO + '12 Muse · enviar e salvar');
  wf.add('Entrada', 'n8n-nodes-base.executeWorkflowTrigger', 1.1, { inputSource: 'passthrough' }, [0, 300]);
  code(wf, 'Arquivos → salvar', M.MUSE_SALVAR, [220, 100]);
  wf.add('Texto → arquivo', 'n8n-nodes-base.convertToFile', 1.1, { operation: 'toText', sourceProperty: 'texto', options: { fileName: 'muse.json' } }, [440, 100]);
  wf.add('Gravar arquivo', 'n8n-nodes-base.readWriteFile', 1, { operation: 'write', fileName: "={{ $('Arquivos → salvar').item.json.arquivo }}", dataPropertyName: 'data', options: {} }, [660, 100], { onError: 'continueRegularOutput' });
  wf.link('Entrada', 'Arquivos → salvar'); wf.link('Arquivos → salvar', 'Texto → arquivo'); wf.link('Texto → arquivo', 'Gravar arquivo');
  code(wf, 'Mensagens → itens', M.MUSE_MENSAGENS, [220, 400]);
  agente(wf, 'Muse · escrever', MUSE_MENSAGEM, '{{ $json.pedido }}', [440, 400], 'continueRegularOutput');
  museModel(wf, 'Muse (modelo)', [480, 640]);
  wf.link('Muse (modelo)', 'Muse · escrever', 0, 'ai_languageModel');
  code(wf, 'Montar envio', M.MUSE_ENVIO, [740, 400]);
  http(wf, 'WhatsApp · enviar', [960, 400], { method: 'POST', url: '{{ $json.url }}', cred: 'whatsapp', bodyJson: '{{ JSON.stringify($json.body) }}', full: true });
  code(wf, 'Conferir envio', M.MUSE_CONFERIR_ENVIO, [1180, 400]);
  http(wf, 'WhatsApp · modelo (24h)', [1400, 400], { method: 'POST', url: '{{ $json.url }}', cred: 'whatsapp', bodyJson: '{{ JSON.stringify($json.body) }}', full: true });
  wf.link('Entrada', 'Mensagens → itens'); wf.link('Mensagens → itens', 'Muse · escrever'); wf.link('Muse · escrever', 'Montar envio');
  wf.link('Montar envio', 'WhatsApp · enviar'); wf.link('WhatsApp · enviar', 'Conferir envio'); wf.link('Conferir envio', 'WhatsApp · modelo (24h)');
  sticky(wf, 'Sobre o envio', '## 12 Muse · enviar e salvar\nGrava `config.json`, `estado.json`, `muse.json` e `muse-conversas.json`, e manda as mensagens no WhatsApp.\nA Muse só reescreve o texto de briefings e entregas; avisos e falhas saem exatamente como o código montou. Botões e versão são postos pelo código.\nSe a pessoa não escreveu nas últimas 24 h, a Meta recusa (erro 131047) e vai o modelo **muse_etapa_pronta**, que pede para a pessoa responder "pendentes".', [-40, -260], 560, 220, 4);
  return wf;
}

// 11: aplica o evento (botão, ajuste, comando), roda a etapa liberada e manda o resultado ao dono
function wfMuseMotor(ids, idEnviar) {
  const wf = new WF(PREFIXO + '11 Muse · motor');
  wf.add('Entrada', 'n8n-nodes-base.executeWorkflowTrigger', 1.1, { inputSource: 'passthrough' }, [0, 300]);
  code(wf, 'Arquivos da Muse', M.MUSE_ARQUIVOS, [220, 300]);
  const arq = k => "{{ $('Arquivos da Muse').first().json." + k + " }}";
  lerJson(wf, 'Config · ler', 'Config · extrair', arq('config'), [440, 300]);
  lerJson(wf, 'Estado · ler', 'Estado · extrair', arq('estado'), [880, 300]);
  lerJson(wf, 'Muse · ler', 'Muse · extrair', arq('muse'), [1320, 300]);
  lerJson(wf, 'Conversas · ler', 'Conversas · extrair', arq('conversas'), [1760, 300]);
  wf.link('Entrada', 'Arquivos da Muse'); wf.link('Arquivos da Muse', 'Config · ler'); wf.link('Config · extrair', 'Estado · ler');
  wf.link('Estado · extrair', 'Muse · ler'); wf.link('Muse · extrair', 'Conversas · ler');
  const idsEtapas = {}; for (const [k] of ORDEM) idsEtapas[k] = ids[k];
  code(wf, 'Decidir', M.MUSE_DECIDIR.split('__IDS__').join(JSON.stringify(idsEtapas)), [2200, 300]);
  wf.link('Conversas · extrair', 'Decidir');
  // alwaysOutputData: o 12 pode terminar sem item (nenhum modelo de 24 h enviado) e o fluxo precisa seguir até "Rodar etapa?"
  const execEnviar = (nome, pos) => wf.add(nome, 'n8n-nodes-base.executeWorkflow', 1.2, { source: 'database', workflowId: { __rl: true, value: idEnviar, mode: 'id' }, options: { waitForSubWorkflow: true } }, pos, { alwaysOutputData: true });
  execEnviar('Enviar e salvar (antes)', [2420, 300]);
  ifTrue(wf, 'Rodar etapa?', "{{ !!$('Decidir').first().json.rodar }}", [2640, 300]);
  code(wf, 'Entrada da etapa', M.MUSE_ENTRADA_ETAPA, [2860, 300]);
  wf.add('Executar etapa', 'n8n-nodes-base.executeWorkflow', 1.2, { source: 'database', workflowId: { __rl: true, value: '={{ $json.workflow_id }}', mode: 'id' }, options: { waitForSubWorkflow: true } }, [3080, 300], { onError: 'continueRegularOutput', alwaysOutputData: true });
  lerJson(wf, 'Config · reler', 'Config · reler (extrair)', arq('config'), [3300, 300]);
  lerJson(wf, 'Estado · reler', 'Estado · reler (extrair)', arq('estado'), [3740, 300]);
  lerJson(wf, 'Muse · reler', 'Muse · reler (extrair)', arq('muse'), [4180, 300]);
  lerJson(wf, 'Conversas · reler', 'Conversas · reler (extrair)', arq('conversas'), [4620, 300]);
  code(wf, 'Após etapa', M.MUSE_APOS_ETAPA, [5060, 300]);
  execEnviar('Enviar e salvar (depois)', [5280, 300]);
  wf.link('Decidir', 'Enviar e salvar (antes)'); wf.link('Enviar e salvar (antes)', 'Rodar etapa?');
  wf.link('Rodar etapa?', 'Entrada da etapa', 0); wf.link('Entrada da etapa', 'Executar etapa'); wf.link('Executar etapa', 'Config · reler');
  wf.link('Config · reler (extrair)', 'Estado · reler'); wf.link('Estado · reler (extrair)', 'Muse · reler'); wf.link('Muse · reler (extrair)', 'Conversas · reler');
  wf.link('Conversas · reler (extrair)', 'Após etapa'); wf.link('Após etapa', 'Enviar e salvar (depois)');
  sticky(wf, 'Como a Muse decide', '## 11 Muse · motor\n1. Lê `config.json`, `estado.json` e `muse.json` do projeto e `muse-conversas.json`.\n2. **Decidir** aplica o evento: só o dono da etapa aprova, e só a versão que está pendente. Aprovar o briefing roda a etapa; aprovar a entrega libera as seguintes (Funil e Claquete em paralelo; o Revisor roda sozinho).\n3. Manda os avisos e grava (12), roda a etapa (sub-workflows 01 a 07), relê os arquivos e manda o resultado ao dono.\n\nA Muse nunca ativa campanha: o Tráfego cria tudo PAUSADO e quem ativa é o Arthur.\n**OpenBot:** quando a API dele estiver definida, o nó **Executar etapa** passa a chamar o agente do OpenBot.', [-40, -60], 600, 300, 4);
  return wf;
}

// 10: recebe as mensagens do WhatsApp da Muse e passa para o motor. Só os números da lista são atendidos.
function wfMuseEntrada(idMotor) {
  const wf = new WF(PREFIXO + '10 Muse · WhatsApp');
  wf.add('WhatsApp · entrada', 'n8n-nodes-base.whatsAppTrigger', 1, { updates: ['messages'] }, [0, 300], { webhookId: randomUUID(), credentials: { whatsAppTriggerApi: credRef.whatsappGatilho } });
  code(wf, '⚙️ Muse', M.MUSE_CONFIG, [220, 300]);
  lerJson(wf, 'Conversas · ler', 'Conversas · extrair', "{{ $('⚙️ Muse').first().json.arquivo_conversas }}", [440, 300]);
  code(wf, 'Rotear', M.MUSE_ROTEAR, [880, 300]);
  ifTrue(wf, 'Para a Muse?', '{{ $json.ignorar !== true }}', [1100, 300]);
  wf.add('Muse · motor', 'n8n-nodes-base.executeWorkflow', 1.2, { source: 'database', workflowId: { __rl: true, value: idMotor, mode: 'id' }, options: { waitForSubWorkflow: true } }, [1320, 300]);
  wf.link('WhatsApp · entrada', '⚙️ Muse'); wf.link('⚙️ Muse', 'Conversas · ler'); wf.link('Conversas · extrair', 'Rotear');
  wf.link('Rotear', 'Para a Muse?'); wf.link('Para a Muse?', 'Muse · motor', 0);
  sticky(wf, 'Como ligar', '## 10 Muse · WhatsApp\n1. Preencha **⚙️ Muse**: os WhatsApp do Italo e do Arthur, o `phone_number_id` do número da Muse e os projetos.\n2. Credenciais **DR · WhatsApp (gatilho)** (App ID e App Secret) e **DR · WhatsApp (envio)** (token).\n3. O n8n precisa de endereço público com HTTPS (variável `WEBHOOK_URL`; ex.: Cloudflare Tunnel).\n4. Ative este workflow: o n8n registra o webhook na Meta.\n\nMande "iniciar" para a Muse no WhatsApp para começar um projeto.', [-40, -60], 560, 280, 4);
  return wf;
}

// ---------- publicar ----------
async function publicar(wf, existentes) {
  const corpo = wf.json();
  const ja = existentes.find(w => w.name === wf.name) || existentes.find(w => wf.nomesAntigos.includes(w.name));
  let r;
  if (ja) { r = await api('PUT', '/workflows/' + ja.id, corpo); console.log('atualizado:', wf.name, ja.id); }
  else { r = await api('POST', '/workflows', corpo); console.log('criado:', wf.name, r.id); }
  return r.id;
}

async function main() {
  mkdirSync(join(RAIZ, 'workflows'), { recursive: true });
  if (!SO_JSON) {
    if (!KEY) throw new Error('Defina N8N_API_KEY');
    await garantirCredenciais();
  } else {
    for (const k of Object.keys(CREDS)) credRef[k] = { id: 'PREENCHER', name: CREDS[k].name };
  }
  const construir = { radar: wfRadar, headline: wfHeadline, construtor: wfConstrutor, funil: wfFunil, claquete: wfClaquete, revisor: wfRevisor, trafego: wfTrafego };
  const existentes = SO_JSON ? [] : await listarTudo('/workflows');
  const ids = {};
  // 99 Erros primeiro: os outros apontam para ele (settings.errorWorkflow)
  const erros = wfErros();
  writeFileSync(join(RAIZ, 'workflows', '99-erros.json'), JSON.stringify(erros.json(), null, 2));
  // No n8n 2.x o Error workflow precisa ter versão publicada (ativa); o gatilho de erro não dispara sozinho
  const idErros = SO_JSON ? 'ID_erros' : await publicar(erros, existentes);
  if (!SO_JSON) await api('POST', `/workflows/${idErros}/activate`);
  for (const [k, n] of ORDEM) {
    const wf = construir[k]();
    wf.errorWorkflow = idErros;
    writeFileSync(join(RAIZ, 'workflows', `${n}-${k}.json`), JSON.stringify(wf.json(), null, 2));
    ids[k] = SO_JSON ? 'ID_' + k : await publicar(wf, existentes);
    // No n8n 2.x o sub-workflow precisa estar publicado (ativo) para ser chamado.
    // Ele só tem o gatilho "Execute Workflow Trigger": ativar não dispara nada sozinho.
    if (!SO_JSON) await api('POST', `/workflows/${ids[k]}/activate`);
  }
  const coord = wfCoordenador(ids);
  coord.errorWorkflow = idErros;
  writeFileSync(join(RAIZ, 'workflows', '00-coordenador.json'), JSON.stringify(coord.json(), null, 2));
  // Muse: 12 (enviar e salvar) e 11 (motor) são sub-workflows publicados; o 10 (gatilho do WhatsApp) fica inativo
  // até o Italo preencher credenciais, números e o endereço público do n8n.
  const enviar = wfMuseEnviar(); enviar.errorWorkflow = idErros;
  writeFileSync(join(RAIZ, 'workflows', '12-muse-enviar.json'), JSON.stringify(enviar.json(), null, 2));
  const idEnviar = SO_JSON ? 'ID_muse_enviar' : await publicar(enviar, existentes);
  if (!SO_JSON) await api('POST', `/workflows/${idEnviar}/activate`);
  const motor = wfMuseMotor(ids, idEnviar); motor.errorWorkflow = idErros;
  writeFileSync(join(RAIZ, 'workflows', '11-muse-motor.json'), JSON.stringify(motor.json(), null, 2));
  const idMotor = SO_JSON ? 'ID_muse_motor' : await publicar(motor, existentes);
  if (!SO_JSON) await api('POST', `/workflows/${idMotor}/activate`);
  const entrada = wfMuseEntrada(idMotor); entrada.errorWorkflow = idErros;
  writeFileSync(join(RAIZ, 'workflows', '10-muse-whatsapp.json'), JSON.stringify(entrada.json(), null, 2));
  if (SO_JSON) return console.log('JSON gerado em workflows/');
  ids.coordenador = await publicar(coord, existentes);
  ids.erros = idErros;
  ids.muse_enviar = idEnviar; ids.muse_motor = idMotor;
  ids.muse_whatsapp = await publicar(entrada, existentes);

  // tag "Direct Response"
  const tags = await listarTudo('/tags');
  let tag = tags.find(t => t.name === TAG);
  if (!tag) tag = await api('POST', '/tags', { name: TAG });
  for (const id of Object.values(ids)) await api('PUT', `/workflows/${id}/tags`, [{ id: tag.id }]);
  writeFileSync(join(RAIZ, 'workflows', 'ids.json'), JSON.stringify(ids, null, 2));
  console.log('tag aplicada:', TAG, tag.id);
  console.log(JSON.stringify(ids, null, 2));
}

main().catch(e => { console.error(e); process.exit(1); });
