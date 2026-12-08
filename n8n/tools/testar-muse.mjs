// Testa a lógica da Muse no WhatsApp (nós Code dos workflows 10, 11 e 12) com dados simulados, sem n8n e sem rede.
import * as M from './muse.mjs';
import assert from 'node:assert/strict';

function rodar(js, nodes, $json, inputItens) {
  const $ = n => { if (!(n in nodes)) throw new Error('nó não simulado: ' + n); const v = nodes[n]; const arr = Array.isArray(v) ? v : [v]; return { first: () => ({ json: arr[0] }), all: () => arr.map(j => ({ json: j })) }; };
  const $input = { all: () => (inputItens || [$json]).map(j => ({ json: j })), first: () => ({ json: (inputItens || [$json])[0] }) };
  return new Function('$', '$input', '$json', js)($, $input, $json);
}
const IDS = { radar: 'w1', headline: 'w2', construtor: 'w3', funil: 'w4', claquete: 'w5', revisor: 'w6', trafego: 'w7' };
const DECIDIR = M.MUSE_DECIDIR.split('__IDS__').join(JSON.stringify(IDS));
const ITALO = '5571999990001', ARTHUR = '5571988880002';
const mc = { pessoas: [{ nome: 'Italo', telefone: ITALO }, { nome: 'Arthur', telefone: ARTHUR }],
  donos: { radar: 'Arthur', headline: 'Italo', construtor: 'Italo', funil: 'Arthur', claquete: 'Italo', revisor: null, trafego: 'Arthur' },
  projetos: [{ slug: 'pilates50-pt', nome: 'Pilates 50+' }], pasta_base: 'C:\\dr', phone_number_id: '123', graph_version: 'v26.0', modelo_reabrir: 'muse_etapa_pronta' };
const arquivos = { config: 'C:\\dr\\pilates50-pt\\config.json', estado: 'C:\\dr\\pilates50-pt\\estado.json', muse: 'C:\\dr\\pilates50-pt\\muse.json', conversas: 'C:\\dr\\muse-conversas.json' };

// ---------- 10 · rotear ----------
const msgTexto = (from, body) => ({ messaging_product: 'whatsapp', messages: [{ from, type: 'text', text: { body } }] });
const msgBotao = (from, id) => ({ messages: [{ from, type: 'interactive', interactive: { type: 'button_reply', button_reply: { id, title: 'x' } } }] });
const rotear = (mensagem, conversas) => rodar(M.MUSE_ROTEAR, { '⚙️ Muse': { muse_cfg: mc, mensagem }, 'Conversas · extrair': conversas ? { data: conversas } : { error: { message: 'no such file' } } }, {})[0].json;
assert.equal(rotear(msgTexto('5511000000000', 'iniciar')).ignorar, true, 'número fora da lista é ignorado');
assert.equal(rotear({ statuses: [{ id: 'x' }] }).ignorar, true, 'status de entrega é ignorado');
let r = rotear(msgTexto(ITALO, 'Iniciar'));
assert.equal(r.evento.tipo, 'iniciar'); assert.equal(r.projeto, 'pilates50-pt'); assert.equal(r.evento.pessoa.nome, 'Italo');
// número sem o 9 depois do DDD (como o WhatsApp às vezes manda) é a mesma pessoa
r = rotear(msgTexto('557188880002', 'status')); assert.equal(r.evento.pessoa.nome, 'Arthur');
r = rotear(msgBotao(ARTHUR, 'ap|pilates50-pt|radar|briefing|vabc'));
assert.deepEqual([r.evento.tipo, r.evento.etapa, r.evento.fase, r.evento.versao], ['aprovar', 'radar', 'briefing', 'vabc']);
// formato no envelope completo do webhook também funciona
r = rotear({ entry: [{ changes: [{ value: msgTexto(ITALO, 'pendentes') }] }] }); assert.equal(r.evento.tipo, 'pendentes');
// texto depois de Ajustar vira ajuste; comando continua comando
const conv = { [ARTHUR]: { projeto: 'pilates50-pt', etapa: 'funil', fase: 'briefing', versao: 'v1' } };
r = rotear(msgTexto(ARTHUR, 'preço: 14,90 €'), conv); assert.equal(r.evento.tipo, 'ajuste'); assert.equal(r.evento.etapa, 'funil');
r = rotear(msgTexto(ARTHUR, 'status'), conv); assert.equal(r.evento.tipo, 'status');
r = rotear(msgTexto(ITALO, 'oi tudo bem')); assert.equal(r.evento.tipo, 'ajuda');
console.log('rotear ok');

// ---------- 11 · decidir e após etapa: projeto inteiro ----------
const cfg0 = { oferta_escolhida: { nome: 'Pilates', slug: 'pilates50-pt' }, preco_aprovado: '', termos_busca: ['pilates'], nome_pais: 'Portugal' };
let disco = { config: cfg0, estado: {}, muse: null, conversas: {} };
let t = Date.parse('2026-12-08T19:00:00Z');
const pessoa = nome => ({ nome, telefone: nome === 'Italo' ? ITALO : ARTHUR });
const nosLeitura = (sufixo = '') => {
  const d = v => (v == null ? { error: { message: 'no such file' } } : { data: JSON.parse(JSON.stringify(v)) });
  return { ['Config · ' + (sufixo ? 'reler (extrair)' : 'extrair')]: d(disco.config), ['Estado · ' + (sufixo ? 'reler (extrair)' : 'extrair')]: d(disco.estado),
    ['Muse · ' + (sufixo ? 'reler (extrair)' : 'extrair')]: d(disco.muse), ['Conversas · ' + (sufixo ? 'reler (extrair)' : 'extrair')]: d(disco.conversas) };
};
const gravar = b => { if (b.config) { disco.config = b.config; disco.estado = b.estado; disco.muse = b.muse; } disco.conversas = b.conversas; };
// Roda um evento no motor; resultado(etapa) simula o sub-workflow da etapa
function evento(nome, ev, resultado) {
  t += 60000;
  const ent = { muse_cfg: mc, projeto: 'pilates50-pt', evento: Object.assign({ pessoa: pessoa(nome), recebido_em: new Date(t).toISOString() }, ev) };
  const d = rodar(DECIDIR, Object.assign({ Entrada: ent, 'Arquivos da Muse': arquivos }, nosLeitura()), {})[0].json;
  gravar(d);
  const msgs = [...d.acoes];
  if (d.rodar) {
    assert.equal(d.workflow_id, IDS[d.rodar]);
    const res = resultado(d.rodar, d);
    const a = rodar(M.MUSE_APOS_ETAPA, Object.assign({ Decidir: d, 'Executar etapa': res }, nosLeitura(true)), {})[0].json;
    gravar(a); msgs.push(...a.acoes);
  }
  return { d, msgs };
}
const ok = (e, extra) => Object.assign({ etapa: e, aprovado: true, saida: { e }, saida_hash: 'v' + e + '1', verificacoes: { x: true } }, extra || {});
const pend = () => disco.muse.pendentes;
const botaoDe = (msgs, para, e) => { const m = msgs.find(x => x.para && x.para.nome === para && x.etapa === e && x.botoes.length); assert.ok(m, 'mensagem com botões para ' + para + ' na etapa ' + e); return m; };
const aprovar = (nome, m, res) => { const [, , e, fase, versao] = m.botoes[0].id.split('|'); return evento(nome, { tipo: 'aprovar', etapa: e, fase, versao }, res || (x => ok(x))); };

// iniciar: briefing do Radar vai para o Arthur, e os dois são avisados
let x = evento('Italo', { tipo: 'iniciar' });
let mRadar = botaoDe(x.msgs, 'Arthur', 'radar');
assert.equal(mRadar.botoes.length, 3); assert.ok(mRadar.botoes.every(b => b.title.length <= 20 && b.id.length <= 256));
assert.equal(x.msgs.filter(m => m.modo === 'literal').length, 2, 'aviso de início para os dois');
assert.equal(evento('Italo', { tipo: 'iniciar' }).msgs[0].texto_base.startsWith('Este projeto já começou'), true);
// Italo não aprova o Radar (é do Arthur)
x = aprovar('Italo', mRadar); assert.match(x.msgs[0].texto_base, /Só Arthur aprova/); assert.ok(pend().radar);
// Arthur aprova o briefing: o Radar roda e a entrega volta para ele
x = aprovar('Arthur', mRadar);
const mRadarEnt = botaoDe(x.msgs, 'Arthur', 'radar'); assert.equal(mRadarEnt.modo, 'entrega'); assert.equal(pend().radar.versao, 'vradar1');
// botão velho (do briefing) não vale mais
assert.match(aprovar('Arthur', mRadar).msgs[0].texto_base, /versão que já mudou/);
// aprovar a entrega libera o Headline Killer para o Italo
x = aprovar('Arthur', mRadarEnt);
const mHk = botaoDe(x.msgs, 'Italo', 'headline');
x = aprovar('Italo', mHk);
// Ajustar a entrega do Headline: o texto seguinte refaz a etapa com a instrução
const mHkEnt = botaoDe(x.msgs, 'Italo', 'headline');
const [, , , fHk, vHk] = mHkEnt.botoes[1].id.split('|');
x = evento('Italo', { tipo: 'ajustar', etapa: 'headline', fase: fHk, versao: vHk }); assert.ok(disco.conversas[ITALO]);
x = evento('Italo', { tipo: 'ajuste', etapa: 'headline', fase: fHk, versao: vHk, texto: 'headline mais curta' }, e => ok(e, { saida_hash: 'vheadline2' }));
assert.equal(disco.config.instrucoes_do_dono.headline, 'headline mais curta'); assert.equal(disco.conversas[ITALO], undefined);
const mHkEnt2 = botaoDe(x.msgs, 'Italo', 'headline'); assert.equal(mHkEnt2.versao, 'vheadline2');
// aprovar a entrega grava a copy aprovada com a versão e libera o Construtor
x = aprovar('Italo', mHkEnt2);
assert.equal(disco.config.copy_aprovada, true); assert.equal(disco.config.copy_aprovada_hash, 'vheadline2');
const mCons = botaoDe(x.msgs, 'Italo', 'construtor');
x = aprovar('Italo', mCons, e => ok(e, { saida: { url_publicada: 'https://dr.netlify.app' } }));
assert.equal(disco.config.url_pagina_publicada, 'https://dr.netlify.app', 'endereço do Netlify passa para a config');
// Construtor aprovado: Funil (Arthur) e Claquete (Italo) abrem juntos
x = aprovar('Italo', botaoDe(x.msgs, 'Italo', 'construtor'));
const mFunil = botaoDe(x.msgs, 'Arthur', 'funil'); const mClaq = botaoDe(x.msgs, 'Italo', 'claquete');
// Funil sem preço não roda; Arthur escreve o preço pelo Ajustar
assert.match(aprovar('Arthur', mFunil).msgs[0].texto_base, /Falta o preço/);
const [, , , fF, vF] = mFunil.botoes[1].id.split('|');
evento('Arthur', { tipo: 'ajustar', etapa: 'funil', fase: fF, versao: vF });
x = evento('Arthur', { tipo: 'ajuste', etapa: 'funil', fase: fF, versao: vF, texto: 'preço: 14,90 €' });
assert.equal(disco.config.preco_aprovado, '14,90 €'); assert.ok(disco.muse.aprovacoes.some(a => a.tipo === 'preco' && a.pessoa === 'Arthur'));
const mFunil2 = botaoDe(x.msgs, 'Arthur', 'funil'); assert.match(mFunil2.texto_base, /14,90 €/);
// Claquete reprova primeiro: volta ao Italo com a falha e botão para tentar de novo
x = aprovar('Italo', mClaq, e => ({ etapa: e, aprovado: false, falhas_automaticas: ['imagens_geradas_e_gravadas'], saida_hash: 'vruim' }));
const mClaqFalha = botaoDe(x.msgs, 'Italo', 'claquete'); assert.match(mClaqFalha.texto_base, /não passou[\s\S]*imagens_geradas_e_gravadas/);
x = aprovar('Italo', mClaqFalha);
x = aprovar('Italo', botaoDe(x.msgs, 'Italo', 'claquete'));
assert.equal(disco.config.criativos_aprovados_hash, 'vclaquete1');
assert.equal(x.msgs.some(m => m.etapa === 'revisor'), false, 'Revisor espera o Funil');
// Funil aprovado: o Revisor roda sozinho; reprovado, avisa os dois
x = aprovar('Arthur', mFunil2);
x = aprovar('Arthur', botaoDe(x.msgs, 'Arthur', 'funil'), e => ({ etapa: e, aprovado: false, falhas_automaticas: ['8_sem_marcadores_pendentes'], saida_hash: 'vrev0' }));
assert.equal(disco.estado.revisor.aprovado, false);
assert.equal(x.msgs.filter(m => /Revisor não aprovou[\s\S]*8_sem_marcadores_pendentes[\s\S]*revisar pilates50-pt/.test(m.texto_base)).length, 2);
// "revisar" roda de novo; aprovado, o Tráfego vai para o Arthur
x = evento('Italo', { tipo: 'revisar' }, e => ok(e));
assert.ok(concluido('revisor'));
const mTraf = botaoDe(x.msgs, 'Arthur', 'trafego');
x = aprovar('Arthur', mTraf, e => ok(e));
const mTrafEnt = botaoDe(x.msgs, 'Arthur', 'trafego'); assert.match(mTrafEnt.texto_base, /PAUSADOS[\s\S]*Nada foi ativado/);
x = aprovar('Arthur', mTrafEnt);
assert.equal(x.msgs.filter(m => /Fluxo concluído[\s\S]*PAUSADA/.test(m.texto_base)).length, 2);
assert.deepEqual(disco.muse.pendentes, {});
function concluido(e) { return disco.muse.aprovacoes.some(a => a.etapa === e && a.fase === 'entrega' && a.versao === disco.estado[e].saida_hash); }
console.log('projeto inteiro ok');

// pausar bloqueia os botões; retomar reenvia o que estava pendente
disco = { config: cfg0, estado: {}, muse: null, conversas: {} };
x = evento('Arthur', { tipo: 'iniciar' }); const mR = botaoDe(x.msgs, 'Arthur', 'radar');
x = evento('Italo', { tipo: 'pausar' }); assert.equal(disco.muse.pausado, true);
assert.match(aprovar('Arthur', mR).msgs[0].texto_base, /pausado/);
x = evento('Arthur', { tipo: 'retomar' }); assert.equal(disco.muse.pausado, false); botaoDe(x.msgs, 'Arthur', 'radar');
// pendentes reenvia só o que é da pessoa
assert.equal(evento('Arthur', { tipo: 'pendentes' }).msgs.filter(m => m.etapa === 'radar').length, 1);
assert.match(evento('Italo', { tipo: 'pendentes' }).msgs[0].texto_base, /Nada esperando você/);
// projeto sem config.json: avisa onde criar
disco = { config: null, estado: {}, muse: null, conversas: {} };
assert.match(evento('Italo', { tipo: 'iniciar' }).msgs[0].texto_base, /config\.json/);
console.log('pausar, pendentes e sem config ok');

// ---------- 12 · salvar e enviar ----------
const b = { config: cfg0, estado: { radar: {} }, muse: { pendentes: {} }, conversas: {}, arquivos, salvar_config: true, muse_cfg: mc, nome_projeto: 'Pilates 50+',
  acoes: [{ para: { nome: 'Arthur', telefone: ARTHUR }, modo: 'briefing', etapa: 'radar', versao: 'vabc', texto_base: 'base', botoes: [{ id: 'ap|p|radar|briefing|vabc', title: 'Aprovar' }] },
    { para: { nome: 'Italo', telefone: ITALO }, modo: 'literal', texto_base: 'aviso exato', botoes: [] }, { para: null, modo: 'literal', texto_base: 'sem destino', botoes: [] }] };
const sv = rodar(M.MUSE_SALVAR, { Entrada: b }, {});
assert.deepEqual(sv.map(i => i.json.arquivo), [arquivos.config, arquivos.estado, arquivos.muse, arquivos.conversas]);
const itens = rodar(M.MUSE_MENSAGENS, { Entrada: b }, {}).map(i => i.json);
assert.equal(itens.length, 2, 'mensagem sem destino não sai');
const env = rodar(M.MUSE_ENVIO, { Entrada: b, 'Mensagens → itens': itens }, {}, [{ output: 'Texto da Muse' }, { output: 'o modelo tentou reescrever' }]).map(i => i.json);
assert.equal(env[0].body.type, 'interactive'); assert.match(env[0].body.interactive.body.text, /^Texto da Muse\n\nVersão: vabc$/);
assert.equal(env[1].body.text.body, 'aviso exato', 'aviso literal não é reescrito');
assert.equal(env[0].url, 'https://graph.facebook.com/v26.0/123/messages');
const longo = rodar(M.MUSE_ENVIO, { Entrada: b, 'Mensagens → itens': itens }, {}, [{ output: 'x'.repeat(5000) }, {}]).map(i => i.json);
assert.ok(longo[0].body.interactive.body.text.length <= 1000);
const tpl = rodar(M.MUSE_CONFERIR_ENVIO, { Entrada: b, 'Montar envio': env }, {}, [{ statusCode: 400, body: { error: { code: 131047, message: 'Re-engagement message' } } }, { statusCode: 200, body: { messages: [{ id: 'm' }] } }]).map(i => i.json);
assert.equal(tpl.length, 1); assert.equal(tpl[0].body.type, 'template'); assert.equal(tpl[0].body.template.name, 'muse_etapa_pronta'); assert.equal(tpl[0].body.to, ARTHUR);
console.log('salvar e enviar ok');
console.log('TODOS OS TESTES DA MUSE PASSARAM');
