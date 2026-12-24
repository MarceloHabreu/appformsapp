// Fila de recontagem: busca na aba Recontagem_Fila, cache local e consultas.
// Um item da fila é identificado por depósito + código + rodada.

import { lerDoGas } from './api.js';
import { lerFila, salvarFila } from './storage.js';

let itens = []; // { deposito, codigo, rodada, enviado }
let atualizadaEm = null;

const semZeros = (texto) => texto.replace(/^0+(?=\d)/, '');

/** 6 e "06" são o mesmo depósito: a planilha pode perder o zero. */
function depositoPadrao(valor) {
  const texto = String(valor).trim().toLowerCase();
  return /^\d+$/.test(texto) ? semZeros(texto).padStart(2, '0') : texto;
}

export const chaveFila = (deposito, codigo, rodada) =>
  `${depositoPadrao(deposito)}|${semZeros(String(codigo).trim())}|${Number(rodada)}`;

const chaveDe = (item) => chaveFila(item.deposito, item.codigo, item.rodada);

export function carregarFila() {
  const salva = lerFila();
  itens = Array.isArray(salva?.itens) ? salva.itens : [];
  atualizadaEm = salva?.atualizadaEm ?? null;
}

const salvar = () => salvarFila({ atualizadaEm, itens });

export const dataFila = () => atualizadaEm;
export const totalFila = () => itens.length;

export async function sincronizarFila() {
  const dados = await lerDoGas({ tipo: 'recontagem_fila' });
  // O script antigo ignora o parâmetro e devolve a lista de produtos.
  if (!Array.isArray(dados) || dados.some((d) => d?.deposito === undefined || d?.rodada === undefined)) {
    throw new Error('O Google Apps Script publicado ainda não tem a recontagem. Publique a nova versão.');
  }
  const porChave = new Map();
  for (const d of dados) {
    const item = {
      deposito: depositoPadrao(d.deposito),
      codigo: semZeros(String(d.codigo).trim()),
      rodada: Number(d.rodada),
      enviado: false,
    };
    porChave.set(chaveDe(item), item);
  }
  itens = [...porChave.values()];
  atualizadaEm = Date.now();
  salvar();
}

/** Itens do depósito na ordem da planilha, cada um com a chave. */
export const filaDoDeposito = (deposito) =>
  itens.filter((i) => i.deposito === depositoPadrao(deposito)).map((i) => ({ ...i, chave: chaveDe(i) }));

export const rodadasDoDeposito = (deposito) =>
  [...new Set(filaDoDeposito(deposito).map((i) => i.rodada))].sort((a, b) => a - b);

/** A menor rodada com item por fazer; sem pendência, a mais recente que a fila conhece. */
export function rodadaSugerida(deposito, contadas) {
  const doDeposito = filaDoDeposito(deposito);
  const abertas = doDeposito.filter((i) => !i.enviado && !contadas.has(i.chave)).map((i) => i.rodada);
  if (abertas.length) return Math.min(...abertas);
  return Math.max(1, ...(doDeposito.length ? doDeposito : itens).map((i) => i.rodada));
}

/** Em que rodada o código está na fila deste depósito, ou null se estiver fora dela. */
export function rodadaDoCodigo(deposito, codigo, rodadaAtual, contadas) {
  const alvo = semZeros(String(codigo).trim());
  const achados = filaDoDeposito(deposito).filter((i) => i.codigo === alvo);
  const abertos = achados.filter((i) => !i.enviado && !contadas.has(i.chave));
  const lista = abertos.length ? abertos : achados;
  const escolhido = lista.find((i) => i.rodada === rodadaAtual) ?? lista[0];
  return escolhido ? escolhido.rodada : null;
}

/** Quantos itens faltam por depósito, sem os já recontados neste aparelho. */
export function faltamPorDeposito(contadas) {
  const total = new Map();
  for (const i of itens) {
    if (!i.enviado && !contadas.has(chaveDe(i))) total.set(i.deposito, (total.get(i.deposito) ?? 0) + 1);
  }
  return total;
}

/** Itens daquela rodada que ainda não foram enviados; null se a fila nunca foi carregada. */
export function faltamEnviar(deposito, rodada) {
  if (!atualizadaEm) return null;
  return filaDoDeposito(deposito).filter((i) => i.rodada === Number(rodada) && !i.enviado).length;
}

export function contarPendentes(chaves) {
  const procuradas = new Set(chaves);
  return itens.filter((i) => !i.enviado && procuradas.has(chaveDe(i))).length;
}

/** Depois da confirmação do servidor, que marcou estes itens como "enviado" na planilha. */
export function marcarEnviadosNaFila(chaves) {
  const enviadas = new Set(chaves);
  itens = itens.map((i) => (enviadas.has(chaveDe(i)) ? { ...i, enviado: true } : i));
  try {
    salvar();
  } catch (erro) {
    console.warn('Fila local não foi salva:', erro); // a próxima atualização corrige
  }
}
