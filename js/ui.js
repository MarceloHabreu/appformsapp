// Tela: tudo que lê ou altera o HTML. Não conhece regras de negócio nem envio.

import { DEPOSITOS, VERSAO } from './config.js';
import { separarLinha, resumir, semConfirmacao, tipoDaLinha } from './count-engine.js';
import { buscarProduto, pesquisarProdutos, totalProdutos, dataAtualizacao, semAcento } from './products.js';

const $ = (id) => document.getElementById(id);
export const el = {
  deposito: $('deposito'),
  codigo: $('codigo'),
  contagem: $('contagem'),
  form: $('formContagem'),
  lista: $('lista'),
};

const NOMES_DEPOSITO = new Map(DEPOSITOS);
const NOMES_STATUS = { pendente: 'Pendente', enviando: 'Enviando', enviado: 'Enviado', erro: 'Erro' };
const LIMITE_PESQUISA = 60;

/** Cria um elemento. Textos entram sempre como texto, nunca como HTML. */
function criar(tag, props = {}, ...filhos) {
  const no = Object.assign(document.createElement(tag), props);
  no.append(...filhos);
  return no;
}

export const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
export const vibrar = (ms) => navigator.vibrate?.(ms);

// ---------- Versão ----------

export function mostrarVersao() {
  document.title = `📦 FormsApp - Contagem v${VERSAO}`;
  for (const no of document.querySelectorAll('[data-versao]')) no.textContent = `v${VERSAO}`;
}

// ---------- Telas ----------

export function irPara(tela) {
  document.body.dataset.tela = tela;
  for (const aba of document.querySelectorAll('.aba')) {
    if (aba.dataset.ir === tela) aba.setAttribute('aria-current', 'page');
    else aba.removeAttribute('aria-current');
  }
}

// ---------- Mensagens rápidas ----------

const toast = $('toast');
let relogioToast;

export function avisar(texto, { erro = false, acao = '', aoAcionar = null, ms = erro ? 5000 : 2600 } = {}) {
  clearTimeout(relogioToast);
  esconderToast();
  $('toastTexto').textContent = texto;
  toast.classList.toggle('erro', erro);
  const botao = $('toastAcao');
  botao.hidden = !acao;
  botao.textContent = acao;
  botao.onclick = () => { esconderToast(); aoAcionar?.(); };
  // popover fica acima das janelas abertas; navegadores antigos usam a classe
  if (toast.showPopover) toast.showPopover();
  else toast.classList.add('aberto');
  if (erro) vibrar(60);
  relogioToast = setTimeout(esconderToast, ms);
}

toast.addEventListener('click', esconderToast);

function esconderToast() {
  if (!toast.hidePopover) toast.classList.remove('aberto');
  else if (toast.matches(':popover-open')) toast.hidePopover();
}

// ---------- Janelas (ESC, clique fora e botão fechar) ----------

for (const dlg of document.querySelectorAll('dialog')) {
  let apertouFora = false;
  const fora = (e) => {
    if (e.target !== dlg) return false;
    const r = dlg.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };
  // Só fecha se o toque começou e terminou fora: arrastar o dedo não fecha sem querer.
  dlg.addEventListener('pointerdown', (e) => { apertouFora = fora(e); });
  dlg.addEventListener('click', (e) => {
    if ((apertouFora && fora(e)) || e.target.closest('[data-fechar]')) dlg.close();
  });
}

/**
 * Pergunta ao operador. Resolve com null (fechou/cancelou) ou { marcado }.
 * linhas: textos dos parágrafos; destaque: elemento logo abaixo do título; detalhes: textos em lista.
 */
export function confirmar({ titulo, destaque = null, linhas = [], detalhes = [], sim, nao = 'Cancelar', perigo = false, opcao = '' }) {
  esconderToast();
  const dlg = $('dlgConfirmar');
  $('tituloConfirmar').textContent = titulo;
  $('textoConfirmar').replaceChildren(
    ...(destaque ? [destaque] : []),
    ...linhas.map((t) => criar('p', { textContent: t })),
    ...(detalhes.length ? [criar('ul', {}, ...detalhes.map((t) => criar('li', { textContent: t })))] : []),
  );
  const caixa = $('opcaoConfirmar');
  caixa.hidden = !opcao;
  caixa.querySelector('span').textContent = opcao;
  caixa.querySelector('input').checked = false;
  $('btnNao').textContent = nao;
  const botaoSim = $('btnSim');
  botaoSim.textContent = sim;
  botaoSim.className = `btn ${perigo ? 'btn-perigo' : 'btn-principal'}`;

  return new Promise((resolver) => {
    let resposta = null;
    botaoSim.onclick = () => {
      resposta = { marcado: caixa.querySelector('input').checked };
      dlg.close();
    };
    dlg.addEventListener('close', () => resolver(resposta), { once: true });
    dlg.showModal();
  });
}

// ---------- Formulário ----------

export function montarDepositos(selecionado) {
  el.deposito.replaceChildren(...DEPOSITOS.map(([valor, nome]) => new Option(nome, valor)));
  if (NOMES_DEPOSITO.has(selecionado)) el.deposito.value = selecionado;
}

export const nomeDeposito = (deposito) => NOMES_DEPOSITO.get(deposito) ?? deposito;

/** Nome do depósito que não quebra a linha no hífen. */
const depositoInteiro = (deposito) => criar('b', { className: 'inteiro', textContent: nomeDeposito(deposito) });

// ---------- Modo e fila de recontagem ----------

export function mostrarModo(modo, travado) {
  for (const opcao of $('modo').querySelectorAll('input')) {
    opcao.checked = opcao.value === modo;
    opcao.disabled = travado;
  }
  document.body.dataset.modo = modo;
}

export function ligarModo({ trocar, atualizarFila, escolherRodada, escolherItem, corrigirItem, trocarProduto, verLista, irParaItens, aoFiltrar }) {
  $('modo').addEventListener('change', (e) => trocar(e.target.value));
  $('btnIrContagem').addEventListener('click', () => trocar('contagem'));
  $('btnTrocarProduto').addEventListener('click', trocarProduto);
  $('btnVerLista').addEventListener('click', verLista);
  $('btnAtualizarFila').addEventListener('click', atualizarFila);
  $('filaFiltro').addEventListener('input', aoFiltrar);
  $('filaRodadas').addEventListener('click', (e) => {
    const botao = e.target.closest('button');
    if (botao) escolherRodada(Number(botao.dataset.rodada));
  });
  $('filaLista').addEventListener('click', (e) => {
    const { dataset } = e.target.closest('button') ?? {};
    if (!dataset) return;
    if (dataset.ir === 'itens') irParaItens();
    else if (dataset.deposito) {
      el.deposito.value = dataset.deposito;
      el.deposito.dispatchEvent(new Event('change'));
    } else if (dataset.id) corrigirItem(dataset.id);
    else escolherItem(dataset.codigo, Number(dataset.rodada));
  });
}

/** "lista": produtos da recontagem, sem teclado. "contar": formulário com o teclado. */
export function mostrarPasso(passo) {
  if (document.body.dataset.passo === passo) return;
  document.body.dataset.passo = passo;
  document.querySelector('#telaContar .rolagem').scrollTop = 0;
}

export function limparFiltro() {
  $('filaFiltro').value = '';
}

/** Produto que está sendo recontado; null esconde o cartão. */
export function mostrarAlvo(alvo) {
  $('alvo').hidden = !alvo;
  if (!alvo) return;
  $('alvoNome').textContent = nomeProduto(alvo.codigo) || 'Produto sem nome no cadastro';
  $('alvoInfo').replaceChildren(`Código ${alvo.codigo}, Recontagem ${alvo.rodada} no `, depositoInteiro(el.deposito.value));
}

/** Quantos produtos faltam aparece no próprio seletor de depósito, só na recontagem. */
export function mostrarFaltasNosDepositos(faltam) {
  for (const opcao of el.deposito.options) {
    const n = faltam?.get(opcao.value);
    opcao.textContent = NOMES_DEPOSITO.get(opcao.value) + (n ? ` (${n} para rctg)` : '');
  }
}

const icone = (id) => {
  const molde = document.createElement('template');
  molde.innerHTML = `<svg aria-hidden="true"><use href="#${id}"/></svg>`;
  return molde.content;
};

function cartaoFila({ titulo, info, feito = '', rascunho = '', desativado = false, dados }) {
  const botao = criar(
    'button',
    { type: 'button', className: `fila-item${feito ? ' feito' : ''}`, disabled: desativado },
    criar(
      'span',
      { className: 'fila-textos' },
      criar('strong', { textContent: titulo }),
      criar('span', { textContent: info }),
      ...(feito ? [criar('span', { className: 'fila-feito', textContent: feito })] : []),
      ...(rascunho ? [criar('span', { className: 'fila-rascunho', textContent: rascunho })] : []),
    ),
    ...(desativado && !feito ? [] : [icone(feito ? 'i-certo' : 'i-seta')]),
  );
  Object.assign(botao.dataset, dados);
  return criar('li', {}, botao);
}

/**
 * estado: { buscando, erro, atualizadaEm, rodada, rodadas, itens, feitos, outros, rascunho }
 * itens: os da recontagem mostrada, com a chave
 * feitos: Map chave -> { id, contagem, aberto } do que já foi recontado neste aparelho
 * rascunho: { chave, texto } digitado e ainda não adicionado, ou null
 */
export function mostrarFila(estado) {
  $('painelFila').hidden = !estado;
  if (!estado) return;
  const { buscando, erro, atualizadaEm, rodada, rodadas, itens, feitos, outros, rascunho } = estado;
  const feito = (i) => i.enviado || feitos.has(i.chave);
  const pendentes = itens.filter((i) => !feito(i));
  const faltam = pendentes.length;

  $('filaResumo').textContent = itens.length
    ? faltam
      ? `Recontagem ${rodada}: ${faltam === 1 ? 'falta' : 'faltam'} ${faltam} de ${itens.length}`
      : `Recontagem ${rodada} concluída`
    : atualizadaEm
      ? 'Nada para recontar aqui'
      : 'Lista ainda não carregada';

  const quando = atualizadaEm
    ? new Date(atualizadaEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '';
  const info = $('filaInfo');
  info.textContent = buscando
    ? 'Buscando na planilha...'
    : [erro, quando && `${erro ? 'Mostrando a lista de' : 'Atualizada em'} ${quando}`].filter(Boolean).join(' ');
  info.classList.toggle('erro', Boolean(erro) && !buscando);
  $('btnAtualizarFila').disabled = buscando;

  const barra = $('filaProgresso');
  barra.hidden = !itens.length;
  barra.max = itens.length || 1;
  barra.value = itens.length - faltam;

  const chips = $('filaRodadas');
  chips.hidden = rodadas.length < 2;
  chips.replaceChildren(
    ...rodadas.map((r) => {
      const chip = criar('button', { type: 'button', textContent: `Recontagem ${r}` });
      chip.dataset.rodada = r;
      chip.setAttribute('aria-pressed', String(r === rodada));
      return chip;
    }),
  );

  // Filtro só quando a lista é longa o bastante para precisar dele
  const filtro = $('filaFiltro');
  filtro.hidden = itens.length <= 8;
  const palavras = filtro.hidden ? [] : semAcento(filtro.value).split(/\s+/).filter(Boolean);
  const visivel = (i) => {
    const texto = semAcento(`${i.codigo} ${nomeProduto(i.codigo)}`);
    return palavras.every((p) => texto.includes(p));
  };

  const cartaoDoItem = (i) => {
    const meu = feitos.get(i.chave);
    return cartaoFila({
      titulo: nomeProduto(i.codigo) || 'Produto sem nome no cadastro',
      info: `Código ${i.codigo}`,
      feito: meu ? `${meu.aberto ? 'Recontado' : 'Enviado'}: ${comQuebras(meu.contagem)}` : i.enviado ? 'Enviado' : '',
      rascunho: rascunho?.chave === i.chave ? `Digitado, falta adicionar: ${comQuebras(rascunho.texto)}` : '',
      desativado: feito(i) && !meu?.aberto,
      dados: meu?.aberto ? { id: meu.id } : { codigo: i.codigo, rodada: i.rodada },
    });
  };
  const titulo = (texto) => criar('li', { className: 'fila-titulo', textContent: texto });
  const abertos = pendentes.filter(visivel);
  const prontos = itens.filter(feito).filter(visivel);

  // Ordem: o que falta aqui; sem nada faltando, o próximo passo; por último, o que já foi feito.
  const cartoes = abertos.map(cartaoDoItem);
  if (!faltam) {
    if ([...feitos.values()].some((f) => f.aberto)) {
      cartoes.push(cartaoFila({ titulo: 'Ir para o envio', info: 'Há recontagens prontas na tela Itens', dados: { ir: 'itens' } }));
    }
    if (outros.length) cartoes.push(titulo('Outros depósitos para recontar'));
    for (const [deposito, n] of outros) {
      const conhecido = NOMES_DEPOSITO.has(deposito);
      cartoes.push(
        cartaoFila({
          titulo: conhecido ? nomeDeposito(deposito) : `Depósito "${deposito}"`,
          info: conhecido ? `${n} para rctg` : `${n} para rctg, mas o app não conhece este depósito. Corrija na aba Recontagem_Fila.`,
          desativado: !conhecido,
          dados: { deposito },
        }),
      );
    }
  }
  if (prontos.length) cartoes.push(titulo('Já recontados'), ...prontos.map(cartaoDoItem));

  const semResultado = palavras.length > 0 && !abertos.length && !prontos.length;
  $('filaTexto').textContent = semResultado ? 'Nenhum produto da lista combina com o filtro.' : '';
  $('filaTexto').hidden = !semResultado;
  $('filaLista').replaceChildren(...cartoes);
}

export function mostrarDescricao(texto = '', tipo = '') {
  const p = $('descricao');
  p.textContent = texto;
  p.className = `descricao ${tipo}`;
}

export function mostrarDica(texto = '', tipo = '') {
  const p = $('dicaContagem');
  p.textContent = texto;
  p.className = `descricao ${tipo}`;
}

export function marcarInvalido(campo, invalido) {
  campo.classList.toggle('invalido', invalido);
  campo.setAttribute('aria-invalid', String(invalido));
}

// ---------- Campo de contagem ----------
// Depois de cada '+' vai um espaço de largura zero, que só permite a quebra de linha
// ali: assim "12p" nunca aparece partido em "1" e "2p". Ele existe apenas na tela;
// lerContagem() devolve o texto exato que o conferente digitou.

const QUEBRA = '\u200B';
const semQuebras = (texto) => texto.replaceAll(QUEBRA, '');
const comQuebras = (texto) => texto.replaceAll('+', `+${QUEBRA}`);

export const lerContagem = () => semQuebras(el.contagem.value);

export function definirContagem(texto) {
  el.contagem.value = comQuebras(texto);
  ajustarAltura();
}

/** Teclado físico: aceita maiúsculas e vírgula. O resto fica visível para a validação apontar. */
export function formatarContagem() {
  const campo = el.contagem;
  const cursor = semQuebras(campo.value.slice(0, campo.selectionStart));
  const texto = lerContagem().toLowerCase().replaceAll(',', '.');
  const formatado = comQuebras(texto);
  if (formatado !== campo.value) {
    campo.value = formatado;
    // Logo após um '+', o cursor fica antes da quebra invisível.
    const posicao = comQuebras(cursor).length - (cursor.endsWith('+') ? 1 : 0);
    campo.setSelectionRange(posicao, posicao);
  }
  ajustarAltura();
}

function ajustarAltura() {
  const campo = el.contagem;
  campo.classList.toggle('longa', lerContagem().length > 14);
  campo.style.height = 'auto';
  if (!campo.scrollHeight) return; // tela oculta: focar() ajusta quando ela aparecer
  campo.style.height = `${campo.scrollHeight + campo.offsetHeight - campo.clientHeight}px`;
}
window.addEventListener('resize', ajustarAltura);

export function limparFormulario() {
  el.codigo.value = '';
  definirContagem('');
  mostrarDescricao();
  mostrarDica();
  marcarInvalido(el.codigo, false);
  marcarInvalido(el.contagem, false);
}

export function mostrarEdicao(ativa) {
  $('avisoEdicao').hidden = !ativa;
}

/** Nome do produto no cache local, ou texto vazio se ele não estiver lá. */
const nomeProduto = (codigo) => buscarProduto(codigo ?? '')?.descricao || '';

export function mostrarUltimo(item, aoTocar) {
  const botao = $('ultimoItem');
  botao.hidden = !item;
  if (!item) return;
  const { codigo, contagem, hora, rodada } = separarLinha(item.linha);
  botao.replaceChildren(
    'Último: ',
    criar('b', { textContent: `${nomeProduto(codigo) || codigo} = ${comQuebras(contagem)}` }),
    ` às ${hora.slice(0, 5)}${rodada ? `, Recontagem ${rodada}` : ''}. Toque para corrigir.`,
  );
  botao.onclick = () => aoTocar(item.id);
}

// ---------- Teclado fixo ----------

let campoAtivo = el.codigo;
export const campoEmUso = () => campoAtivo;

/** Em telas baixas, traz o campo e a mensagem dele para cima do teclado. */
function manterVisivel(campo) {
  // No código começa um item novo: o modo e o depósito precisam estar à vista.
  if (campo === el.codigo) campo.closest('.rolagem').scrollTop = 0;
  campo.closest('.campo').scrollIntoView({ block: 'nearest' });
}

export function focar(campo) {
  campoAtivo = campo;
  campo.focus({ preventScroll: true });
  if (campo === el.contagem) ajustarAltura();
  manterVisivel(campo);
  ajustarTeclado();
}

let editandoAgora = false;
export function ajustarTeclado(editando = editandoAgora) {
  editandoAgora = editando;
  const noCodigo = campoAtivo === el.codigo;
  for (const tecla of document.querySelectorAll('.tecla-op')) tecla.disabled = noCodigo;
  $('teclaConfirmar').textContent = noCodigo ? 'Próximo' : editando ? 'Salvar' : 'Adicionar';
}

function escreverNoCampo(texto) {
  const campo = campoAtivo;
  if (document.activeElement !== campo) {
    // Sem foco (depois de fechar uma janela ou trocar o depósito): continua do final.
    // O foco vem antes de escrever, porque focar o código seleciona tudo e a
    // próxima tecla apagaria o que acabou de ser digitado.
    campo.focus({ preventScroll: true });
    campo.setSelectionRange(campo.value.length, campo.value.length);
  }
  let de = campo.selectionStart;
  const ate = campo.selectionEnd;
  if (texto === '' && de === ate) {
    if (campo.value[de - 1] === QUEBRA) de -= 1; // apaga o '+' junto com a quebra invisível
    de = Math.max(0, de - 1);
  }
  campo.setRangeText(texto, de, ate, 'end');
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  manterVisivel(campo);
}

export function ligarTeclado(aoConfirmar) {
  const teclado = $('teclado');
  // Mantém o foco (e o cursor) no campo enquanto as teclas são tocadas.
  teclado.addEventListener('pointerdown', (e) => e.preventDefault());
  teclado.addEventListener('mousedown', (e) => e.preventDefault());
  teclado.addEventListener('click', (e) => {
    const botao = e.target.closest('button');
    if (!botao || botao.disabled) return;
    vibrar(8);
    if (botao.dataset.tecla) escreverNoCampo(botao.dataset.tecla);
    else if (botao.dataset.acao === 'apagar') escreverNoCampo('');
    else aoConfirmar();
  });
  el.contagem.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault(); // no campo de várias linhas, Enter confirma em vez de pular linha
      aoConfirmar();
    } else if (e.key === 'Backspace' && !e.ctrlKey && !e.altKey && !e.metaKey) {
      e.preventDefault();
      escreverNoCampo('');
    }
  });
  for (const campo of [el.codigo, el.contagem]) {
    campo.addEventListener('focus', () => { campoAtivo = campo; ajustarTeclado(); manterVisivel(campo); });
  }
}

// ---------- Pesquisa de produtos ----------

export function ligarPesquisa(aoEscolher) {
  const dlg = $('dlgPesquisa');
  const termo = $('termo');

  const desenhar = () => {
    const { total, lista } = pesquisarProdutos(termo.value, LIMITE_PESQUISA);
    $('resumoPesquisa').textContent = !totalProdutos()
      ? 'A lista de produtos está vazia. Use Atualizar produtos no menu.'
      : total > lista.length
        ? `Mostrando ${lista.length} de ${total}. Digite mais para refinar.`
        : plural(total, 'produto encontrado', 'produtos encontrados');
    $('resultados').replaceChildren(
      ...lista.map((p) => {
        const botao = criar('button', { type: 'button' }, criar('b', { textContent: p.codigo }), p.descricao);
        botao.dataset.codigo = p.codigo;
        return criar('li', {}, botao);
      }),
    );
  };

  $('btnPesquisar').addEventListener('click', () => {
    termo.value = '';
    desenhar();
    dlg.showModal();
    termo.focus();
  });
  termo.addEventListener('input', desenhar);
  termo.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const botoes = $('resultados').querySelectorAll('button');
    if (botoes.length === 1) botoes[0].click();
    else termo.blur(); // recolhe o teclado do celular para mostrar os resultados
  });
  $('resultados').addEventListener('click', (e) => {
    const botao = e.target.closest('button');
    if (!botao) return;
    dlg.close();
    aoEscolher(botao.dataset.codigo);
  });
}

// ---------- Menu ----------

export function mostrarInfoProdutos(texto) {
  const data = dataAtualizacao();
  $('infoProdutos').textContent =
    texto ??
    (totalProdutos()
      ? `${plural(totalProdutos(), 'produto', 'produtos')}, atualizados em ${new Date(data).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`
      : 'Nenhum produto neste aparelho ainda');
}

export function ligarMenu(acoes) {
  const dlg = $('dlgMenu');
  $('btnMenu').addEventListener('click', () => { mostrarInfoProdutos(); dlg.showModal(); });
  $('btnAtualizar').addEventListener('click', acoes.atualizar);
  for (const [id, acao] of [['btnBackup', acoes.backup], ['btnApagarTudo', acoes.apagarTudo]]) {
    $(id).addEventListener('click', () => { dlg.close(); acao(); });
  }
  const arquivo = $('arquivoBackup');
  $('btnRestaurar').addEventListener('click', () => arquivo.click());
  arquivo.addEventListener('change', () => {
    const escolhido = arquivo.files[0];
    arquivo.value = ''; // permite escolher o mesmo arquivo de novo
    dlg.close();
    if (escolhido) acoes.restaurar(escolhido);
  });
}

export function ocuparAtualizacao(ocupado) {
  $('btnAtualizar').disabled = ocupado;
  mostrarInfoProdutos(ocupado ? 'Buscando a lista na planilha...' : undefined);
}

// ---------- Lista de itens ----------

/** "Nome = contagem", para as mensagens rápidas. */
export function resumoCurto({ linha }) {
  const { codigo, contagem } = separarLinha(linha);
  return `${nomeProduto(codigo) || codigo} = ${contagem}`;
}

/** Bloco com o que identifica o item, para a janela de exclusão. */
export function criarResumoItem({ linha }) {
  const { codigo, contagem, deposito, rodada } = separarLinha(linha);
  return criar(
    'div',
    { className: 'resumo-item' },
    criar('strong', { textContent: nomeProduto(codigo) || 'Produto fora da lista atual' }),
    criar('span', {}, `Código ${codigo}, ${rodada ? `Recontagem ${rodada} no ` : ''}`, depositoInteiro(deposito)),
    criar('span', { className: 'resumo-contagem', textContent: `Contagem: ${comQuebras(contagem ?? '')}` }),
  );
}

function desenharItem(item) {
  const { hora, deposito, codigo, contagem, rodada } = separarLinha(item.linha);
  const nome = nomeProduto(codigo);
  const status = semConfirmacao(item) ? 'Sem confirmação' : NOMES_STATUS[item.status];
  const corpo = criar(
    'button',
    { type: 'button', className: 'item-corpo' },
    criar(
      'span',
      { className: 'item-topo' },
      criar('span', { className: 'item-nome', textContent: nome || 'Produto fora da lista atual' }),
      criar('span', { className: 'item-contagem', textContent: comQuebras(contagem ?? '') }),
    ),
    criar(
      'span',
      { className: 'item-codigo' },
      `Código ${codigo}`,
      ...(tipoDaLinha(item.linha) === 'recontagem'
        ? [criar('span', { className: 'selo-rodada', textContent: `Recontagem ${rodada}` })]
        : []),
    ),
    criar(
      'span',
      { className: 'item-info' },
      criar('b', { textContent: status }),
      `, ${hora?.slice(0, 5)} no `,
      criar('span', { textContent: NOMES_DEPOSITO.get(deposito) ?? deposito }),
    ),
  );
  corpo.dataset.acao = 'editar';

  const li = criar('li', { className: 'item' }, corpo);
  li.dataset.id = item.id;
  li.dataset.status = item.status;
  if (item.status === 'pendente' || item.status === 'erro') {
    const lixo = criar('button', { type: 'button', className: 'btn-icone' });
    lixo.innerHTML = '<svg><use href="#i-lixo"/></svg>';
    lixo.dataset.acao = 'excluir';
    lixo.setAttribute('aria-label', `Excluir ${nome || codigo}, ${contagem}`);
    li.append(lixo);
  } else {
    corpo.disabled = true;
  }
  return li;
}

export function desenharLista(itens, enviandoAgora) {
  const r = resumir(itens);
  const total = $('totalItens');
  total.textContent = r.aEnviar;
  total.classList.toggle('com-erro', r.erro > 0);

  const partes = [];
  if (r.pendente + r.enviando) partes.push(plural(r.pendente + r.enviando, 'pendente', 'pendentes'));
  if (r.erro) partes.push(`${r.erro} com erro`);
  if (r.enviado) partes.push(plural(r.enviado, 'enviado', 'enviados'));
  $('resumo').textContent = r.total
    ? `${partes.join(', ')}.${r.aEnviar ? ' Toque em um item para alterar.' : ''}`
    : 'Nenhum item contado. Os itens adicionados em Contar aparecem aqui.';

  el.lista.replaceChildren(...[...itens].reverse().map(desenharItem));

  const enviar = $('btnEnviar');
  enviar.disabled = enviandoAgora || r.aEnviar === 0;
  enviar.textContent = enviandoAgora
    ? 'Enviando...'
    : r.aEnviar === 0
      ? 'Enviar contagem'
      : `${r.erro ? 'Reenviar' : 'Enviar'} ${plural(r.aEnviar, 'item', 'itens')}`;
  $('btnLimparEnviados').hidden = enviandoAgora || r.enviado === 0;
}

export function ligarLista({ editar, excluir, enviar, limparEnviados }) {
  el.lista.addEventListener('click', (e) => {
    const botao = e.target.closest('button[data-acao]');
    if (!botao) return;
    const { id } = botao.closest('.item').dataset;
    if (botao.dataset.acao === 'editar') editar(id);
    else excluir(id);
  });
  $('btnEnviar').addEventListener('click', enviar);
  $('btnLimparEnviados').addEventListener('click', limparEnviados);
}

// ---------- Painel de envio ----------

export function esconderPainel() {
  $('painelEnvio').hidden = true;
}

export function mostrarProgresso({ lote, lotes, confirmados, total }) {
  const painel = $('painelEnvio');
  painel.hidden = false;
  painel.className = 'painel-envio';
  painel.replaceChildren(
    criar('strong', { textContent: `Enviando lote ${lote} de ${lotes}` }),
    criar('p', { textContent: `${confirmados} de ${plural(total, 'item confirmado', 'itens confirmados')} pela planilha` }),
    criar('progress', { max: total, value: confirmados, ariaLabel: 'Itens confirmados' }),
  );
}

/** "Rótulo: 01-PICKING, 01-REPACK", sem partir um nome de depósito no meio. */
function linhaDepositos(rotulo, lista) {
  const p = criar('p', { className: 'lembrete-depositos', textContent: `${rotulo}: ` });
  lista.forEach((d, i) => {
    if (i) p.append(' ');
    p.append(criar('span', { textContent: (NOMES_DEPOSITO.get(d) ?? d) + (i < lista.length - 1 ? ',' : '') }));
  });
  return p;
}

/** Lembrete do que informar no grupo, montado a partir de motor.montarAvisos(). */
export function criarLembrete({ mensagens, faltando, depositos, geral, recontagens, observacoes }) {
  const caixa = criar('div', { className: 'lembrete' });
  if (mensagens.length) {
    caixa.append(
      criar('p', { textContent: 'Informe no grupo:' }),
      criar('ul', {}, ...mensagens.map((m) => criar('li', { textContent: m }))),
    );
  }
  if (geral) {
    caixa.append(
      criar('p', {
        textContent: mensagens.length
          ? 'Informe também os outros depósitos conferidos.'
          : 'Lembre-se de informar no grupo os depósitos conferidos.',
      }),
    );
  }
  if (depositos.length) caixa.append(linhaDepositos('Depósitos neste envio', depositos));
  for (const f of faltando) {
    caixa.append(linhaDepositos(`Para completar o ${f.nome} neste aparelho, falta`, f.depositos));
  }
  if (recontagens.length) {
    // faltam: produtos da mesma recontagem ainda pendentes; null se a lista não foi carregada
    const completas = recontagens.filter((r) => r.faltam === 0);
    const parciais = recontagens.filter((r) => r.faltam !== 0);
    if (completas.length) {
      caixa.append(
        criar('p', { textContent: mensagens.length ? 'Informe também:' : 'Informe no grupo:' }),
        criar('ul', {}, ...completas.map((r) =>
          criar('li', { textContent: `Recontagem ${r.rodada} do ${nomeDeposito(r.deposito)} concluída e enviada com sucesso` }))),
      );
    }
    for (const r of parciais) {
      caixa.append(
        criar('p', {
          textContent:
            `Recontagem ${r.rodada} do ${nomeDeposito(r.deposito)} enviada.` +
            (r.faltam ? ` Ainda ${r.faltam === 1 ? 'falta 1 produto' : `faltam ${r.faltam} produtos`} para rctg.` : ' Lembre-se de informar no grupo.'),
        }),
      );
    }
  }
  for (const texto of observacoes) caixa.append(criar('p', { className: 'lembrete-depositos', textContent: texto }));
  return caixa;
}

export function mostrarResultado({ total, confirmados, falhas, interrompido }, avisos) {
  const painel = $('painelEnvio');
  painel.hidden = false;
  if (!falhas.length) {
    painel.className = 'painel-envio ok';
    painel.replaceChildren(
      criar('strong', { textContent: avisos.titulo }),
      criar('p', { textContent: `${plural(confirmados, 'item gravado', 'itens gravados')} na planilha` }),
      criarLembrete(avisos),
    );
    return;
  }
  painel.className = 'painel-envio falha';
  painel.replaceChildren(
    criar('strong', { textContent: `Envio incompleto: ${confirmados} de ${plural(total, 'item confirmado', 'itens confirmados')}` }),
    criar(
      'ul',
      {},
      ...falhas.map((f) =>
        criar('li', {
          textContent: `${f.lote ? `Lote ${f.lote}` : 'Item'} (${plural(f.quantidade, 'item', 'itens')}): ${f.mensagem}`,
        }),
      ),
    ),
    criar('p', {
      textContent: `${interrompido ? 'O envio parou aqui. ' : ''}Nada foi apagado: os itens não confirmados continuam neste aparelho.`,
    }),
  );
}
