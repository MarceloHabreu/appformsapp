/**
 * utils.gs — Funções de apoio.
 */

var ABA_PRODUTOS = "Produtos";

/** Lê a aba Produtos (A = código, B = descrição) e ignora linhas sem código. */
function lerProdutos_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_PRODUTOS);
  if (!sheet) throw new Error("Aba '" + ABA_PRODUTOS + "' não encontrada na planilha.");

  var ultimaLinha = sheet.getLastRow();
  if (ultimaLinha < 2) return [];

  return sheet.getRange(2, 1, ultimaLinha - 1, 2).getValues()
    .map(function (linha) {
      return { codigo: String(linha[0]).trim(), descricao: String(linha[1]).trim() };
    })
    .filter(function (produto) { return produto.codigo !== ""; });
}

/** Lê o corpo do POST e garante que seja um array com itens. */
function lerListaDoPost_(e) {
  if (!e || !e.postData || !e.postData.contents) throw new Error("Requisição sem conteúdo.");

  var lista;
  try {
    lista = JSON.parse(e.postData.contents);
  } catch (erro) {
    throw new Error("JSON inválido no corpo da requisição.");
  }
  if (!Array.isArray(lista) || lista.length === 0) {
    throw new Error("Lista vazia ou formato inválido.");
  }
  return lista;
}

function respostaJson_(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto))
    .setMimeType(ContentService.MimeType.JSON);
}

function mensagemErro_(erro) {
  return (erro && erro.message) ? erro.message : String(erro);
}

/**
 * Legado: devolve os produtos como mapa { codigo: descricao }.
 * O Web App não usa esta função; mantida para não quebrar chamadas externas.
 */
function getProductData() {
  var mapa = {};
  lerProdutos_().forEach(function (produto) { mapa[produto.codigo] = produto.descricao; });
  return respostaJson_(mapa);
}
