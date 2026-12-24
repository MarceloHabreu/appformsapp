// Leitura (GET) do Google Apps Script, com erros em linguagem clara.

import { URL_GAS, LEITURA_TEMPO_LIMITE_MS } from './config.js';

export async function lerDoGas(parametros = {}) {
  if (navigator.onLine === false) throw new Error('Sem internet. Conecte o aparelho e tente de novo.');

  const consulta = new URLSearchParams(parametros).toString();
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), LEITURA_TEMPO_LIMITE_MS);
  let texto;
  try {
    const resposta = await fetch(consulta ? `${URL_GAS}?${consulta}` : URL_GAS, { signal: controle.signal });
    if (!resposta.ok) throw new Error(`O servidor respondeu com erro ${resposta.status}.`);
    texto = await resposta.text();
  } catch (erro) {
    if (erro.name === 'AbortError') throw new Error('O servidor demorou demais para responder. Tente de novo.');
    if (erro instanceof TypeError) {
      throw new Error(
        'Não foi possível acessar o servidor. Confira a internet. Se ela estiver normal, a implantação do Google Apps Script precisa estar aberta para "Qualquer pessoa".',
      );
    }
    throw erro;
  } finally {
    clearTimeout(relogio);
  }

  let dados;
  try {
    dados = JSON.parse(texto);
  } catch {
    throw new Error('O servidor devolveu uma resposta que o app não entende. Confira a implantação do Google Apps Script.');
  }
  if (dados && dados.ok === false) throw new Error(dados.error || 'O servidor recusou o pedido.');
  return dados;
}
