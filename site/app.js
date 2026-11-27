// Vistoria de Entrega FGR — login Microsoft do Lab + banco do Hydra (schema app_entrega_vistoria).
// A chave abaixo é a ANON (pública), nunca a service_role. Quem protege os dados são as regras do banco.
const CONFIG = {
  url: 'https://dados.hydra.fgr.com.br',
  anonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzkwNTMxMTMyLCJleHAiOjIxMDU4OTExMzJ9.qKTpmcEWW1lafrW0gXu3NDywbZenczkfgJrROhoM-1A',
  schema: 'app_entrega_vistoria',
};

// =====================================================================
// MUDE AQUI AO VIVO: acrescente um cômodo ou um item, faça commit e push,
// e clique em Redeploy no Coolify.
// =====================================================================
const VERSAO = 'v2';

const EMPREENDIMENTOS = ['Jardins Berlim', 'Casas Jardins Berlim'];

const SECO = ['Piso', 'Paredes e pintura', 'Teto', 'Portas e fechaduras', 'Janelas e esquadrias', 'Tomadas e interruptores', 'Pontos de luz'];
const BANHEIRO = ['Piso', 'Revestimento cerâmico', 'Teto', 'Porta e fechadura', 'Louças e metais', 'Box', 'Chuveiro', 'Ralos e escoamento', 'Tomadas e interruptores'];

const COMODOS = [
  { nome: 'Sala', itens: SECO },
  { nome: 'Cozinha', itens: ['Piso', 'Revestimento cerâmico', 'Teto', 'Bancada e cuba', 'Torneiras e registros', 'Ralos e escoamento', 'Ponto de gás', 'Tomadas e interruptores'] },
  { nome: 'Área de serviço', itens: ['Piso', 'Revestimento cerâmico', 'Tanque', 'Torneiras e registros', 'Ralos e escoamento', 'Tomadas e interruptores'] },
  { nome: 'Banheiro social', itens: BANHEIRO },
  { nome: 'Suíte', itens: SECO },
  { nome: 'Banheiro da suíte', itens: BANHEIRO },
  { nome: 'Quarto 2', itens: SECO },
  { nome: 'Varanda', itens: ['Piso', 'Guarda-corpo', 'Ralos e escoamento', 'Tomadas e interruptores', 'Pontos de luz'] },
  { nome: 'Geral', itens: ['Quadro de energia', 'Interfone', 'Medidores (água, luz, gás)', 'Chaves entregues', 'Manual do proprietário'] },
];

// =====================================================================

const INATIVIDADE_MS = 30 * 60 * 1000;
const CAMPOS = ['empreendimento', 'unidade', 'cliente', 'data', 'vistoriador'];
const SITUACOES = [['ok', 'OK'], ['pend', 'Pendência'], ['na', 'N/A']];

const sb = supabase.createClient(CONFIG.url, CONFIG.anonKey, {
  db: { schema: CONFIG.schema },
  auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true },
});
const $ = (id) => document.getElementById(id);
const chaveItem = (c, i) => c + ' › ' + i;
const hoje = () => new Date().toISOString().slice(0, 10);

let papel = null;
let email = null;
let atual = null;          // vistoria aberta: { id, dados, status, itens: { chave: {comodo, item, s, obs} } }
let timerSalvar = null;
let timerInatividade = null;
let salvando = false;

const podeEditar = () => papel === 'admin' || papel === 'vistoriador';
const travada = () => !atual || !podeEditar() || atual.status === 'concluida';

function el(tag, attrs = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else e.setAttribute(k, v);
  }
  e.append(...filhos);
  return e;
}

function dataBR(iso) {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return d + '/' + m + '/' + a;
}

// ---------------------------------------------------------------------
// Fila no aparelho: o que ainda não chegou ao banco (sem internet, sessão vencida...)
// ---------------------------------------------------------------------
const chaveFila = () => 'vistoria-fgr-fila:' + email;
function lerFila() {
  try { return JSON.parse(localStorage.getItem(chaveFila())) || {}; } catch { return {}; }
}
function gravarFila(f) {
  try { localStorage.setItem(chaveFila(), JSON.stringify(f)); } catch { /* sem armazenamento */ }
}
function guardarNoAparelho(v) {
  const f = lerFila(); f[v.id] = v; gravarFila(f);
}
function tirarDoAparelho(id, versao) {
  const f = lerFila();
  if (f[id] && (versao == null || f[id].versao === versao)) { delete f[id]; gravarFila(f); }
}

function semConexao(error) {
  return !navigator.onLine || /fetch|network|load failed/i.test((error && error.message) || '');
}

// Grava a vistoria e os itens marcados. Idempotente: pode mandar de novo sem duplicar.
async function enviar(v) {
  const { error: e1 } = await sb.from('vistorias').upsert({
    id: v.id,
    empreendimento: v.dados.empreendimento || null,
    unidade: (v.dados.unidade || '').trim(),
    cliente: v.dados.cliente || null,
    data: v.dados.data || hoje(),
    vistoriador: v.dados.vistoriador || null,
    status: v.status,
  }, { onConflict: 'id' });                 // sem .select(): não precisa da linha de volta
  if (e1) return e1;
  const linhas = Object.values(v.itens).filter((x) => x.s).map((x) => ({
    vistoria_id: v.id, comodo: x.comodo, item: x.item, situacao: x.s, obs: x.obs || null,
  }));
  if (!linhas.length) return null;
  const { error: e2 } = await sb.from('vistoria_itens').upsert(linhas, { onConflict: 'vistoria_id,comodo,item' });
  return e2;
}

function mostrarEstado(texto, tipo) {
  const e = $('estadoSalvo');
  e.textContent = texto;
  e.className = 'estado' + (tipo ? ' ' + tipo : '');
}

async function salvarAgora() {
  clearTimeout(timerSalvar); timerSalvar = null;
  if (!atual || travada()) return true;
  if (!(atual.dados.unidade || '').trim()) { mostrarEstado('Preencha a unidade para salvar no banco', 'aviso-estado'); return false; }
  if (salvando) { agendarSalvar(); return false; }
  salvando = true;
  const foto = JSON.parse(JSON.stringify(atual));
  mostrarEstado('Salvando…');
  const error = await enviar(foto);
  salvando = false;
  if (!error) {
    tirarDoAparelho(foto.id, foto.versao);
    atual.nova = false;
    mostrarEstado('Salvo', 'ok-estado');
    return true;
  }
  console.error(error);
  if (semConexao(error)) mostrarEstado('Sem internet: guardado no aparelho, envia quando voltar', 'aviso-estado');
  else if (/jwt/i.test(error.message || '')) mostrarEstado('Sessão vencida: guardado no aparelho. Saia e entre de novo.', 'erro-estado');
  else mostrarEstado('Não foi possível salvar. Guardado no aparelho.', 'erro-estado');
  return false;
}

function agendarSalvar() {
  if (!atual || travada()) return;
  atual.versao = (atual.versao || 0) + 1;
  guardarNoAparelho(atual);
  mostrarEstado('Alterações não salvas…');
  clearTimeout(timerSalvar);
  timerSalvar = setTimeout(salvarAgora, 1200);
}

async function enviarFila() {
  const f = lerFila();
  for (const v of Object.values(f)) {
    if (atual && v.id === atual.id) continue;
    if (!(v.dados.unidade || '').trim()) continue;
    const error = await enviar(v);
    if (!error) tirarDoAparelho(v.id, v.versao);
    else if (semConexao(error)) return;
  }
}
window.addEventListener('online', async () => { await enviarFila(); if (atual) salvarAgora(); });

// ---------------------------------------------------------------------
// LISTA DE VISTORIAS
// ---------------------------------------------------------------------
let timerBusca = null;
$('busca').addEventListener('input', () => { clearTimeout(timerBusca); timerBusca = setTimeout(listar, 300); });

async function listar() {
  const alvo = $('lista');
  const termo = $('busca').value.replace(/[,()*%\\]/g, ' ').trim();
  let q = sb.from('vistorias')
    .select('id, empreendimento, unidade, cliente, data, status, vistoria_itens(id)')
    .eq('vistoria_itens.situacao', 'pend')
    .order('data', { ascending: false })
    .order('criado_em', { ascending: false })
    .limit(50);
  if (termo) q = q.or(['empreendimento', 'unidade', 'cliente'].map((c) => c + '.ilike.*' + termo + '*').join(','));
  const { data, error } = await q;

  const fila = Object.values(lerFila());
  const naFila = new Set(fila.map((v) => v.id));
  const linhas = [];
  fila.filter((v) => !(data || []).some((d) => d.id === v.id)).forEach((v) => linhas.push(cartaoLista({
    id: v.id, empreendimento: v.dados.empreendimento, unidade: v.dados.unidade || '(sem unidade)', cliente: v.dados.cliente,
    data: v.dados.data, status: v.status, pend: Object.values(v.itens).filter((x) => x.s === 'pend').length,
  }, true, v)));
  (data || []).forEach((d) => linhas.push(cartaoLista({ ...d, pend: d.vistoria_itens.length }, naFila.has(d.id))));

  if (error && !linhas.length) {
    alvo.replaceChildren(el('p', { class: 'vazio', text: semConexao(error) ? 'Sem internet. As vistorias aparecem quando a conexão voltar.' : 'Não foi possível carregar as vistorias.' }));
    console.error(error);
    return;
  }
  alvo.replaceChildren(...(linhas.length ? linhas : [el('p', { class: 'vazio', text: termo ? 'Nenhuma vistoria encontrada.' : 'Nenhuma vistoria ainda.' })]));
}

function cartaoLista(v, pendenteEnvio, local) {
  const b = el('button', { class: 'item-lista', type: 'button' },
    el('span', { class: 'il-titulo', text: [v.empreendimento, v.unidade].filter(Boolean).join(' · ') }),
    el('span', { class: 'il-sub', text: [dataBR(v.data), v.cliente].filter(Boolean).join(' · ') }),
    el('span', { class: 'il-selos' },
      el('span', { class: 'selo ' + (v.status === 'concluida' ? 'selo-ok' : 'selo-rasc'), text: v.status === 'concluida' ? 'Concluída' : 'Rascunho' }),
      ...(v.pend ? [el('span', { class: 'selo selo-pend', text: v.pend + (v.pend === 1 ? ' pendência' : ' pendências') })] : []),
      ...(pendenteEnvio ? [el('span', { class: 'selo selo-fila', text: 'Não enviada' })] : [])));
  b.addEventListener('click', () => (local ? abrirLocal(local) : abrirVistoria(v.id)));
  return b;
}

// ---------------------------------------------------------------------
// ABRIR / NOVA
// ---------------------------------------------------------------------
function mostrarLista() {
  atual = null;
  $('telaVistoria').hidden = true;
  $('telaLista').hidden = false;
  window.scrollTo(0, 0);
  listar();
}

$('btnNova').addEventListener('click', () => {
  abrirLocal({ id: crypto.randomUUID(), dados: { data: hoje() }, status: 'rascunho', itens: {}, nova: true });
});

$('btnVoltar').addEventListener('click', async () => {
  if (timerSalvar) await salvarAgora();
  mostrarLista();
});

async function abrirVistoria(id) {
  const local = lerFila()[id];
  if (local) return abrirLocal(local);
  const { data: v, error } = await sb.from('vistorias')
    .select('id, empreendimento, unidade, cliente, data, vistoriador, status, vistoria_itens(comodo, item, situacao, obs)')
    .eq('id', id).maybeSingle();
  if (error || !v) { alert('Não foi possível abrir a vistoria.'); console.error(error); return; }
  const itens = {};
  v.vistoria_itens.forEach((x) => { itens[chaveItem(x.comodo, x.item)] = { comodo: x.comodo, item: x.item, s: x.situacao, obs: x.obs || '' }; });
  abrirLocal({
    id: v.id, status: v.status, itens,
    dados: { empreendimento: v.empreendimento || '', unidade: v.unidade, cliente: v.cliente || '', data: v.data, vistoriador: v.vistoriador || '' },
  });
}

function abrirLocal(v) {
  atual = v;
  $('telaLista').hidden = true;
  $('telaVistoria').hidden = false;
  window.scrollTo(0, 0);
  montarDados();
  montarComodos();
  atualizar();
  ajustarTrava();
  if (lerFila()[v.id]) { mostrarEstado('Guardado no aparelho, enviando…', 'aviso-estado'); salvarAgora(); }
  else mostrarEstado(v.nova ? 'Nova vistoria' : (travada() ? '' : 'Salvo'), v.nova ? '' : 'ok-estado');
}

function ajustarTrava() {
  const t = travada();
  document.querySelectorAll('#telaVistoria input, #telaVistoria textarea').forEach((e) => { e.disabled = t; });
  $('concluir').hidden = t;
  $('reabrir').hidden = !(papel === 'admin' && atual.status === 'concluida');
  $('apagar').hidden = !(papel === 'admin' && !atual.nova);
  const aviso = $('avisoTravada');
  if (atual.status === 'concluida') { aviso.hidden = false; aviso.textContent = 'Vistoria concluída: não pode mais ser alterada.' + (papel === 'admin' ? ' Para corrigir, reabra.' : ''); }
  else if (!podeEditar()) { aviso.hidden = false; aviso.textContent = 'Você tem acesso só de leitura.'; }
  else aviso.hidden = true;
}

// ---------------------------------------------------------------------
// TELA DA VISTORIA
// ---------------------------------------------------------------------
function montarDados() {
  $('lista-emp').replaceChildren(...EMPREENDIMENTOS.map((e) => el('option', { value: e })));
  CAMPOS.forEach((c) => {
    $(c).value = atual.dados[c] || '';
    $(c).oninput = () => { atual.dados[c] = $(c).value; agendarSalvar(); };
  });
}

function montarComodos() {
  const alvo = $('comodos');
  alvo.replaceChildren();
  COMODOS.forEach((c, ci) => {
    const det = el('details', { class: 'cartao comodo' },
      el('summary', {}, el('span', { class: 'nome-comodo', text: c.nome }), el('span', { class: 'contagem' })));
    det.dataset.comodo = c.nome;
    if (ci === 0) det.open = true;
    c.itens.forEach((item, ii) => det.append(montarItem(c.nome, item, ci + '-' + ii)));
    alvo.append(det);
  });
}

function montarItem(comodo, item, id) {
  const k = chaveItem(comodo, item);
  const v = atual.itens[k] || {};
  const linha = el('div', { class: 'item' });
  const opcoes = el('div', { class: 'opcoes', role: 'radiogroup', 'aria-label': item });
  SITUACOES.forEach(([valor, rotulo]) => {
    const inp = el('input', { type: 'radio', name: 'i' + id, value: valor, id: 'i' + id + valor });
    if (v.s === valor) inp.checked = true;
    inp.addEventListener('change', () => {
      atual.itens[k] = { ...(atual.itens[k] || { comodo, item }), s: valor };
      linha.classList.toggle('com-pend', valor === 'pend');
      if (valor === 'pend') linha.querySelector('textarea').focus();
      atualizar(); agendarSalvar();
    });
    opcoes.append(inp, el('label', { for: 'i' + id + valor, class: 'op-' + valor, text: rotulo }));
  });
  const obs = el('textarea', { rows: '2', maxlength: '1000', placeholder: 'Descreva a pendência (local, tamanho, o que precisa)', 'aria-label': 'Pendência: ' + item });
  obs.value = v.obs || '';
  obs.addEventListener('input', () => {
    atual.itens[k] = { ...(atual.itens[k] || { comodo, item }), obs: obs.value };
    atualizar(); agendarSalvar();
  });
  linha.append(el('p', { class: 'nome-item', text: item }), opcoes, obs);
  linha.classList.toggle('com-pend', v.s === 'pend');
  return linha;
}

// Pendências na ordem da lista; itens que saíram da lista (versão antiga) vão no fim.
function pendencias() {
  const ordem = [];
  COMODOS.forEach((c) => c.itens.forEach((i) => ordem.push(chaveItem(c.nome, i))));
  const todas = Object.keys(atual.itens);
  return [...ordem.filter((k) => todas.includes(k)), ...todas.filter((k) => !ordem.includes(k))]
    .map((k) => atual.itens[k]).filter((x) => x.s === 'pend')
    .map((x) => ({ comodo: x.comodo, item: x.item, obs: (x.obs || '').trim() }));
}

function atualizar() {
  let total = 0, feitos = 0;
  document.querySelectorAll('.comodo').forEach((det) => {
    const c = COMODOS.find((x) => x.nome === det.dataset.comodo);
    let f = 0, p = 0;
    c.itens.forEach((i) => {
      const v = atual.itens[chaveItem(c.nome, i)];
      if (v && v.s) f++;
      if (v && v.s === 'pend') p++;
    });
    total += c.itens.length; feitos += f;
    const cont = det.querySelector('.contagem');
    cont.textContent = f + '/' + c.itens.length + (p ? ' · ' + p + ' pend.' : '');
    cont.classList.toggle('tem-pend', p > 0);
    cont.classList.toggle('completo', f === c.itens.length && p === 0);
  });
  const pend = pendencias();
  $('feitos').textContent = feitos;
  $('total').textContent = total;
  $('pendencias').textContent = pend.length;
  $('rot-pend').textContent = pend.length === 1 ? 'pendência' : 'pendências';
  $('barra').style.width = (total ? (feitos / total) * 100 : 0) + '%';
  $('lista-pend').replaceChildren(...pend.map((p) =>
    el('li', {}, el('strong', { text: p.comodo + ' › ' + p.item }), document.createTextNode(p.obs ? ': ' + p.obs : ''))));
  $('sem-pend').hidden = pend.length > 0;
}

function textoResumo() {
  const d = atual.dados;
  const pend = pendencias();
  const linhas = [
    'Vistoria de entrega: ' + [d.empreendimento, d.unidade].filter(Boolean).join(', ') + (atual.status === 'concluida' ? ' (concluída)' : ''),
    [d.cliente && 'Cliente: ' + d.cliente, d.data && 'Data: ' + dataBR(d.data), d.vistoriador && 'Vistoriador: ' + d.vistoriador].filter(Boolean).join(' · '),
    'Itens verificados: ' + $('feitos').textContent + ' de ' + $('total').textContent,
    '',
  ];
  if (pend.length) {
    linhas.push('PENDÊNCIAS (' + pend.length + ')');
    pend.forEach((p, n) => linhas.push((n + 1) + '. ' + p.comodo + ' › ' + p.item + (p.obs ? ': ' + p.obs : '')));
  } else {
    linhas.push('Nenhuma pendência.');
  }
  return linhas.join('\n');
}

$('copiar').addEventListener('click', async () => {
  const b = $('copiar');
  try { await navigator.clipboard.writeText(textoResumo()); b.textContent = 'Copiado!'; }
  catch { b.textContent = 'Não deu para copiar'; }
  setTimeout(() => { b.textContent = 'Copiar resumo'; }, 1600);
});

$('imprimir').addEventListener('click', () => {
  document.querySelectorAll('.comodo').forEach((d) => { d.open = true; });
  window.print();
});

$('concluir').addEventListener('click', async () => {
  if (!(atual.dados.unidade || '').trim()) { alert('Preencha a unidade antes de concluir.'); $('unidade').focus(); return; }
  const n = pendencias().length;
  if (!confirm('Concluir a vistoria' + (n ? ' com ' + n + (n === 1 ? ' pendência' : ' pendências') : '') + '? Depois disso ela não pode mais ser alterada.')) return;
  if (!(await salvarAgora())) { alert('Não foi possível salvar no banco agora. Tente concluir quando a conexão voltar.'); return; }
  const { error } = await sb.from('vistorias').update({ status: 'concluida' }).eq('id', atual.id);
  if (error) { alert('Não foi possível concluir. Tente de novo.'); console.error(error); return; }
  atual.status = 'concluida';
  ajustarTrava();
  mostrarEstado('Concluída', 'ok-estado');
});

$('reabrir').addEventListener('click', async () => {
  if (!confirm('Reabrir a vistoria para correção?')) return;
  const { error } = await sb.from('vistorias').update({ status: 'rascunho' }).eq('id', atual.id);
  if (error) { alert('Não foi possível reabrir.'); console.error(error); return; }
  atual.status = 'rascunho';
  ajustarTrava();
  mostrarEstado('Reaberta', 'ok-estado');
});

$('apagar').addEventListener('click', async () => {
  if (!confirm('Apagar esta vistoria e todos os itens? Não dá para desfazer.')) return;
  const { data, error } = await sb.from('vistorias').delete().eq('id', atual.id).select('id');
  if (error || !data.length) { alert('Não foi possível apagar.'); console.error(error); return; }
  tirarDoAparelho(atual.id);
  mostrarLista();
});

// ---------------------------------------------------------------------
// LOGIN (modelo do guia)
// ---------------------------------------------------------------------
function mostrarErro(msg) { $('erroLogin').textContent = msg; }

function tratarErroDaVolta() {
  const url = new URL(location.href);
  const erro = url.searchParams.get('error') || new URLSearchParams(location.hash.slice(1)).get('error');
  if (!erro) return;
  history.replaceState(null, '', url.pathname);
  mostrarErro(erro === 'access_denied' ? 'Login com a Microsoft cancelado.' : 'Não foi possível entrar com a Microsoft. Tente de novo.');
}

async function abrirApp() {
  const { data } = await sb.auth.getSession();
  if (new URL(location.href).searchParams.has('code')) history.replaceState(null, '', location.pathname);
  if (!data.session) return;
  const { data: p, error } = await sb.rpc('papel_atual');
  if (error || !p) {
    const quem = data.session.user.email;
    await sair();
    mostrarErro('A conta ' + quem + ' não está no cadastro de acessos deste app. Peça a liberação a um administrador.');
    return;
  }
  papel = p;
  email = data.session.user.email;
  $('telaLogin').hidden = true; $('telaLogin').style.display = 'none';
  $('telaApp').hidden = false;
  $('quem').textContent = email + ' · ' + ({ admin: 'administrador', vistoriador: 'vistoriador', leitor: 'somente leitura' }[papel] || papel);
  $('btnNova').hidden = !podeEditar();
  armarInatividade();
  await enviarFila();
  mostrarLista();
}

async function sair() {
  if (timerSalvar) await salvarAgora();
  clearTimeout(timerInatividade); timerInatividade = null;
  papel = null; email = null; atual = null;
  $('lista').replaceChildren(); $('comodos').replaceChildren(); $('quem').textContent = '';
  $('telaApp').hidden = true; $('telaLogin').hidden = false; $('telaLogin').style.display = 'flex';
  try { await Promise.race([sb.auth.signOut(), new Promise((ok) => setTimeout(ok, 4000))]); } catch { /* segue */ }
  try { Object.keys(localStorage).forEach((k) => { if (/^sb-.*-auth-token/.test(k)) localStorage.removeItem(k); }); } catch { /* segue */ }
}

function armarInatividade() {
  clearTimeout(timerInatividade);
  timerInatividade = setTimeout(sair, INATIVIDADE_MS);
}
['click', 'keydown', 'scroll', 'touchstart'].forEach((ev) =>
  document.addEventListener(ev, () => { if (timerInatividade) armarInatividade(); }, { passive: true }));

$('btnEntrar').addEventListener('click', async () => {
  $('btnEntrar').disabled = true;
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'azure',
    options: { redirectTo: location.origin + location.pathname, scopes: 'email profile' },
  });
  if (error) { $('btnEntrar').disabled = false; mostrarErro('Não foi possível entrar com a Microsoft. Tente de novo.'); }
});
$('btnSair').addEventListener('click', sair);
$('versao').textContent = VERSAO;

(async function iniciar() {
  tratarErroDaVolta();
  await abrirApp();
})();
