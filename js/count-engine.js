// Regras da contagem, backup e envio em lotes. Não acessa a tela.

import { URL_GAS, ENVIO } from './config.js';
import { lerItens, alterarItens, novoId, registrarHistorico } from './storage.js';

// ---------- Regra da contagem (igual à v3.9; não alterar) ----------

const REGEX_CONTAGEM = /^(?:[1-9]\d*[pk]?|0\.[1-9]\d*)(?:\+(?:[1-9]\d*[pk]?|0\.[1-9]\d*))*$/;

export const contagemValida = (contagem) => REGEX_CONTAGEM.test(contagem);
export const codigoValido = (codigo) => /^\d+$/.test(codigo) && codigo !== '0';

const dois = (n) => String(n).padStart(2, '0');

/** Linha gravada na planilha: "dd/mm/aaaa|hh:mm:ss|deposito|codigo|contagem" */
export function montarLinha(deposito, codigo, contagem, agora = new Date()) {
  // Montada à mão porque alguns celulares devolvem toLocaleTimeString em 12 h.
  const data = `${dois(agora.getDate())}/${dois(agora.getMonth() + 1)}/${agora.getFullYear()}`;
  const hora = `${dois(agora.getHours())}:${dois(agora.getMinutes())}:${dois(agora.getSeconds())}`;
  return [data, hora, deposito, codigo, contagem].join('|');
}

export function separarLinha(linha) {
  const [data, hora, deposito, codigo, contagem] = linha.split('|');
  return { data, hora, deposito, codigo, contagem };
}

/** Retorna o motivo da recusa, ou texto vazio quando a linha está correta. */
export function motivoLinhaInvalida(linha) {
  if (linha.split('|').length !== 5) return 'não tem os 5 campos';
  const { data, hora, deposito, codigo, contagem } = separarLinha(linha);
  if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(data)) return 'data inválida';
  if (!/^\d{1,2}:\d{2}/.test(hora)) return 'hora inválida';
  if (!/^[0-9A-Za-z]/.test(deposito)) return 'depósito inválido';
  if (!codigoValido(codigo)) return 'código inválido';
  if (!contagemValida(contagem)) return 'contagem inválida';
  return '';
}

// ---------- Estados ----------
// pendente -> enviando -> enviado | erro
// "erro" com loteId = sem confirmação: pode ter sido gravado. O reenvio usa o mesmo
// loteId, e o GAS reconhece o lote repetido em vez de gravar as linhas outra vez.

export const naoEnviado = (item) => item.status !== 'enviado';
export const semConfirmacao = (item) => item.status === 'erro' && Boolean(item.loteId);

export function resumir(itens) {
  const r = { total: itens.length, pendente: 0, enviando: 0, enviado: 0, erro: 0 };
  for (const item of itens) r[item.status] += 1;
  r.aEnviar = r.total - r.enviado;
  return r;
}

// Trava compartilhada entre abas: garante um único envio por vez neste aparelho.
// Navegadores sem navigator.locks seguem sem a trava.
const comTravaDeEnvio = (tarefa) =>
  navigator.locks
    ? navigator.locks.request('appformsapp-envio', { ifAvailable: true }, (trava) => tarefa(Boolean(trava)))
    : tarefa(true);

/** App fechado no meio de um envio: esses itens ficam como "sem confirmação". */
export async function recuperarEnvioInterrompido() {
  // Sem a trava, outra aba está enviando agora e os itens dela não estão abandonados.
  return comTravaDeEnvio((livre) => (livre ? marcarInterrompidos() : 0));
}

function marcarInterrompidos() {
  if (!lerItens().some((i) => i.status === 'enviando')) return 0;
  let total = 0;
  alterarItens((itens) =>
    itens.map((i) => {
      if (i.status !== 'enviando') return i;
      total += 1;
      return { ...i, status: 'erro', erro: 'O app foi fechado antes da confirmação.' };
    }),
  );
  return total;
}

// ---------- Backup .txt (mesmo formato da v3.9) ----------

export function gerarBackup(linhas, agora = new Date()) {
  const carimbo =
    `${agora.getFullYear()}-${dois(agora.getMonth() + 1)}-${dois(agora.getDate())}` +
    `_${dois(agora.getHours())}-${dois(agora.getMinutes())}-${dois(agora.getSeconds())}`;
  return {
    nome: `backup_contagem_${carimbo}_${linhas.length}_itens.txt`,
    conteudo:
      `BACKUP_CONTAGEM;${agora.toLocaleString('pt-BR')};TOTAL_ITENS:${linhas.length}\n\n` +
      `Data|Hora|Dep|Cod|Contagem\n${linhas.join('\n')}`,
  };
}

export function lerBackup(texto) {
  const linhas = [];
  const invalidas = [];
  const declarado = texto.match(/TOTAL_ITENS:(\d+)/);

  texto.replace(/^\uFEFF/, '').split(/\r?\n/).forEach((bruta, i) => {
    const linha = bruta.trim();
    if (!linha || linha.startsWith('BACKUP_CONTAGEM') || linha.startsWith('Data|Hora')) return;
    const motivo = motivoLinhaInvalida(linha);
    if (motivo) invalidas.push({ numero: i + 1, motivo });
    else linhas.push(linha);
  });
  return { linhas, invalidas, declarado: declarado ? Number(declarado[1]) : null };
}

// ---------- Envio em lotes ----------

/** Lotes sem confirmação são reenviados com a mesma identificação; o resto é dividido em novos. */
export function planejarLotes(itens, tamanho = ENVIO.itensPorLote) {
  const repetidos = new Map();
  const novos = [];
  for (const item of itens.filter(naoEnviado)) {
    if (item.loteId) {
      if (!repetidos.has(item.loteId)) repetidos.set(item.loteId, []);
      repetidos.get(item.loteId).push(item);
    } else {
      novos.push(item);
    }
  }
  const lotes = [...repetidos].map(([id, doLote]) => ({ id, itens: doLote }));
  for (let i = 0; i < novos.length; i += tamanho) {
    lotes.push({ id: novoId(), itens: novos.slice(i, i + tamanho) });
  }
  return lotes;
}

const esperar = (ms) => new Promise((ok) => setTimeout(ok, ms));

/**
 * Envia um lote e interpreta a resposta real do GAS.
 * situacao: "ok" | "recusado" (nada foi gravado) | "incerto" (pode ter sido gravado)
 */
async function postarLote(lote) {
  const url = `${URL_GAS}?${new URLSearchParams({ tipo: 'contagem', batchId: lote.id })}`;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), ENVIO.tempoLimiteMs);
  let resposta;
  let texto;

  try {
    resposta = await fetch(url, {
      method: 'POST',
      // text/plain evita o preflight (OPTIONS), que o Apps Script não atende.
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(lote.itens.map((i) => i.linha)),
      signal: controle.signal,
    });
    texto = await resposta.text();
  } catch (erro) {
    const mensagem =
      erro.name === 'AbortError'
        ? 'O servidor demorou demais para confirmar.'
        : 'Sem resposta do servidor. Confira a internet e, se estiver normal, a implantação do Google Apps Script.';
    return { situacao: 'incerto', semRede: true, mensagem };
  } finally {
    clearTimeout(relogio);
  }

  if (!resposta.ok) {
    return { situacao: 'incerto', mensagem: `O servidor respondeu com erro ${resposta.status}.` };
  }

  let dados;
  try {
    dados = JSON.parse(texto);
  } catch {
    return { situacao: 'incerto', mensagem: 'O servidor devolveu uma resposta que o app não entende.' };
  }

  if (dados?.ok === true) {
    if (dados.duplicado === true || dados.count === lote.itens.length) return { situacao: 'ok' };
    if (dados.count === 0) {
      return {
        situacao: 'recusado',
        mensagem: 'O servidor respondeu, mas não gravou nenhuma linha. Confira a aba Contagem e a versão do script.',
      };
    }
    return {
      situacao: 'incerto',
      mensagem: `O servidor informou ${dados.count} de ${lote.itens.length} linhas gravadas. Confira a planilha antes de reenviar.`,
    };
  }
  if (dados?.ok === false) {
    return { situacao: 'recusado', repetir: dados.retry === true, mensagem: dados.error || 'O servidor recusou o lote.' };
  }
  return { situacao: 'incerto', mensagem: 'O servidor devolveu uma resposta que o app não entende.' };
}

async function enviarLote(lote) {
  let resultado = await postarLote(lote);
  for (const ms of ENVIO.esperasServidorOcupadoMs) {
    if (!resultado.repetir) break;
    await esperar(ms);
    resultado = await postarLote(lote);
  }
  return resultado;
}

function marcar(ids, mudanca) {
  alterarItens((itens) => itens.map((i) => (ids.has(i.id) ? { ...i, ...mudanca } : i)));
}

/**
 * Envia tudo que ainda não foi confirmado.
 * aoProgredir({ lote, lotes, confirmados, total }) é chamado a cada mudança.
 */
async function executarEnvio(aoProgredir) {
  // Uma linha fora do padrão não pode derrubar o lote inteiro: fica separada com o motivo.
  const aEnviar = [];
  const falhas = [];
  for (const item of lerItens().filter(naoEnviado)) {
    const motivo = motivoLinhaInvalida(item.linha);
    if (motivo) {
      const mensagem = `Item não enviado: ${motivo}. Corrija ou remova.`;
      marcar(new Set([item.id]), { status: 'erro', loteId: null, erro: mensagem });
      falhas.push({ lote: null, quantidade: 1, mensagem });
    } else {
      aEnviar.push(item);
    }
  }

  const lotes = planejarLotes(aEnviar);
  const total = aEnviar.length;
  let confirmados = 0;
  let interrompido = false;

  for (const [indice, lote] of lotes.entries()) {
    const numero = indice + 1;
    if (navigator.onLine === false) {
      falhas.push({ lote: numero, quantidade: total - confirmados, mensagem: 'O aparelho está sem internet.' });
      interrompido = true;
      break;
    }

    const ids = new Set(lote.itens.map((i) => i.id));
    // O loteId é salvo antes do envio: se o app fechar agora, o reenvio não duplica.
    marcar(ids, { status: 'enviando', loteId: lote.id, erro: '' });
    aoProgredir({ lote: numero, lotes: lotes.length, confirmados, total });

    const resultado = await enviarLote(lote);

    if (resultado.situacao === 'ok') {
      marcar(ids, { status: 'enviado', erro: '' });
      registrarHistorico(lote.itens.map((i) => i.linha));
      confirmados += lote.itens.length;
    } else {
      const incerto = resultado.situacao === 'incerto';
      marcar(ids, { status: 'erro', loteId: incerto ? lote.id : null, erro: resultado.mensagem });
      falhas.push({ lote: numero, quantidade: lote.itens.length, mensagem: resultado.mensagem });
    }
    aoProgredir({ lote: numero, lotes: lotes.length, confirmados, total });

    if (resultado.semRede) {
      interrompido = indice < lotes.length - 1;
      break; // sem rede, os próximos lotes continuam pendentes
    }
  }

  return { total, confirmados, lotes: lotes.length, falhas, interrompido };
}

export async function enviarPendentes(aoProgredir) {
  return comTravaDeEnvio((livre) => {
    if (!livre) throw new Error('Já existe um envio em andamento em outra aba.');
    return executarEnvio(aoProgredir);
  });
}
