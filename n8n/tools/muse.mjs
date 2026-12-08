// Nós Code da Muse no WhatsApp (workflows 10 Muse · WhatsApp e 11 Muse · motor).
// A Muse conversa com cada dono pelo WhatsApp pessoal dele, pede aprovação antes (briefing) e depois (entrega)
// de cada etapa e passa a vez para o dono da etapa seguinte. Quem decide o que roda é este código, nunca o modelo.
// Arquivos por projeto: <pasta_base>\<slug>\config.json, estado.json (o mesmo do coordenador manual) e muse.json.
// Arquivo global: <pasta_base>\muse-conversas.json (quem está escrevendo um ajuste, e para qual etapa).
/* eslint-disable no-undef */
import { UTIL } from './codigos.mjs';

// ---------- utilitários da Muse (inseridos no topo dos nós que precisam) ----------
export const MUSE_UTIL = UTIL + String.raw`
const ETAPAS = ['radar', 'headline', 'construtor', 'funil', 'claquete', 'revisor', 'trafego'];
const NOMES = { radar: 'Radar', headline: 'Headline Killer', construtor: 'Construtor', funil: 'Funil', claquete: 'Claquete', revisor: 'Revisor', trafego: 'Tráfego' };
const NUM = { radar: 1, headline: 2, construtor: 3, funil: 4, claquete: 5, revisor: 6, trafego: 7 };
// Funil e Claquete rodam em paralelo depois do Construtor; o Revisor espera os dois
const DEPENDE = { radar: [], headline: ['radar'], construtor: ['headline'], funil: ['construtor'], claquete: ['construtor'], revisor: ['funil', 'claquete'], trafego: ['revisor'] };
const O_QUE_FAZ = {
  radar: 'busca a concorrência no país de destino e organiza as ofertas candidatas do Brasil',
  headline: 'escreve headlines, roteiros e briefings de imagem a partir da página original',
  construtor: 'monta a página de vendas com pixel e UTM e publica',
  funil: 'confere produto, oferta e preço na Hotmart e coloca o link do checkout nos botões',
  claquete: 'gera as imagens dos anúncios (Muse Image) e roteiriza os vídeos',
  revisor: 'confere página, checkout, pixel e criativos; só passa com 100% do checklist',
  trafego: 'monta campanha, conjuntos e anúncios na Meta, sempre PAUSADOS'
};
const RODANDO_MAX_MS = 30 * 60 * 1000;
function soDigitos(t) { return String(t || '').replace(/\D/g, ''); }
// No Brasil o WhatsApp às vezes manda o número sem o 9 depois do DDD
function mesmoNumero(a, b) {
  a = soDigitos(a); b = soDigitos(b);
  if (!a || !b) return false;
  if (a === b) return true;
  const sem9 = x => x.length === 13 && x.startsWith('55') && x[4] === '9' ? x.slice(0, 4) + x.slice(5) : x;
  return sem9(a) === sem9(b);
}
function pessoaPorNumero(mc, tel) { return (mc.pessoas || []).find(p => mesmoNumero(p.telefone, tel)) || null; }
function pessoaPorNome(mc, nome) { return (mc.pessoas || []).find(p => p.nome === nome) || null; }
function donoDe(mc, e) { return (mc.donos || {})[e] || null; }
function aprovouEntrega(muse, e, versao) { return (muse.aprovacoes || []).some(a => a.etapa === e && a.fase === 'entrega' && a.versao === versao); }
function concluida(estado, muse, e) {
  const s = estado[e];
  if (!s || !s.saida_hash) return false;
  if (e === 'revisor' && s.aprovado !== true) return false;
  return aprovouEntrega(muse, e, s.saida_hash);
}
function rodandoAgora(muse, e, agora) { const r = (muse.rodando || {})[e]; return !!r && (Date.parse(agora) - Date.parse(r)) < RODANDO_MAX_MS; }
function liberadas(estado, muse, agora) {
  return ETAPAS.filter(e => !concluida(estado, muse, e) && !(muse.pendentes || {})[e] && !rodandoAgora(muse, e, agora) && DEPENDE[e].every(d => concluida(estado, muse, d)));
}
function titulo(ctx, e) { return '[' + (ctx.nomeProjeto || ctx.slug) + '] Etapa ' + NUM[e] + ' · ' + NOMES[e]; }
function botoes(slug, e, fase, versao) {
  const base = '|' + slug + '|' + e + '|' + fase + '|' + versao;
  return [{ id: 'ap' + base, title: 'Aprovar' }, { id: 'aj' + base, title: 'Ajustar' }, { id: 'pa' + base, title: 'Pausar' }];
}
function aviso(ctx, para, texto) { if (para) ctx.acoes.push({ para, projeto: ctx.slug, modo: 'literal', texto_base: texto, botoes: [] }); }
function avisoTodos(ctx, texto) { for (const p of (ctx.mc.pessoas || [])) aviso(ctx, p, texto); }
function resumoEntrega(s) { return JSON.stringify((s && s.saida) || {}).slice(0, 6000); }
function msgBriefing(ctx, e, versao) {
  const { config, estado } = ctx;
  const dono = pessoaPorNome(ctx.mc, donoDe(ctx.mc, e));
  const linhas = [titulo(ctx, e) + ' está pronta para começar.', 'O que ela faz: ' + O_QUE_FAZ[e] + '.'];
  if (e === 'funil') linhas.push('Preço aprovado: ' + (String(config.preco_aprovado || '').trim() || 'FALTA. Toque em Ajustar e escreva "preço: 14,90 €".'));
  if (e === 'radar') linhas.push('Termos de busca: ' + ((config.termos_busca || []).join(', ') || 'nenhum') + '. País: ' + (config.nome_pais || config.pais_destino || '?') + '.');
  const instr = (config.instrucoes_do_dono || {})[e];
  if (instr) linhas.push('Seus ajustes: ' + instr);
  linhas.push('Aprovar = rodar agora. Ajustar = me dizer o que mudar antes.');
  const anteriores = {};
  for (const d of DEPENDE[e]) if (estado[d]) anteriores[d] = resumoEntrega(estado[d]).slice(0, 2500);
  return { para: dono, projeto: ctx.slug, etapa: e, modo: 'briefing', versao, texto_base: linhas.join('\n'),
    contexto: { etapa: NOMES[e], o_que_faz: O_QUE_FAZ[e], instrucoes_do_dono: instr || '', entregas_anteriores: anteriores },
    botoes: botoes(ctx.slug, e, 'briefing', versao) };
}
function msgEntrega(ctx, e, versao) {
  const s = ctx.estado[e] || {};
  const dono = pessoaPorNome(ctx.mc, donoDe(ctx.mc, e));
  const linhas = [titulo(ctx, e) + ' terminou e passou nas verificações.'];
  if (e === 'headline') linhas.push('Ao aprovar, esta versão vira a copy aprovada (Construtor e Claquete só usam ela).');
  if (e === 'claquete') linhas.push('Imagens em: ' + ((s.saida && s.saida.pasta) || 'pasta do projeto') + '. Ao aprovar, só estas imagens vão para os anúncios.');
  if (e === 'trafego') linhas.push('Campanha, conjuntos e anúncios foram criados PAUSADOS. Nada foi ativado: quem ativa é você, no Gerenciador de Anúncios.');
  linhas.push('Aprovar = seguir. Ajustar = refazer com uma instrução sua.');
  return { para: dono, projeto: ctx.slug, etapa: e, modo: 'entrega', versao, texto_base: linhas.join('\n'),
    contexto: { etapa: NOMES[e], entrega: resumoEntrega(s), verificacoes: s.verificacoes || {}, avisos: s.avisos || {} },
    botoes: botoes(ctx.slug, e, 'entrega', versao) };
}
// Abre as etapas liberadas: o Revisor roda sozinho; as outras mandam o briefing ao dono
function avancar(ctx) {
  if (ctx.muse.pausado) return;
  for (const e of liberadas(ctx.estado, ctx.muse, ctx.agora)) {
    if (e === 'revisor') { if (!ctx.rodar) ctx.rodar = 'revisor'; continue; }
    const v = hashTexto(e + '|briefing|' + ctx.agora);
    ctx.muse.pendentes[e] = { fase: 'briefing', versao: v, dono: donoDe(ctx.mc, e), desde: ctx.agora };
    ctx.acoes.push(msgBriefing(ctx, e, v));
  }
}
function reenviarPendentes(ctx, soDe) {
  for (const [e, p] of Object.entries(ctx.muse.pendentes || {})) {
    if (soDe && p.dono !== soDe) continue;
    ctx.acoes.push(p.fase === 'entrega' ? msgEntrega(ctx, e, p.versao) : msgBriefing(ctx, e, p.versao));
  }
}
function statusTexto(ctx) {
  const l = ['Projeto ' + (ctx.nomeProjeto || ctx.slug) + (ctx.muse.pausado ? ' (PAUSADO)' : '') + ':'];
  for (const e of ETAPAS) {
    const p = (ctx.muse.pendentes || {})[e];
    const st = concluida(ctx.estado, ctx.muse, e) ? 'concluída' : p ? 'esperando ' + (p.dono || 'aprovação') + ' (' + (p.fase === 'entrega' ? 'entrega' : 'briefing') + ')' : rodandoAgora(ctx.muse, e, ctx.agora) ? 'rodando' : 'não começou';
    l.push(NUM[e] + '. ' + NOMES[e] + ' (' + (donoDe(ctx.mc, e) || 'automático') + '): ' + st);
  }
  return l.join('\n');
}
function rodarEtapa(ctx, e) {
  ctx.rodar = e;
  ctx.muse.rodando = Object.assign({}, ctx.muse.rodando || {}, { [e]: ctx.agora });
}
`;

// ---------- 10 · configuração da Muse ----------
export const MUSE_CONFIG = String.raw`
// ⚙️ CONFIGURAÇÃO DA MUSE — números e donos. Os números ficam só aqui no n8n (nunca no Git).
const muse_cfg = {
  // Quem conversa com a Muse. Formato: só dígitos, com 55 e DDD (ex.: '5571999999999').
  pessoas: [
    { nome: 'Italo', telefone: 'COLE_AQUI_O_WHATSAPP_DO_ITALO' },
    { nome: 'Arthur', telefone: 'COLE_AQUI_O_WHATSAPP_DO_ARTHUR' }
  ],
  // Dono de cada etapa (decisão do Italo em 08/12/2026, H-20261208-italo-01). O Revisor é automático.
  donos: { radar: 'Arthur', headline: 'Italo', construtor: 'Italo', funil: 'Arthur', claquete: 'Italo', revisor: null, trafego: 'Arthur' },
  // Projetos que a Muse atende. Cada um tem a pasta <pasta_base>\<slug> com config.json (modelo: nó ⚙️ Configuração do 00 Coordenador).
  projetos: [{ slug: 'pilates50-pt', nome: 'Pilates 50+' }],
  pasta_base: 'C:\\Users\\italo\\Downloads\\claude\\canal-dark-n8n\\data\\direct-response',
  // WhatsApp Cloud API: id do número da Muse (WhatsApp Manager > Telefones) e modelo para reabrir a conversa depois de 24 h
  phone_number_id: 'COLE_AQUI_O_PHONE_NUMBER_ID',
  graph_version: 'v26.0',
  modelo_reabrir: 'muse_etapa_pronta',
  modelo_idioma: 'pt_BR'
};
const arquivo_conversas = String(muse_cfg.pasta_base).replace(/[\\/]+$/, '') + '\\muse-conversas.json';
return [{ json: { muse_cfg, mensagem: $('WhatsApp · entrada').first().json, arquivo_conversas } }];`;

// ---------- 10 · rotear a mensagem ----------
// Devolve {ignorar:true} ou {muse_cfg, projeto, evento} para o motor.
export const MUSE_ROTEAR = MUSE_UTIL + String.raw`
const { muse_cfg: mc, mensagem } = $('⚙️ Muse').first().json;
let conversas = {};
try { const d = $('Conversas · extrair').first().json; conversas = d && d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : {}; } catch (e) { conversas = {}; }
const j = mensagem || {};
const v = Array.isArray(j.messages) ? j : (j.entry && j.entry[0] && j.entry[0].changes && j.entry[0].changes[0] && j.entry[0].changes[0].value) || (j.value || j);
const m = Array.isArray(v.messages) ? v.messages[0] : null;
if (!m) return [{ json: { ignorar: true, motivo: 'sem mensagem (status de entrega ou outro evento)' } }];
const pessoa = pessoaPorNumero(mc, m.from);
// Número fora da lista: a Muse não responde nem aprova nada
if (!pessoa) return [{ json: { ignorar: true, motivo: 'número não cadastrado' } }];
const slugs = (mc.projetos || []).map(p => p.slug);
const padrao = slugs.length === 1 ? slugs[0] : null;
const evento = { pessoa: { nome: pessoa.nome, telefone: m.from }, recebido_em: new Date().toISOString() };
const saida = (projeto, extra) => [{ json: { ignorar: false, muse_cfg: mc, projeto, evento: Object.assign(evento, extra) } }];
// Botões (Aprovar / Ajustar / Pausar)
const idBotao = m.type === 'interactive' && m.interactive && m.interactive.button_reply ? m.interactive.button_reply.id : m.type === 'button' && m.button ? (m.button.payload || '') : '';
if (idBotao) {
  const [acao, projeto, etapa, fase, versao] = String(idBotao).split('|');
  const tipo = { ap: 'aprovar', aj: 'ajustar', pa: 'pausar', pendentes: 'pendentes' }[acao];
  if (!tipo || !slugs.includes(projeto)) return saida(padrao, { tipo: 'ajuda' });
  return saida(projeto, { tipo, etapa, fase, versao });
}
const texto = String((m.text && m.text.body) || '').trim();
// Alguém que tocou em Ajustar: o próximo texto é o ajuste
const chave = Object.keys(conversas).find(k => mesmoNumero(k, m.from));
const conv = chave ? conversas[chave] : null;
const cmd = texto.toLowerCase().split(/\s+/);
const COMANDOS = ['iniciar', 'status', 'pendentes', 'pausar', 'retomar', 'revisar', 'ajuda'];
if (conv && !COMANDOS.includes(cmd[0])) return saida(conv.projeto, { tipo: 'ajuste', etapa: conv.etapa, fase: conv.fase, versao: conv.versao, texto });
if (COMANDOS.includes(cmd[0])) {
  const projeto = cmd[1] && slugs.includes(cmd[1]) ? cmd[1] : padrao;
  if (!projeto) return saida(null, { tipo: 'ajuda', texto });
  return saida(projeto, { tipo: cmd[0], texto });
}
return saida(padrao, { tipo: 'ajuda', texto });`;

// ---------- 11 · caminhos dos arquivos ----------
export const MUSE_ARQUIVOS = String.raw`
const { muse_cfg: mc, projeto } = $('Entrada').first().json;
const base = String(mc.pasta_base || '').replace(/[\\/]+$/, '');
const slug = String(projeto || 'sem-projeto').replace(/[^a-z0-9-]/gi, '-');
const pasta = base + '\\' + slug;
return [{ json: { config: pasta + '\\config.json', estado: pasta + '\\estado.json', muse: pasta + '\\muse.json', conversas: base + '\\muse-conversas.json' } }];`;

function lerJsonDe(no) {
  return `(() => { try { const d = $('${no}').first().json; return d && d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : null; } catch (e) { return null; } })()`;
}

// ---------- 11 · decidir o que fazer com o evento ----------
export const MUSE_DECIDIR = MUSE_UTIL + String.raw`
const ent = $('Entrada').first().json;
const mc = ent.muse_cfg; const slug = ent.projeto; const ev = ent.evento || {};
const arquivos = $('Arquivos da Muse').first().json;
const config0 = ` + lerJsonDe('Config · extrair') + String.raw`;
const ctx = {
  mc, slug, agora: ev.recebido_em || new Date().toISOString(), acoes: [], rodar: null,
  config: config0 ? JSON.parse(JSON.stringify(config0)) : null,
  estado: ` + lerJsonDe('Estado · extrair') + String.raw` || {},
  muse: Object.assign({ pendentes: {}, aprovacoes: [], rodando: {}, pausado: false }, ` + lerJsonDe('Muse · extrair') + String.raw` || {}),
  conversas: ` + lerJsonDe('Conversas · extrair') + String.raw` || {}
};
const projetoCfg = (mc.projetos || []).find(p => p.slug === slug);
ctx.nomeProjeto = projetoCfg ? projetoCfg.nome : slug;
const quem = pessoaPorNome(mc, ev.pessoa && ev.pessoa.nome) || ev.pessoa;
const sair = () => {
  delete ctx.estado.salvo_em;
  const ids = __IDS__;
  return [{ json: { config: ctx.config, estado: ctx.estado, muse: ctx.muse, conversas: ctx.conversas, acoes: ctx.acoes, rodar: ctx.rodar,
    workflow_id: ctx.rodar ? ids[ctx.rodar] : null, arquivos, muse_cfg: mc, projeto: slug, nome_projeto: ctx.nomeProjeto, salvar_config: !!ctx.config } }];
};
const AJUDA = 'Sou a Muse. Comandos: "iniciar", "status", "pendentes", "pausar", "retomar" e "revisar", seguidos do projeto quando houver mais de um (' + (mc.projetos || []).map(p => p.slug).join(', ') + '). Nas etapas, use os botões Aprovar, Ajustar e Pausar.';
if (!slug || ev.tipo === 'ajuda') { aviso(ctx, quem, AJUDA); return sair(); }
if (!ctx.config) { aviso(ctx, quem, 'Não achei a configuração do projeto ' + slug + ' (' + arquivos.config + '). Copie o modelo do nó ⚙️ Configuração para esse arquivo e mande "iniciar ' + slug + '" de novo.'); return sair(); }
ctx.config.pasta_saida = ctx.config.pasta_saida || mc.pasta_base;
const u = ctx.estado.construtor && ctx.estado.construtor.saida && ctx.estado.construtor.saida.url_publicada;
if (!ctx.config.url_pagina_publicada && u) ctx.config.url_pagina_publicada = u;
const tel = quem && quem.telefone;

switch (ev.tipo) {
  case 'status': aviso(ctx, quem, statusTexto(ctx)); break;
  case 'pendentes': {
    const antes = ctx.acoes.length;
    reenviarPendentes(ctx, quem && quem.nome);
    if (ctx.acoes.length === antes) aviso(ctx, quem, 'Nada esperando você no projeto ' + ctx.nomeProjeto + '.\n' + statusTexto(ctx));
    break;
  }
  case 'iniciar':
    if (ctx.muse.iniciado_em) { aviso(ctx, quem, 'Este projeto já começou.\n' + statusTexto(ctx)); break; }
    ctx.muse.iniciado_em = ctx.agora; ctx.muse.iniciado_por = quem && quem.nome;
    avancar(ctx);
    avisoTodos(ctx, '[' + ctx.nomeProjeto + '] ' + (quem && quem.nome) + ' iniciou o projeto na Muse. Cada um recebe aqui as etapas que são suas.');
    break;
  case 'pausar':
    ctx.muse.pausado = true;
    avisoTodos(ctx, '[' + ctx.nomeProjeto + '] Pausado por ' + (quem && quem.nome) + '. Nada roda até alguém mandar "retomar ' + slug + '".');
    break;
  case 'retomar':
    if (!ctx.muse.pausado) { aviso(ctx, quem, 'O projeto não está pausado.\n' + statusTexto(ctx)); break; }
    ctx.muse.pausado = false;
    avisoTodos(ctx, '[' + ctx.nomeProjeto + '] Retomado por ' + (quem && quem.nome) + '.');
    reenviarPendentes(ctx); avancar(ctx);
    break;
  case 'revisar':
    if (!(concluida(ctx.estado, ctx.muse, 'funil') && concluida(ctx.estado, ctx.muse, 'claquete'))) aviso(ctx, quem, 'O Revisor só roda depois de Funil e Claquete aprovados.\n' + statusTexto(ctx));
    else if (ctx.muse.pausado) aviso(ctx, quem, 'O projeto está pausado. Mande "retomar ' + slug + '" antes.');
    else { rodarEtapa(ctx, 'revisor'); aviso(ctx, quem, '[' + ctx.nomeProjeto + '] Rodando o Revisor. Aviso o resultado aos dois.'); }
    break;
  case 'aprovar': case 'ajustar': {
    const e = ev.etapa; const p = (ctx.muse.pendentes || {})[e];
    if (ctx.muse.pausado) { aviso(ctx, quem, 'O projeto está pausado. Mande "retomar ' + slug + '" antes.'); break; }
    if (!p || p.fase !== ev.fase || p.versao !== ev.versao) { aviso(ctx, quem, 'Esse botão é de uma versão que já mudou ou já foi respondida. Mande "pendentes" para receber a atual.'); break; }
    const dono = donoDe(mc, e);
    if (!quem || dono !== quem.nome) { aviso(ctx, quem, 'Só ' + (dono || 'o dono') + ' aprova a etapa ' + NOMES[e] + '.'); break; }
    if (ev.tipo === 'ajustar') {
      ctx.conversas[tel] = { projeto: slug, etapa: e, fase: ev.fase, versao: ev.versao, desde: ctx.agora };
      aviso(ctx, quem, titulo(ctx, e) + ': escreva numa mensagem o que quer mudar.' + (e === 'funil' ? ' Para o preço, escreva "preço: 14,90 €".' : ''));
      break;
    }
    if (ev.fase === 'briefing') {
      if (e === 'funil' && !String(ctx.config.preco_aprovado || '').trim()) { aviso(ctx, quem, 'Falta o preço aprovado. Toque em Ajustar e escreva "preço: 14,90 €".'); break; }
      delete ctx.muse.pendentes[e];
      ctx.muse.aprovacoes.push({ etapa: e, fase: 'briefing', versao: ev.versao, pessoa: quem.nome, em: ctx.agora });
      rodarEtapa(ctx, e);
      aviso(ctx, quem, titulo(ctx, e) + ': rodando agora. Aviso quando terminar.');
    } else {
      delete ctx.muse.pendentes[e];
      ctx.muse.aprovacoes.push({ etapa: e, fase: 'entrega', versao: ev.versao, pessoa: quem.nome, em: ctx.agora });
      // A aprovação pelo botão vale como a aprovação do dono nos campos que as etapas conferem
      if (e === 'headline') { ctx.config.copy_aprovada = true; ctx.config.copy_aprovada_hash = ev.versao; }
      if (e === 'claquete') { ctx.config.criativos_aprovados = true; ctx.config.criativos_aprovados_hash = ev.versao; }
      if (e === 'trafego') avisoTodos(ctx, '[' + ctx.nomeProjeto + '] Fluxo concluído. A campanha está PAUSADA na Meta; quem ativa é o Arthur, no Gerenciador de Anúncios.');
      else aviso(ctx, quem, titulo(ctx, e) + ': aprovada.');
      avancar(ctx);
    }
    break;
  }
  case 'ajuste': {
    const e = ev.etapa; const p = (ctx.muse.pendentes || {})[e];
    delete ctx.conversas[tel];
    if (!p || p.versao !== ev.versao) { aviso(ctx, quem, 'Essa etapa mudou enquanto você escrevia. Mande "pendentes" para receber a atual.'); break; }
    const texto = String(ev.texto || '').trim();
    const preco = e === 'funil' ? texto.match(/^pre[cç]o\s*[:=]?\s*(.+)$/i) : null;
    if (preco) {
      ctx.config.preco_aprovado = preco[1].trim();
      ctx.muse.aprovacoes.push({ tipo: 'preco', etapa: e, valor: ctx.config.preco_aprovado, pessoa: quem.nome, em: ctx.agora });
    } else {
      ctx.config.instrucoes_do_dono = Object.assign({}, ctx.config.instrucoes_do_dono || {});
      ctx.config.instrucoes_do_dono[e] = [ctx.config.instrucoes_do_dono[e], texto].filter(Boolean).join('\n');
    }
    if (ev.fase === 'entrega') {
      delete ctx.muse.pendentes[e];
      // Refazer a entrega: a aprovação antiga da copy ou dos criativos não vale para a versão nova
      if (e === 'headline') { ctx.config.copy_aprovada = false; ctx.config.copy_aprovada_hash = ''; }
      if (e === 'claquete') { ctx.config.criativos_aprovados = false; ctx.config.criativos_aprovados_hash = ''; }
      rodarEtapa(ctx, e);
      aviso(ctx, quem, titulo(ctx, e) + ': refazendo com o seu ajuste. Aviso quando terminar.');
    } else {
      const v = hashTexto(e + '|briefing|' + ctx.agora);
      ctx.muse.pendentes[e] = { fase: 'briefing', versao: v, dono: p.dono, desde: ctx.agora };
      ctx.acoes.push(msgBriefing(ctx, e, v));
    }
    break;
  }
  default: aviso(ctx, quem, AJUDA);
}
return sair();`;

// ---------- 11 · depois de rodar a etapa ----------
export const MUSE_APOS_ETAPA = MUSE_UTIL + String.raw`
// Relê os arquivos: enquanto a etapa rodava, a outra pessoa pode ter aprovado algo (Funil e Claquete rodam em paralelo)
const base = JSON.parse(JSON.stringify($('Decidir').first().json));
const r = $('Executar etapa').first().json || {};
const e = base.rodar;
const ctx = { mc: base.muse_cfg, slug: base.projeto, nomeProjeto: base.nome_projeto, agora: new Date().toISOString(), acoes: [], rodar: null,
  config: ` + lerJsonDe('Config · reler (extrair)') + String.raw` || base.config,
  estado: ` + lerJsonDe('Estado · reler (extrair)') + String.raw` || base.estado,
  muse: Object.assign({ pendentes: {}, aprovacoes: [], rodando: {} }, ` + lerJsonDe('Muse · reler (extrair)') + String.raw` || base.muse),
  conversas: ` + lerJsonDe('Conversas · reler (extrair)') + String.raw` || base.conversas };
ctx.config.pasta_saida = ctx.config.pasta_saida || ctx.mc.pasta_base;
delete ctx.estado.salvo_em;
const anterior = ctx.estado[e];
// Etapa congelada (copy ou criativos já aprovados) mantém a entrega salva
if (r.pulada === true && anterior) ctx.estado[e] = Object.assign({}, anterior, { motivo_nesta_rodada: r.motivo });
else ctx.estado[e] = r;
const u = ctx.estado.construtor && ctx.estado.construtor.saida && ctx.estado.construtor.saida.url_publicada;
if (!ctx.config.url_pagina_publicada && u) ctx.config.url_pagina_publicada = u;
const s = ctx.estado[e];
const falhas = [].concat(s.falhas_automaticas || [], (s.faltando || []).map(f => 'falta ' + f));
const problemas = (s.supervisor && s.supervisor.problemas) || [];
if (e === 'revisor') {
  if (s.aprovado === true && s.saida_hash) {
    ctx.muse.aprovacoes.push({ etapa: 'revisor', fase: 'entrega', versao: s.saida_hash, pessoa: 'automático', em: ctx.agora });
    avisoTodos(ctx, '[' + ctx.nomeProjeto + '] Revisor aprovou com 100% do checklist. Segue para o Tráfego.');
    avancar(ctx);
  } else {
    avisoTodos(ctx, '[' + ctx.nomeProjeto + '] O Revisor não aprovou.\n' + (falhas.concat(problemas).slice(0, 10).map((f, i) => (i + 1) + '. ' + f).join('\n') || (s.motivo || 'sem detalhe')) + '\nCorrija e mande "revisar ' + ctx.slug + '".');
  }
} else if (s.aprovado === true && s.saida_hash) {
  ctx.muse.pendentes[e] = { fase: 'entrega', versao: s.saida_hash, dono: donoDe(ctx.mc, e), desde: ctx.agora };
  ctx.acoes.push(msgEntrega(ctx, e, s.saida_hash));
} else {
  const v = hashTexto(e + '|briefing|' + ctx.agora);
  ctx.muse.pendentes[e] = { fase: 'briefing', versao: v, dono: donoDe(ctx.mc, e), desde: ctx.agora };
  const dono = pessoaPorNome(ctx.mc, donoDe(ctx.mc, e));
  ctx.acoes.push({ para: dono, projeto: ctx.slug, etapa: e, modo: 'literal', versao: v,
    texto_base: titulo(ctx, e) + ' não passou.\n' + ((s.motivo ? s.motivo + '\n' : '') + falhas.concat(problemas).slice(0, 8).map((f, i) => (i + 1) + '. ' + f).join('\n')).trim() + '\nAprovar = tentar de novo. Ajustar = mandar uma instrução antes.',
    botoes: botoes(ctx.slug, e, 'briefing', v) });
}
return [{ json: Object.assign(base, { config: ctx.config, estado: ctx.estado, muse: ctx.muse, conversas: ctx.conversas, acoes: ctx.acoes, rodar: null, salvar_config: true }) }];`;

// ---------- 11 · arquivos a gravar ----------
export const MUSE_SALVAR = String.raw`
const b = $('Entrada').first().json;
const out = [];
if (b.salvar_config && b.config) out.push({ json: { arquivo: b.arquivos.config, texto: JSON.stringify(b.config, null, 2) } });
if (b.config) {
  out.push({ json: { arquivo: b.arquivos.estado, texto: JSON.stringify(Object.assign({}, b.estado, { salvo_em: new Date().toISOString() }), null, 2) } });
  out.push({ json: { arquivo: b.arquivos.muse, texto: JSON.stringify(b.muse, null, 2) } });
}
out.push({ json: { arquivo: b.arquivos.conversas, texto: JSON.stringify(b.conversas || {}, null, 2) } });
return out;`;

// ---------- 11 · mensagens para a Muse escrever ----------
export const MUSE_MENSAGENS = String.raw`
const b = $('Entrada').first().json;
return (b.acoes || []).filter(a => a && a.para && a.para.telefone).map(a => ({ json: Object.assign({}, a, {
  pedido: JSON.stringify({ modo: a.modo, projeto: b.nome_projeto, para: a.para.nome, texto_base: a.texto_base, contexto: a.contexto || {} }).slice(0, 12000)
}) }));`;

// ---------- 11 · montar o envio (WhatsApp Cloud API) ----------
export const MUSE_ENVIO = String.raw`
const b = $('Entrada').first().json;
const mc = b.muse_cfg;
const pedidos = $('Mensagens → itens').all().map(i => i.json);
return $input.all().map((it, i) => {
  const a = pedidos[i] || {};
  const escrito = String((it.json && it.json.output) || '').trim();
  // Texto literal (avisos, falhas) nunca passa pela reescrita do modelo
  let corpo = a.modo === 'literal' || !escrito ? a.texto_base : escrito;
  const rodape = a.versao ? '\n\nVersão: ' + a.versao : '';
  corpo = String(corpo).slice(0, 1000 - rodape.length) + rodape;
  const body = a.botoes && a.botoes.length
    ? { messaging_product: 'whatsapp', to: a.para.telefone, type: 'interactive', interactive: { type: 'button', body: { text: corpo }, action: { buttons: a.botoes.slice(0, 3).map(x => ({ type: 'reply', reply: { id: x.id.slice(0, 256), title: x.title.slice(0, 20) } })) } } }
    : { messaging_product: 'whatsapp', to: a.para.telefone, type: 'text', text: { body: corpo } };
  return { json: { body, url: 'https://graph.facebook.com/' + mc.graph_version + '/' + mc.phone_number_id + '/messages', para: a.para, projeto: b.nome_projeto, etapa: a.etapa || null } };
});`;

// ---------- 11 · conferir o envio (janela de 24 h) ----------
// Erro 131047: passou de 24 h sem mensagem da pessoa. Só um modelo aprovado pela Meta abre a conversa de novo.
export const MUSE_CONFERIR_ENVIO = String.raw`
const b = $('Entrada').first().json;
const mc = b.muse_cfg;
const envios = $('Montar envio').all().map(i => i.json);
const out = [];
$input.all().forEach((it, i) => {
  const r = it.json || {};
  const corpo = r.body || r;
  const err = corpo && corpo.error;
  if (err && Number(err.code) === 131047) {
    const env = envios[i] || {};
    out.push({ json: { url: env.url, body: { messaging_product: 'whatsapp', to: env.para.telefone, type: 'template', template: { name: mc.modelo_reabrir, language: { code: mc.modelo_idioma || 'pt_BR' },
      components: [{ type: 'body', parameters: [{ type: 'text', text: env.para.nome }, { type: 'text', text: String(b.nome_projeto || b.projeto) }] }] } } } });
  }
});
return out;`;

// ---------- 11 · entrada da etapa (o sub-workflow da etapa lê config e estado) ----------
export const MUSE_ENTRADA_ETAPA = String.raw`
const d = $('Decidir').first().json;
return [{ json: { config: d.config, estado: d.estado, workflow_id: d.workflow_id, origem: 'muse' } }];`;
