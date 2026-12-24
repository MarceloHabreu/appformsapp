// Cadastro de produtos: busca no GAS, cache local e pesquisa.

import { lerDoGas } from './api.js';
import { lerProdutos, salvarProdutos } from './storage.js';

let produtos = [];
let porCodigo = new Map();
let atualizadoEm = null;

export const semAcento = (texto) =>
  texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Formato único em todo o app: [{ codigo: string, descricao: string }] */
export function normalizarProdutos(dados) {
  if (!Array.isArray(dados)) throw new Error('A lista de produtos veio em um formato inesperado.');
  return dados
    .filter((p) => p && p.codigo !== undefined && p.codigo !== null)
    .map((p) => ({ codigo: String(p.codigo).trim(), descricao: String(p.descricao ?? '').trim() }))
    .filter((p) => p.codigo !== '');
}

function usar(lista, data) {
  produtos = lista.map((p) => ({ ...p, busca: semAcento(`${p.codigo} ${p.descricao}`) }));
  porCodigo = new Map();
  for (const p of produtos) if (!porCodigo.has(p.codigo)) porCodigo.set(p.codigo, p);
  atualizadoEm = data;
}

export function carregarCache() {
  const salvo = lerProdutos();
  try {
    if (salvo) usar(normalizarProdutos(salvo.lista), salvo.atualizadoEm);
  } catch (erro) {
    console.warn('Cache de produtos ignorado:', erro);
  }
}

export const totalProdutos = () => produtos.length;
export const dataAtualizacao = () => atualizadoEm;

/** Aceita zeros à esquerda digitados a mais ("00123" encontra "123"), como na v3.9. */
export function buscarProduto(codigo) {
  return porCodigo.get(codigo) ?? porCodigo.get(codigo.replace(/^0+/, '')) ?? null;
}

/** Todas as palavras precisam aparecer no código ou na descrição, em qualquer ordem. */
export function pesquisarProdutos(termo, limite) {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  const achados = produtos.filter((p) => palavras.every((t) => p.busca.includes(t)));
  return { total: achados.length, lista: achados.slice(0, limite) };
}

export async function atualizarProdutos() {
  const dados = await lerDoGas();
  const lista = normalizarProdutos(dados);
  if (!lista.length) throw new Error('A aba Produtos está vazia. A lista anterior foi mantida.');

  const agora = Date.now();
  usar(lista, agora);
  salvarProdutos({ atualizadoEm: agora, lista });
  return lista.length;
}
