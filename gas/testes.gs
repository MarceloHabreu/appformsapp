/**
 * testes.gs — Execute pelo editor do Apps Script e veja o resultado em "Registro de execução".
 */

/** Não grava nada: confere a leitura da aba Produtos. */
function testarProdutos() {
  var produtos = JSON.parse(doGet({}).getContent());
  if (!Array.isArray(produtos)) throw new Error("doGet não retornou um array: " + JSON.stringify(produtos));
  Logger.log("Produtos: " + produtos.length + " | Primeiro: " + JSON.stringify(produtos[0]));
}

/** Não grava nada: confere a validação da contagem. */
function testarValidacaoContagem() {
  var validos = ["1", "52p", "1k", "52p+1k+3+0.2", "0.5", "10+20"];
  var invalidos = ["", "0", "p", "1.5", "0.05", "52p+", "+3", "3++4", "05", "=1+1", "1p2"];
  validos.forEach(function (c) { if (!contagemValida_(c)) throw new Error("Deveria aceitar: " + c); });
  invalidos.forEach(function (c) { if (contagemValida_(c)) throw new Error("Deveria recusar: " + c); });
  Logger.log("Validação OK");
}

/**
 * ATENÇÃO: GRAVA 2 linhas de teste na aba "Contagem" (apague depois).
 * Envia o mesmo lote duas vezes: a segunda precisa voltar com duplicado = true.
 */
function testarPostContagem() {
  var e = {
    parameter: { tipo: "contagem", batchId: "teste-" + Date.now() },
    postData: {
      type: "text/plain",
      contents: JSON.stringify([
        "01/01/2000|00:00:01|1x01|99999|52p+1k+3+0.2",
        "01/01/2000|00:00:02|06|99999|10"
      ])
    }
  };
  Logger.log("1º envio: " + doPost(e).getContent());
  Logger.log("2º envio: " + doPost(e).getContent());
}

/** Não grava nada: mostra os itens pendentes e as linhas da fila que o app não consegue usar. */
function testarFila() {
  var fila = JSON.parse(doGet({ parameter: { tipo: "recontagem_fila" } }).getContent());
  if (!Array.isArray(fila)) throw new Error(fila.error);
  Logger.log("Pendentes: " + fila.length + " | Primeiro: " + JSON.stringify(fila[0] || null));

  lerFila_().itens.forEach(function (item) {
    var problema = item.problema;
    if (!problema && item.status !== "pendente" && item.status !== "enviado") {
      problema = "status '" + item.status + "' (use pendente ou enviado)";
    }
    if (problema) Logger.log("Linha " + item.linha + " ignorada: " + problema);
  });
}

// --- Testes de validades: mantidos sem alteração (gravam na aba "Validades") ---

function testarSaveValidades() {

  // Simula o QUE o HTML envia para o doPost
  // Cada item -> "Data|Hora|Deposito|Codigo|Qtd|Rua|Validade"
  var listaFake = [
    "23/11/2025|19:50|01|12345|10|45|10/12/2025",
    "23/11/2025|19:51|01|88888|5|32|15/01/2026"
  ];

  // Loga no console
  Logger.log("Enviando listaFake:");
  Logger.log(listaFake);

  // Chama diretamente o saveValidades
  saveValidades(listaFake);

  Logger.log("✔ Teste finalizado! Verifique a aba 'Validades'.");
}

function testDoPostValidades2Corrigido() {
  // Lista de strings (linhas de dados)
  const listaDados = [
    "23/11/2025|21:42:53|001|12345|10|08|2025-06-22",
    "24/11/2025|21:50:53|001|56789|10|08|2025-06-22"
  ];

  // Converte a lista para a string JSON que o 'fetch' envia
  const jsonDeTeste = JSON.stringify(listaDados);

  // Objeto 'e' (evento) recriado
  const e = {
    postData: {
      contents: jsonDeTeste,
      type: "application/json"
    },
    parameter: {
      tipo: "validades"
    }
  };

  // Chama a função principal
  const r = doPost(e);
  
  // Verifica o resultado
  Logger.log("Retorno do doPost: " + r.getContent());
  
  // Recomendado: Você pode verificar diretamente na planilha "Validades"
  // se as linhas "12345" e "56789" foram inseridas após rodar o teste.
}
