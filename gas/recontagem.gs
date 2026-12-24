/**
 * recontagem.gs — Fila de itens divergentes e gravação das recontagens.
 *
 * Aba Recontagem_Fila: deposito | codigo | rodada | status
 * Aba Recontagem:      data | hora | deposito | codigo | contagem | rodada
 *
 * A chave de um item da fila é deposito + codigo + rodada.
 */

var ABA_FILA = "Recontagem_Fila";
var CABECALHO_FILA = ["deposito", "codigo", "rodada", "status"];

var ABA_RECONTAGEM = "Recontagem";
var CABECALHO_RECONTAGEM = ["data", "hora", "deposito", "codigo", "contagem", "rodada"];

/**
 * Execute UMA VEZ pelo editor: cria as duas abas com os cabeçalhos certos.
 * Se uma aba já existir, ela não é alterada; só o cabeçalho é conferido.
 */
function prepararAbasRecontagem() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss.getSheetByName(ABA_FILA)) {
    var fila = ss.insertSheet(ABA_FILA);
    fila.getRange(1, 1, 1, CABECALHO_FILA.length).setValues([CABECALHO_FILA]).setFontWeight("bold");
    fila.setFrozenRows(1);
    fila.getRange("A2:A").setNumberFormat("@"); // texto: "06" não vira 6
    fila.getRange("D2:D").setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(["pendente", "enviado"], true).build()
    );
  }
  if (!ss.getSheetByName(ABA_RECONTAGEM)) {
    var respostas = ss.insertSheet(ABA_RECONTAGEM);
    respostas.getRange(1, 1, 1, CABECALHO_RECONTAGEM.length)
      .setValues([CABECALHO_RECONTAGEM]).setFontWeight("bold");
    respostas.setFrozenRows(1);
  }

  lerFila_();
  obterAbaRecontagem_();
  Logger.log("Abas prontas: " + ABA_FILA + " e " + ABA_RECONTAGEM);
}

// ---------- Leitura da fila ----------

/** Itens pendentes: [{ deposito, codigo, rodada, status }]. Repetidos aparecem uma vez só. */
function listarFilaPendente_() {
  var vistos = {};
  return lerFila_().itens
    .filter(function (item) {
      if (item.problema || item.status !== "pendente" || vistos[item.chave]) return false;
      vistos[item.chave] = true;
      return true;
    })
    .map(function (item) {
      return { deposito: item.deposito, codigo: item.codigo, rodada: item.rodada, status: item.status };
    });
}

/** Lê a aba inteira. As colunas são localizadas pelo nome, em qualquer ordem. */
function lerFila_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_FILA);
  if (!sheet) throw new Error("Aba '" + ABA_FILA + "' não encontrada na planilha.");

  var ultimaColuna = sheet.getLastColumn();
  var cabecalho = ultimaColuna
    ? sheet.getRange(1, 1, 1, ultimaColuna).getValues()[0].map(normalizarTexto_)
    : [];
  var coluna = {};
  CABECALHO_FILA.forEach(function (nome) { coluna[nome] = cabecalho.indexOf(nome); });
  var faltando = CABECALHO_FILA.filter(function (nome) { return coluna[nome] === -1; });
  if (faltando.length) {
    throw new Error("Na aba '" + ABA_FILA + "', falta no cabeçalho: " + faltando.join(", ") + ".");
  }

  var ultimaLinha = sheet.getLastRow();
  var valores = ultimaLinha < 2 ? [] : sheet.getRange(2, 1, ultimaLinha - 1, ultimaColuna).getValues();
  var itens = [];

  valores.forEach(function (linha, i) {
    var deposito = depositoPadrao_(linha[coluna.deposito]);
    var codigo = semZerosAEsquerda_(linha[coluna.codigo]);
    if (!deposito && !codigo) return; // linha vazia

    var rodada = Number(linha[coluna.rodada]);
    var problema = "";
    if (!deposito) problema = "sem depósito";
    else if (!/^\d+$/.test(codigo) || codigo === "0") problema = "código inválido";
    else if (linha[coluna.rodada] === "" || !(rodada >= 1) || rodada % 1 !== 0) problema = "rodada inválida";

    itens.push({
      linha: i + 2,
      deposito: deposito,
      codigo: codigo,
      rodada: rodada,
      status: normalizarTexto_(linha[coluna.status]),
      chave: chaveFila_(deposito, codigo, rodada),
      problema: problema
    });
  });

  return { sheet: sheet, colunaStatus: coluna.status + 1, itens: itens };
}

// ---------- Gravação das respostas ----------

/**
 * Grava um lote na aba Recontagem e marca os itens correspondentes da fila como "enviado".
 *
 * @param {string[]} data    Linhas "Data|Hora|Dep|Cod|Contagem|Rodada".
 * @param {string}   batchId Identificador do lote (opcional).
 * @return {{count: number, duplicado: boolean, updatedFila: number, aviso: string}}
 */
function saveRecontagem(data, batchId) {
  var linhas = validarLinhasRecontagem_(data);
  if (batchId && !/^[A-Za-z0-9_-]{8,80}$/.test(batchId)) throw new Error("batchId inválido.");

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(ESPERA_LOCK_MS)) {
    var ocupado = new Error("Servidor ocupado. Tente novamente.");
    ocupado.podeRepetir = true;
    throw ocupado;
  }

  try {
    var sheet = obterAbaRecontagem_();
    lerFila_(); // confere a fila antes de gravar: com erro no cabeçalho, nada é gravado

    var gravadoAntes = batchId ? buscarLote_(batchId) : null;
    if (gravadoAntes === null) {
      var primeira = sheet.getLastRow() + 1;
      var faltam = (primeira + linhas.length - 1) - sheet.getMaxRows();
      if (faltam > 0) sheet.insertRowsAfter(sheet.getMaxRows(), faltam);
      sheet.getRange(primeira, 1, linhas.length, CABECALHO_RECONTAGEM.length).setValues(linhas);
      SpreadsheetApp.flush();
      if (batchId) registrarLote_(batchId, linhas.length);
    }

    // As respostas já estão salvas. Se a fila falhar agora, não é erro do envio (reenviar
    // duplicaria as linhas): o app recebe ok = true com um aviso. Em lote repetido, a
    // marcação roda de novo para completar o que tiver faltado.
    var updatedFila = 0;
    var aviso = "";
    try {
      var marcacao = marcarFilaEnviada_(linhas);
      updatedFila = marcacao.atualizadas;
      // Em lote repetido é normal não haver o que marcar: a primeira tentativa já marcou.
      if (gravadoAntes === null) aviso = textoNaoMarcados_(marcacao.naoMarcados);
    } catch (erro) {
      console.error("Recontagem gravada, mas a fila não foi atualizada:", erro);
      aviso = "As respostas foram gravadas, mas o status da fila não foi atualizado: " + mensagemErro_(erro);
    }

    return {
      count: gravadoAntes === null ? linhas.length : gravadoAntes,
      duplicado: gravadoAntes !== null,
      updatedFila: updatedFila,
      aviso: aviso
    };
  } finally {
    lock.releaseLock();
  }
}

/**
 * Troca "pendente" por "enviado" só nas células de status dos itens recebidos e relê a
 * aba para confirmar. Devolve quantas linhas mudaram e, para cada item que não foi
 * marcado, o motivo.
 */
function marcarFilaEnviada_(linhas) {
  var fila = lerFila_();
  var porChave = {};
  fila.itens.forEach(function (item) {
    if (!item.problema) (porChave[item.chave] = porChave[item.chave] || []).push(item);
  });

  var alvos = {};
  var naoMarcados = [];
  linhas.forEach(function (campos) {
    var deposito = depositoPadrao_(campos[2]);
    var codigo = semZerosAEsquerda_(campos[3]);
    var chave = chaveFila_(deposito, codigo, Number(campos[5]));
    if (alvos[chave]) return;

    var naFila = porChave[chave] || [];
    var pendentes = naFila.filter(function (item) { return item.status === "pendente"; });
    var nome = codigo + " (dep. " + deposito + ", recontagem " + Number(campos[5]) + ")";
    if (pendentes.length) {
      alvos[chave] = { nome: nome, linhas: pendentes.map(function (item) { return item.linha; }) };
    } else {
      naoMarcados.push(nome + (naFila.length ? ": já estava '" + naFila[0].status + "'" : ": não está na fila"));
    }
  });

  var chaves = Object.keys(alvos);
  chaves.forEach(function (chave) {
    alvos[chave].linhas.forEach(function (linha) {
      escreverEnviado_(fila.sheet.getRange(linha, fila.colunaStatus));
    });
  });
  if (!chaves.length) return { atualizadas: 0, naoMarcados: naoMarcados };
  SpreadsheetApp.flush();

  // Confere na própria planilha se a troca aconteceu.
  var statusAgora = {};
  lerFila_().itens.forEach(function (item) { statusAgora[item.linha] = item.status; });
  var atualizadas = 0;
  chaves.forEach(function (chave) {
    alvos[chave].linhas.forEach(function (linha) {
      if (statusAgora[linha] === "enviado") atualizadas++;
      else naoMarcados.push(alvos[chave].nome + ": a linha " + linha + " não aceitou a mudança");
    });
  });
  return { atualizadas: atualizadas, naoMarcados: naoMarcados };
}

/** Escreve "enviado" do jeito que o menu suspenso da célula aceita ("Enviado", "ENVIADO"...). */
function escreverEnviado_(celula) {
  var texto = "enviado";
  var regra = celula.getDataValidation();
  if (regra && regra.getCriteriaType() === SpreadsheetApp.DataValidationCriteria.VALUE_IN_LIST) {
    regra.getCriteriaValues()[0].forEach(function (opcao) {
      if (normalizarTexto_(opcao) === "enviado") texto = opcao;
    });
  }
  celula.setValue(texto);
}

function textoNaoMarcados_(naoMarcados) {
  if (!naoMarcados.length) return "";
  var mostrar = naoMarcados.slice(0, 5).join("; ");
  var resto = naoMarcados.length > 5 ? " e mais " + (naoMarcados.length - 5) : "";
  return "Gravado, mas o status da fila não mudou em: " + mostrar + resto + ".";
}

/**
 * Execute pelo editor se houver itens já respondidos que continuam "pendente".
 * Marca como "enviado" os itens da fila que já têm resposta na aba Recontagem.
 */
function corrigirStatusFila() {
  var sheet = obterAbaRecontagem_();
  var total = sheet.getLastRow() - 1;
  if (total < 1) {
    Logger.log("A aba Recontagem ainda não tem respostas.");
    return;
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(ESPERA_LOCK_MS);
  try {
    var respostas = sheet.getRange(2, 1, total, CABECALHO_RECONTAGEM.length).getValues();
    var antes = {};
    lerFila_().itens.forEach(function (item) { if (item.status === "pendente") antes[item.chave] = true; });
    var pendentes = respostas.filter(function (c) {
      return antes[chaveFila_(depositoPadrao_(c[2]), semZerosAEsquerda_(c[3]), Number(c[5]))];
    });
    var marcacao = marcarFilaEnviada_(pendentes);
    Logger.log("Respostas: " + total + " | Itens corrigidos na fila: " + marcacao.atualizadas);
    marcacao.naoMarcados.forEach(function (texto) { Logger.log("Não mudou: " + texto); });
  } finally {
    lock.releaseLock();
  }
}

function obterAbaRecontagem_() {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(ABA_RECONTAGEM);
  if (!sheet) throw new Error("Aba '" + ABA_RECONTAGEM + "' não encontrada na planilha.");

  var total = CABECALHO_RECONTAGEM.length;
  var esperado = CABECALHO_RECONTAGEM.join(" | ");
  if (sheet.getMaxColumns() < total) {
    throw new Error("A aba '" + ABA_RECONTAGEM + "' precisa das colunas: " + esperado + ".");
  }
  var atual = sheet.getRange(1, 1, 1, total).getValues()[0].map(normalizarTexto_).join(" | ");
  if (atual !== esperado) {
    throw new Error("Na aba '" + ABA_RECONTAGEM + "', a linha 1 precisa ser: " + esperado + ".");
  }
  return sheet;
}

/** As 5 primeiras colunas seguem exatamente a regra da contagem; a 6ª é a rodada. */
function validarLinhasRecontagem_(data) {
  if (!Array.isArray(data) || data.length === 0) throw new Error("Lista vazia ou formato inválido.");

  return data.map(function (item, i) {
    var campos = (typeof item === "string") ? item.split("|") : [];
    var rodada = campos[5];
    if (campos.length !== CABECALHO_RECONTAGEM.length || !/^[1-9]\d{0,2}$/.test(rodada)) {
      throw new Error("Item " + (i + 1) + " (" + String(item) + "): esperado Data|Hora|Dep|Cod|Contagem|Rodada.");
    }
    try {
      validarLinhasContagem_([campos.slice(0, COLUNAS_CONTAGEM).join("|")]);
    } catch (erro) {
      throw new Error(mensagemErro_(erro).replace("Item 1 ", "Item " + (i + 1) + " "));
    }
    return campos;
  });
}

// ---------- Comparação de valores ----------
// A planilha pode guardar "06" como o número 6 e "982" como texto ou número.
// Estas funções deixam os dois lados iguais antes de comparar.

function normalizarTexto_(valor) {
  return String(valor).normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}

function semZerosAEsquerda_(valor) {
  return String(valor).trim().replace(/^0+(?=\d)/, "");
}

/** 6, "6" e "06" -> "06"; "1x01" continua "1x01". */
function depositoPadrao_(valor) {
  var texto = String(valor).trim().toLowerCase();
  if (!/^\d+$/.test(texto)) return texto;
  var numero = semZerosAEsquerda_(texto);
  return numero.length < 2 ? "0" + numero : numero;
}

function chaveFila_(deposito, codigo, rodada) {
  return deposito + "|" + codigo + "|" + rodada;
}
