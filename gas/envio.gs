/**
 * envio.gs — Gravação das contagens e das validades na planilha.
 */

var ABA_CONTAGEM = "Contagem";
var COLUNAS_CONTAGEM = 5; // Data | Hora | Depósito | Código | Contagem
var ESPERA_LOCK_MS = 20000;

// Memória de lotes já gravados: impede linhas duplicadas quando o celular
// reenvia um lote cuja confirmação se perdeu no caminho.
var PREFIXO_LOTE = "lote_";
var MAX_LOTES_GUARDADOS = 1500;

/**
 * Grava um lote de contagens. É tudo ou nada: ou todas as linhas entram, ou nenhuma.
 *
 * @param {string[]} data    Linhas "Data|Hora|Dep|Cod|Contagem".
 * @param {string}   batchId Identificador do lote (opcional).
 * @return {{count: number, duplicado: boolean}}
 */
function saveCount(data, batchId) {
  // Valida antes do lock, para segurar a fila dos outros aparelhos o mínimo possível.
  var linhas = validarLinhasContagem_(data);
  if (batchId && !/^[A-Za-z0-9_-]{8,80}$/.test(batchId)) {
    throw new Error("batchId inválido.");
  }

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ESPERA_LOCK_MS)) {
    var ocupado = new Error("Servidor ocupado. Tente novamente.");
    ocupado.podeRepetir = true;
    throw ocupado;
  }

  try {
    if (batchId) {
      var gravadoAntes = buscarLote_(batchId);
      if (gravadoAntes !== null) {
        console.log("Lote já gravado, ignorando reenvio:", batchId);
        return { count: gravadoAntes, duplicado: true };
      }
    }

    var sheet = obterAbaContagem_();
    var primeiraLinha = sheet.getLastRow() + 1;
    var faltam = (primeiraLinha + linhas.length - 1) - sheet.getMaxRows();
    if (faltam > 0) sheet.insertRowsAfter(sheet.getMaxRows(), faltam);

    sheet.getRange(primeiraLinha, 1, linhas.length, COLUNAS_CONTAGEM).setValues(linhas);
    SpreadsheetApp.flush(); // efetiva a gravação antes de liberar o lock

    if (batchId) registrarLote_(batchId, linhas.length);
    return { count: linhas.length, duplicado: false };

  } finally {
    lock.releaseLock();
  }
}

/** Confere se a aba existe e tem as colunas necessárias. */
function obterAbaContagem_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_CONTAGEM);
  if (!sheet) throw new Error("Aba '" + ABA_CONTAGEM + "' não encontrada na planilha.");
  if (sheet.getMaxColumns() < COLUNAS_CONTAGEM) {
    throw new Error("A aba '" + ABA_CONTAGEM + "' precisa ter pelo menos " + COLUNAS_CONTAGEM + " colunas.");
  }
  return sheet;
}

/** Converte as linhas em colunas; lança erro indicando o item se algo estiver fora do padrão. */
function validarLinhasContagem_(data) {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("Lista vazia ou formato inválido.");
  }
  return data.map(function (item, i) {
    var motivo = "";
    var campos = (typeof item === "string") ? item.split("|") : [];

    if (campos.length !== COLUNAS_CONTAGEM) motivo = "esperado Data|Hora|Dep|Cod|Contagem";
    else if (!/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(campos[0])) motivo = "data inválida";
    else if (!/^\d{1,2}:\d{2}/.test(campos[1])) motivo = "hora inválida";
    else if (!/^[0-9A-Za-z]/.test(campos[2])) motivo = "depósito inválido";
    else if (!/^\d+$/.test(campos[3]) || campos[3] === "0") motivo = "código inválido";
    else if (!contagemValida_(campos[4])) motivo = "formato de contagem inválido";

    if (motivo) throw new Error("Item " + (i + 1) + " (" + String(item) + "): " + motivo + ".");
    return campos;
  });
}

/** Mesma expressão usada no frontend (js/count-engine.js). Não alterar só de um lado. */
function contagemValida_(contagem) {
  return /^(?:[1-9]\d*[pk]?|0\.[1-9]\d*)(?:\+(?:[1-9]\d*[pk]?|0\.[1-9]\d*))*$/.test(contagem);
}

/** Retorna a quantidade gravada no lote, ou null se ele nunca foi gravado. */
function buscarLote_(batchId) {
  var valor = PropertiesService.getScriptProperties().getProperty(PREFIXO_LOTE + batchId);
  return valor === null ? null : Number(valor.split("|")[1]);
}

/** Guarda o lote como gravado. As linhas já estão na planilha: falha aqui não vira erro. */
function registrarLote_(batchId, quantidade) {
  try {
    var props = PropertiesService.getScriptProperties();
    props.setProperty(PREFIXO_LOTE + batchId, Date.now() + "|" + quantidade);
    limparLotesAntigos_(props);
  } catch (erro) {
    console.error("Não foi possível registrar o lote " + batchId + ":", erro);
  }
}

/** Mantém somente os lotes mais recentes, sem tocar em outras propriedades do script. */
function limparLotesAntigos_(props) {
  var todas = props.getProperties();
  var chaves = Object.keys(todas).filter(function (k) { return k.indexOf(PREFIXO_LOTE) === 0; });
  if (chaves.length <= MAX_LOTES_GUARDADOS) return;

  chaves.sort(function (a, b) { return parseInt(todas[a], 10) - parseInt(todas[b], 10); });
  chaves.slice(0, chaves.length - MAX_LOTES_GUARDADOS + 100).forEach(function (k) {
    props.deleteProperty(k);
  });
}

// ---------------------------------------------------------------------------
// VALIDADES — fora do escopo desta rodada. Função mantida sem nenhuma alteração.
// ---------------------------------------------------------------------------

function saveValidades(data) {
  var lock = LockService.getScriptLock();
  
  try {
    lock.waitLock(30000);
    
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName("Validades");
    var rowsToInsert = [];
    
    // Prepara os dados - 5 CAMPOS
    data.forEach(function(item) {
      var splitData = item.split("|");
      if (splitData.length === 7) {
        rowsToInsert.push(splitData);
      }
    });
    
    // Insere todos de uma vez (OTIMIZADO)
    if (rowsToInsert.length > 0) {
      var lastRow = sheet.getLastRow();
      sheet.getRange(lastRow + 1, 1, rowsToInsert.length, 7)
           .setValues(rowsToInsert);
    }
    
    lock.releaseLock();
    // ✅ SEM return - funciona com no-cors
    
  } catch (e) {
    if (lock.hasLock()) {
      lock.releaseLock();
    }
    // ✅ SEM return - funciona com no-cors
  }
}
