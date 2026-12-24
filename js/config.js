// Configuração central. A URL do GAS existe somente aqui.

// Aparece no título, no rodapé e no menu. O index.html repete o valor só para a
// primeira pintura da tela; ao lançar uma versão, atualize os dois.
export const VERSAO = '4.0';

export const URL_GAS =
  'https://script.google.com/macros/s/AKfycbxkSHZrHz4_X7lnn91nVkxc2lXToChUK1gqcXvaW_4wdV8bXWlGhfrZxDaVx83r2HI9/exec';

export const ENVIO = {
  itensPorLote: 50,
  tempoLimiteMs: 60000, // precisa ser maior que a espera do lock no GAS (20 s)
  esperasServidorOcupadoMs: [2000, 5000],
};

export const LEITURA_TEMPO_LIMITE_MS = 45000;

// Ao entrar na Recontagem, a fila é buscada de novo se tiver mais que isto.
export const FILA_VALIDADE_MS = 3 * 60 * 1000;

export const CHAVES = {
  itens: 'appformsapp.itens',
  historico: 'appformsapp.enviados',
  produtos: 'appformsapp.produtos',
  deposito: 'appformsapp.deposito',
  modo: 'appformsapp.modo',
  fila: 'appformsapp.fila',
  itensLegado: 'contagemEstoque', // formato da v3.9: array de textos
};

export const HISTORICO_MAXIMO = 3000;

export const DEPOSITOS = [
  ['1x01', '01-REGULADOR'],
  ['1x02', '01-PICKING'],
  ['1x03', '01-REPACK'],
  ['06', '06-DEVOLUÇÃO'],
  ['08', '08-AG/VAZIO'],
  ['27', '27-SOPIV'],
  ['34', '34-PNC'],
  ['100x01', 'CTG_01 INVENTÁRIO'],
  ['200x01', 'CTG_02 INVENTÁRIO'],
  ['100x03', 'CTG_01_RPK INVENTÁRIO'],
  ['200x03', 'CTG_02_RPK INVENTÁRIO'],
  ['100x08', 'CTG_01_AG/VAZIO INVENTÁRIO'],
  ['200x08', 'CTG_02_AG/VAZIO INVENTÁRIO'],
];

// Lembretes depois do envio confirmado. O grupo só é anunciado quando todos os
// depósitos dele foram enviados; os demais casos recebem a mensagem geral.
export const GRUPOS_AVISO = [
  { nome: 'Central', depositos: ['1x01', '1x02', '1x03'], mensagem: 'Central contado e enviado com sucesso' },
  { nome: 'Devolução', depositos: ['06'], mensagem: 'Devolução (dep. 06) contada e enviada com sucesso' },
  { nome: 'AG', depositos: ['08'], mensagem: 'AG (dep. 08) contado e enviado com sucesso' },
];
