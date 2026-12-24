// Persistência no aparelho (localStorage) e download/leitura de arquivos.
// Toda alteração relê o que está salvo antes de gravar, para não perder itens
// caso o app esteja aberto em mais de uma aba.

import { CHAVES, HISTORICO_MAXIMO } from './config.js';

export class ErroArmazenamento extends Error {}

function ler(chave, padrao) {
  const bruto = localStorage.getItem(chave);
  if (bruto === null) return padrao;
  try {
    return JSON.parse(bruto);
  } catch {
    // Conteúdo ilegível: guarda uma cópia em vez de descartar.
    gravarTexto(`${chave}.corrompido.${Date.now()}`, bruto);
    localStorage.removeItem(chave);
    return padrao;
  }
}

function gravarTexto(chave, texto) {
  try {
    localStorage.setItem(chave, texto);
  } catch {
    throw new ErroArmazenamento(
      'O aparelho não conseguiu salvar (memória do navegador cheia ou bloqueada). Baixe o backup antes de continuar.',
    );
  }
}

const gravar = (chave, valor) => gravarTexto(chave, JSON.stringify(valor));

export function novoId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

// ---------- Itens da contagem ----------
// Item: { id, linha, status, loteId, erro }  |  linha: "Data|Hora|Dep|Cod|Contagem"
// Na recontagem a linha tem um sexto campo, a rodada. É ele que define o destino do item.

export function novoItem(linha) {
  return { id: novoId(), linha, status: 'pendente', loteId: null, erro: '' };
}

export function lerItens() {
  const itens = ler(CHAVES.itens, []);
  return Array.isArray(itens) ? itens : [];
}

/** Aplica `alterar(itens)` sobre o que está salvo e grava o array retornado. */
export function alterarItens(alterar) {
  const itens = alterar(lerItens());
  gravar(CHAVES.itens, itens);
  return itens;
}

/** Traz a contagem da v3.9, se existir neste endereço. Só remove a antiga após salvar a nova. */
export function migrarLegado() {
  const antigos = ler(CHAVES.itensLegado, null);
  if (!Array.isArray(antigos)) return 0;
  const linhas = antigos.filter((l) => typeof l === 'string');
  if (linhas.length) alterarItens((itens) => [...itens, ...linhas.map(novoItem)]);
  localStorage.removeItem(CHAVES.itensLegado);
  return linhas.length;
}

// ---------- Linhas já confirmadas pelo servidor ----------
// Serve para avisar quando alguém restaura um backup que já foi enviado.

export function lerHistorico() {
  const linhas = ler(CHAVES.historico, []);
  return new Set(Array.isArray(linhas) ? linhas : []);
}

export function registrarHistorico(linhas) {
  try {
    const todas = [...lerHistorico(), ...linhas];
    gravar(CHAVES.historico, todas.slice(-HISTORICO_MAXIMO));
  } catch (erro) {
    console.warn('Histórico de envios não foi salvo:', erro); // é só um auxílio, não interrompe o envio
  }
}

// ---------- Produtos e preferências ----------

export const lerProdutos = () => ler(CHAVES.produtos, null);
export const salvarProdutos = (dados) => gravar(CHAVES.produtos, dados);

export const lerFila = () => ler(CHAVES.fila, null);
export const salvarFila = (dados) => gravar(CHAVES.fila, dados);

function salvarPreferencia(chave, valor) {
  try {
    localStorage.setItem(chave, valor);
  } catch {
    // Preferência sem importância para a contagem.
  }
}

export const lerDeposito = () => localStorage.getItem(CHAVES.deposito);
export const salvarDeposito = (valor) => salvarPreferencia(CHAVES.deposito, valor);
export const lerModo = () => (localStorage.getItem(CHAVES.modo) === 'recontagem' ? 'recontagem' : 'contagem');
export const salvarModo = (valor) => salvarPreferencia(CHAVES.modo, valor);

// ---------- Arquivos ----------

export function baixarTexto(nome, conteudo) {
  const url = URL.createObjectURL(new Blob([conteudo], { type: 'text/plain;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.append(link);
  link.click();
  link.remove();
  // Revogar na hora cancela o download em alguns navegadores de celular.
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
