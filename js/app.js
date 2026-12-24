// Ponto de entrada: liga a tela às regras, ao armazenamento e ao envio.

import * as dados from './storage.js';
import * as motor from './count-engine.js';
import * as produtos from './products.js';
import * as ui from './ui.js';

const { el } = ui;
let editandoId = null;
let enviando = false;

/** Executa uma ação e mostra qualquer erro ao operador em vez de falhar em silêncio. */
const seguro = (acao) => async (...args) => {
  try {
    return await acao(...args);
  } catch (erro) {
    console.error(erro);
    ui.avisar(erro.message || 'Algo deu errado. Tente de novo.', { erro: true, ms: 7000 });
    return undefined;
  }
};

function redesenhar() {
  const itens = dados.lerItens();
  ui.desenharLista(itens, enviando);
  ui.mostrarUltimo(editandoId ? null : itens.filter((i) => i.status === 'pendente').at(-1), editar);
}

// ---------- Contagem ----------

function atualizarDescricao() {
  const codigo = el.codigo.value.trim();
  ui.marcarInvalido(el.codigo, false);
  if (!codigo) return ui.mostrarDescricao();

  const produto = produtos.buscarProduto(codigo);
  if (!produto) {
    return ui.mostrarDescricao(
      produtos.totalProdutos() ? 'Nenhum produto com este código' : 'Lista de produtos vazia. Atualize no menu.',
    );
  }
  ui.mostrarDescricao(produto.descricao || 'Produto sem descrição', 'ok');
  return undefined;
}

/** Informa (sem impedir) quando o produto já foi contado neste depósito. */
function mostrarJaContado() {
  const codigo = el.codigo.value.trim();
  const anteriores = dados
    .lerItens()
    .filter((i) => i.id !== editandoId && motor.naoEnviado(i))
    .map((i) => motor.separarLinha(i.linha))
    .filter((c) => c.codigo === codigo && c.deposito === el.deposito.value);
  if (!codigo || !anteriores.length) return ui.mostrarDica();
  return ui.mostrarDica(`Já contado neste depósito: ${anteriores.map((c) => c.contagem).join(' e ')}`);
}

function motivoCodigoRecusado(codigo) {
  if (!motor.codigoValido(codigo)) return 'O código deve ser um número inteiro diferente de zero.';
  if (!produtos.totalProdutos()) return 'A lista de produtos está vazia. Atualize no menu.';
  if (!produtos.buscarProduto(codigo)) return 'Produto não encontrado.';
  return '';
}

const textoExpressaoInvalida = (motivo) => `Expressão inválida: ${motivo}${motivo.endsWith('.') ? '' : '.'}`;

function recusar(campo, mensagem) {
  ui.marcarInvalido(campo, true);
  if (campo === el.codigo) ui.mostrarDescricao(mensagem, 'erro');
  else ui.mostrarDica(mensagem, 'erro');
  ui.vibrar(60);
  ui.focar(campo);
}

function confirmarCampo() {
  const codigo = el.codigo.value.trim();
  const motivo = motivoCodigoRecusado(codigo);
  if (motivo) return recusar(el.codigo, motivo);

  if (ui.campoEmUso() === el.codigo) {
    mostrarJaContado();
    ui.focar(el.contagem);
    el.contagem.select();
    return undefined;
  }

  const contagem = ui.lerContagem();
  const erro = motor.motivoContagemInvalida(contagem);
  if (erro) return recusar(el.contagem, contagem ? textoExpressaoInvalida(erro) : 'Digite a contagem.');
  return salvarItem(motor.montarLinha(el.deposito.value, codigo, contagem));
}

function salvarItem(linha) {
  const { codigo, contagem } = motor.separarLinha(linha);
  if (editandoId) {
    const id = editandoId;
    dados.alterarItens((itens) => {
      const atual = itens.find((i) => i.id === id);
      if (!atual || atual.status === 'enviado' || atual.status === 'enviando') {
        throw new Error('Este item já foi enviado ou removido e não pode mais ser alterado.');
      }
      // Volta a ser pendente e sai do lote antigo, porque o conteúdo mudou.
      return itens.map((i) => (i.id === id ? { ...i, linha, status: 'pendente', loteId: null, erro: '' } : i));
    });
    encerrarEdicao();
    ui.avisar(`Alterado: ${codigo} = ${contagem}`);
  } else {
    dados.alterarItens((itens) => [...itens, dados.novoItem(linha)]);
    ui.limparFormulario();
    ui.vibrar(20);
  }
  if (!enviando) ui.esconderPainel();
  redesenhar();
  ui.focar(el.codigo);
}

// ---------- Alterar e remover ----------

const AVISO_SEM_CONFIRMACAO =
  'O envio deste item ficou sem confirmação, então ele pode já estar na planilha. O mais seguro é reenviar antes: o servidor reconhece o lote e não duplica.';

const editar = seguro(async (id) => {
  const item = dados.lerItens().find((i) => i.id === id);
  if (!item || item.status === 'enviado' || item.status === 'enviando') return;
  if (motor.semConfirmacao(item)) {
    const ok = await ui.confirmar({
      titulo: 'Alterar mesmo assim?',
      linhas: [AVISO_SEM_CONFIRMACAO, 'Se alterar agora, confira a planilha depois do envio.'],
      sim: 'Alterar',
      perigo: true,
    });
    if (!ok) return;
  }
  const { deposito, codigo, contagem } = motor.separarLinha(item.linha);
  editandoId = id;
  el.deposito.value = deposito;
  el.codigo.value = codigo;
  ui.definirContagem(contagem);
  atualizarDescricao();
  mostrarJaContado();
  ui.marcarInvalido(el.contagem, false);
  ui.mostrarEdicao(true);
  ui.ajustarTeclado(true);
  ui.mostrarUltimo(null);
  ui.irPara('contar');
  ui.focar(el.contagem);
});

function encerrarEdicao() {
  editandoId = null;
  el.deposito.value = dados.lerDeposito() ?? el.deposito.value;
  ui.mostrarEdicao(false);
  ui.ajustarTeclado(false);
  ui.limparFormulario();
}

const remover = seguro(async (id) => {
  const itens = dados.lerItens();
  const posicao = itens.findIndex((i) => i.id === id);
  const item = itens[posicao];
  if (!item || item.status === 'enviado' || item.status === 'enviando') return;
  if (motor.semConfirmacao(item)) {
    const ok = await ui.confirmar({
      titulo: 'Remover mesmo assim?',
      linhas: [AVISO_SEM_CONFIRMACAO],
      sim: 'Remover',
      perigo: true,
    });
    if (!ok) return;
  }
  dados.alterarItens((atuais) => atuais.filter((i) => i.id !== id));
  if (editandoId === id) encerrarEdicao();
  redesenhar();

  const { codigo, contagem } = motor.separarLinha(item.linha);
  ui.avisar(`Removido: ${codigo} = ${contagem}`, {
    acao: 'Desfazer',
    ms: 6000,
    aoAcionar: seguro(() => {
      dados.alterarItens((atuais) => [...atuais.slice(0, posicao), item, ...atuais.slice(posicao)]);
      redesenhar();
    }),
  });
});

// ---------- Backup ----------

function baixarBackup(itens) {
  const { nome, conteudo } = motor.gerarBackup(itens.map((i) => i.linha));
  dados.baixarTexto(nome, conteudo);
}

const backupManual = seguro(() => {
  const itens = dados.lerItens().filter(motor.naoEnviado);
  if (!itens.length) return ui.avisar('Não há itens pendentes para salvar.');
  baixarBackup(itens);
  return ui.avisar(`Backup gerado com ${ui.plural(itens.length, 'item', 'itens')}.`);
});

const restaurar = seguro(async (arquivo) => {
  if (enviando) throw new Error('Espere o envio terminar para restaurar um backup.');
  const { linhas, invalidas, declarado } = motor.lerBackup(await arquivo.text());
  if (!linhas.length) throw new Error('Este arquivo não tem itens de contagem que possam ser restaurados.');

  // Compara por quantidade, porque duas linhas idênticas podem ser legítimas.
  const naLista = new Map();
  for (const { linha } of dados.lerItens()) naLista.set(linha, (naLista.get(linha) ?? 0) + 1);
  const historico = dados.lerHistorico();
  const novas = [];
  const jaEnviadas = [];
  let repetidas = 0;
  for (const linha of linhas) {
    const quantidade = naLista.get(linha) ?? 0;
    if (quantidade > 0) {
      naLista.set(linha, quantidade - 1);
      repetidas += 1;
    } else if (historico.has(linha)) jaEnviadas.push(linha);
    else novas.push(linha);
  }

  if (!novas.length && !jaEnviadas.length) {
    ui.avisar('Todos os itens deste backup já estão na lista.');
    return;
  }

  const detalhes = [];
  if (repetidas) detalhes.push(ui.plural(repetidas, 'item já está na lista e não será repetido', 'itens já estão na lista e não serão repetidos'));
  if (jaEnviadas.length) detalhes.push(`${ui.plural(jaEnviadas.length, 'item já foi enviado', 'itens já foram enviados')} por este aparelho`);
  for (const i of invalidas.slice(0, 5)) detalhes.push(`Linha ${i.numero} ignorada: ${i.motivo}`);
  if (invalidas.length > 5) detalhes.push(`Mais ${invalidas.length - 5} linhas ignoradas`);
  if (declarado !== null && declarado !== linhas.length + invalidas.length) {
    detalhes.push(`O arquivo informa ${declarado} itens, mas contém ${linhas.length + invalidas.length}`);
  }

  const resposta = await ui.confirmar({
    titulo: novas.length
      ? `Restaurar ${ui.plural(novas.length, 'item', 'itens')}?`
      : 'Este backup já foi enviado',
    linhas: [
      novas.length
        ? 'O que for restaurado entra na lista como pendente. Se este backup já foi enviado por outro aparelho, enviar de novo duplica as linhas na planilha.'
        : 'Enviar de novo duplica as linhas na planilha.',
    ],
    detalhes,
    opcao: jaEnviadas.length ? 'Incluir também os que já foram enviados' : '',
    sim: 'Restaurar',
  });
  if (!resposta) return;

  const incluir = resposta.marcado ? linhas.filter((l) => novas.includes(l) || jaEnviadas.includes(l)) : novas;
  if (!incluir.length) {
    ui.avisar('Nenhum item foi restaurado.');
    return;
  }
  dados.alterarItens((itens) => [...itens, ...incluir.map(dados.novoItem)]);
  redesenhar();
  ui.irPara('itens');
  ui.avisar(`${ui.plural(incluir.length, 'item restaurado', 'itens restaurados')}.`);
});

// ---------- Envio ----------

const impedirSaida = (e) => { e.preventDefault(); e.returnValue = ''; };

const enviar = seguro(async () => {
  if (enviando) return;
  const itens = dados.lerItens().filter(motor.naoEnviado);
  if (!itens.length) return;

  const ok = await ui.confirmar({
    titulo: `Enviar ${ui.plural(itens.length, 'item', 'itens')} para a planilha?`,
    linhas: ['Um backup .txt é salvo neste aparelho antes do envio.'],
    sim: 'Enviar',
  });
  if (!ok || enviando) return;

  if (editandoId) encerrarEdicao();
  try {
    baixarBackup(itens);
  } catch (erro) {
    console.error(erro);
    const seguir = await ui.confirmar({
      titulo: 'O backup não foi gerado',
      linhas: ['O navegador bloqueou o arquivo. Os itens continuam salvos no app. Enviar sem o backup?'],
      sim: 'Enviar sem backup',
      perigo: true,
    });
    if (!seguir) return;
  }

  enviando = true;
  window.addEventListener('beforeunload', impedirSaida);
  redesenhar();
  let resultado;
  try {
    resultado = await motor.enviarPendentes((progresso) => {
      ui.mostrarProgresso(progresso);
      redesenhar();
    });
  } catch (erro) {
    ui.esconderPainel();
    throw erro;
  } finally {
    enviando = false;
    window.removeEventListener('beforeunload', impedirSaida);
    await motor.recuperarEnvioInterrompido();
    redesenhar();
  }

  // O lembrete do grupo só existe quando todos os lotes foram confirmados.
  const avisos = resultado.falhas.length ? null : motor.montarAvisos(dados.lerItens());
  ui.mostrarResultado(resultado, avisos);
  if (resultado.falhas.length) {
    ui.irPara('itens');
    ui.vibrar(200);
    return;
  }
  motor.marcarAvisados();
  const limpar = await ui.confirmar({
    titulo: 'Contagem enviada com sucesso!',
    destaque: ui.criarLembrete(avisos),
    linhas: [
      `${ui.plural(resultado.confirmados, 'item gravado', 'itens gravados')} na planilha. Limpar os itens enviados e começar uma nova contagem?`,
    ],
    sim: 'Limpar enviados',
    nao: 'Manter na lista',
  });
  if (limpar) removerEnviados();
});

function removerEnviados() {
  dados.alterarItens((itens) => itens.filter(motor.naoEnviado));
  ui.esconderPainel();
  redesenhar();
  ui.irPara('contar');
  ui.focar(el.codigo);
}

const limparEnviados = seguro(async () => {
  const { enviado } = motor.resumir(dados.lerItens());
  const ok = await ui.confirmar({
    titulo: `Limpar ${ui.plural(enviado, 'item enviado', 'itens enviados')}?`,
    linhas: ['Eles já estão confirmados na planilha. Itens pendentes ou com erro continuam na lista.'],
    sim: 'Limpar enviados',
  });
  if (ok) removerEnviados();
});

const apagarTudo = seguro(async () => {
  if (enviando) throw new Error('Espere o envio terminar para apagar os itens.');
  const { total, aEnviar } = motor.resumir(dados.lerItens());
  if (!total) return ui.avisar('A lista já está vazia.');
  const ok = await ui.confirmar({
    titulo: `Apagar ${ui.plural(total, 'item', 'itens')}?`,
    linhas: [
      aEnviar
        ? `${ui.plural(aEnviar, 'item ainda não foi enviado e vai', 'itens ainda não foram enviados e vão')} se perder. Isso não pode ser desfeito.`
        : 'Todos já foram enviados para a planilha.',
    ],
    opcao: aEnviar ? 'Salvar um backup antes de apagar' : '',
    sim: 'Apagar tudo',
    perigo: true,
  });
  if (!ok) return undefined;
  if (ok.marcado) baixarBackup(dados.lerItens().filter(motor.naoEnviado));
  dados.alterarItens(() => []);
  encerrarEdicao();
  ui.esconderPainel();
  redesenhar();
  return ui.avisar('Lista apagada.');
});

// ---------- Produtos ----------

const atualizarProdutos = seguro(async () => {
  ui.ocuparAtualizacao(true);
  try {
    const total = await produtos.atualizarProdutos();
    ui.avisar(`${ui.plural(total, 'produto atualizado', 'produtos atualizados')}.`);
    atualizarDescricao();
    redesenhar();
  } finally {
    ui.ocuparAtualizacao(false);
  }
});

// ---------- Início ----------

function ligarFormulario() {
  el.form.addEventListener('submit', (e) => { e.preventDefault(); seguro(confirmarCampo)(); });
  ui.ligarTeclado(seguro(confirmarCampo));

  el.codigo.addEventListener('input', () => { atualizarDescricao(); ui.mostrarDica(); });
  el.codigo.addEventListener('focus', () => el.codigo.select());
  el.contagem.addEventListener('input', () => {
    ui.formatarContagem();
    // Enquanto digita, só acusa o que já não tem como ficar correto ("5p+" ainda pode).
    const motivo = motor.motivoContagemInvalida(ui.lerContagem(), { digitando: true });
    ui.marcarInvalido(el.contagem, Boolean(motivo));
    if (motivo) ui.mostrarDica(textoExpressaoInvalida(motivo), 'erro');
    else mostrarJaContado();
  });
  el.deposito.addEventListener('change', () => {
    if (!editandoId) dados.salvarDeposito(el.deposito.value);
    mostrarJaContado();
    ui.focar(ui.campoEmUso());
  });
  document.getElementById('btnCancelarEdicao').addEventListener('click', () => {
    encerrarEdicao();
    redesenhar();
    ui.focar(el.codigo);
  });
}

const iniciar = seguro(async () => {
  ui.mostrarVersao();
  ui.montarDepositos(dados.lerDeposito());
  ligarFormulario();
  ui.ligarPesquisa((codigo) => {
    el.codigo.value = codigo;
    atualizarDescricao();
    mostrarJaContado();
    ui.focar(el.contagem);
    el.contagem.select();
  });
  ui.ligarMenu({ atualizar: atualizarProdutos, backup: backupManual, restaurar, apagarTudo });
  ui.ligarLista({ editar, remover, enviar, limparEnviados });
  for (const aba of document.querySelectorAll('.aba')) {
    aba.addEventListener('click', () => {
      ui.irPara(aba.dataset.ir);
      if (aba.dataset.ir === 'contar') ui.focar(ui.campoEmUso());
    });
  }
  // Outra aba do app alterou a lista
  window.addEventListener('storage', () => { if (!enviando) redesenhar(); });

  produtos.carregarCache();
  redesenhar();
  ui.focar(el.codigo);

  const migrados = dados.migrarLegado();
  const interrompidos = await motor.recuperarEnvioInterrompido();
  redesenhar();
  if (interrompidos) {
    ui.avisar(`${ui.plural(interrompidos, 'item ficou', 'itens ficaram')} sem confirmação no último envio. Reenvie pela tela Itens.`, { erro: true, ms: 7000 });
  } else if (migrados) {
    ui.avisar(`${ui.plural(migrados, 'item recuperado', 'itens recuperados')} da versão anterior.`);
  }
  navigator.storage?.persist?.(); // pede ao navegador para não descartar os dados

  if (!produtos.totalProdutos()) await atualizarProdutos();
});

iniciar();
