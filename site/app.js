// =====================================================================
// MUDE AQUI AO VIVO: acrescente um cômodo ou um item, faça commit e push,
// e o Coolify publica a versão nova em ~1 minuto.
// =====================================================================
const VERSAO = 'v1';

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

const CHAVE = 'vistoria-fgr-v1';
const CAMPOS = ['empreendimento', 'unidade', 'cliente', 'data', 'vistoriador'];
const $ = (id) => document.getElementById(id);
const chaveItem = (c, i) => c + ' › ' + i;

let estado = carregar();

function vazio() {
  return { dados: { data: new Date().toISOString().slice(0, 10) }, itens: {} };
}
function carregar() {
  try {
    const s = JSON.parse(localStorage.getItem(CHAVE));
    if (s && s.dados && s.itens) return s;
  } catch { /* sem armazenamento: começa vazio */ }
  return vazio();
}
function salvar() {
  try { localStorage.setItem(CHAVE, JSON.stringify(estado)); } catch { /* segue sem salvar */ }
}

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

// ---------- cômodos e itens ----------
function montarComodos() {
  const alvo = $('comodos');
  alvo.replaceChildren();
  COMODOS.forEach((c, ci) => {
    const contagem = el('span', { class: 'contagem' });
    const det = el('details', { class: 'cartao comodo' },
      el('summary', {}, el('span', { class: 'nome-comodo', text: c.nome }), contagem));
    det.dataset.comodo = c.nome;
    if (ci === 0) det.open = true;
    c.itens.forEach((item, ii) => det.append(montarItem(c.nome, item, ci + '-' + ii)));
    alvo.append(det);
  });
}

function montarItem(comodo, item, id) {
  const k = chaveItem(comodo, item);
  const atual = estado.itens[k] || {};
  const linha = el('div', { class: 'item' });
  linha.dataset.chave = k;
  const opcoes = el('div', { class: 'opcoes', role: 'radiogroup', 'aria-label': item });
  [['ok', 'OK'], ['pend', 'Pendência'], ['na', 'N/A']].forEach(([valor, rotulo]) => {
    const inp = el('input', { type: 'radio', name: 'i' + id, value: valor, id: 'i' + id + valor });
    if (atual.s === valor) inp.checked = true;
    inp.addEventListener('change', () => marcar(k, valor, linha));
    opcoes.append(inp, el('label', { for: 'i' + id + valor, class: 'op-' + valor, text: rotulo }));
  });
  const obs = el('textarea', { rows: '2', placeholder: 'Descreva a pendência (local, tamanho, o que precisa)', 'aria-label': 'Pendência: ' + item });
  obs.value = atual.obs || '';
  obs.addEventListener('input', () => {
    estado.itens[k] = { ...(estado.itens[k] || {}), obs: obs.value };
    salvar(); atualizar();
  });
  linha.append(el('p', { class: 'nome-item', text: item }), opcoes, obs);
  linha.classList.toggle('com-pend', atual.s === 'pend');
  linha.classList.toggle('marcado', !!atual.s);
  return linha;
}

function marcar(k, valor, linha) {
  estado.itens[k] = { ...(estado.itens[k] || {}), s: valor };
  linha.classList.toggle('com-pend', valor === 'pend');
  linha.classList.add('marcado');
  if (valor === 'pend') linha.querySelector('textarea').focus();
  salvar(); atualizar();
}

// ---------- totais e resumo ----------
function pendencias() {
  const lista = [];
  COMODOS.forEach((c) => c.itens.forEach((i) => {
    const v = estado.itens[chaveItem(c.nome, i)];
    if (v && v.s === 'pend') lista.push({ comodo: c.nome, item: i, obs: (v.obs || '').trim() });
  }));
  return lista;
}

function atualizar() {
  let total = 0, feitos = 0;
  document.querySelectorAll('.comodo').forEach((det) => {
    const c = COMODOS.find((x) => x.nome === det.dataset.comodo);
    let f = 0, p = 0;
    c.itens.forEach((i) => {
      const v = estado.itens[chaveItem(c.nome, i)];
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

function dataBR(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.split('-');
  return d + '/' + m + '/' + a;
}

function textoResumo() {
  const d = estado.dados;
  const pend = pendencias();
  const linhas = [
    'Vistoria de entrega: ' + [d.empreendimento, d.unidade].filter(Boolean).join(', '),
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

// ---------- dados da vistoria e botões ----------
function montarDados() {
  $('lista-emp').replaceChildren(...EMPREENDIMENTOS.map((e) => el('option', { value: e })));
  CAMPOS.forEach((c) => {
    $(c).value = estado.dados[c] || '';
    $(c).oninput = () => { estado.dados[c] = $(c).value; salvar(); };
  });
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
$('nova').addEventListener('click', () => {
  if (!confirm('Apagar esta vistoria e começar outra?')) return;
  estado = vazio(); salvar(); iniciar();
});

function iniciar() {
  montarDados();
  montarComodos();
  atualizar();
}
$('versao').textContent = VERSAO;
iniciar();
