/**
 * main.gs — Entradas HTTP do Web App (doGet / doPost).
 *
 * GET  /exec                              -> [{ codigo, descricao }, ...]
 * POST /exec?tipo=contagem&batchId=<id>   -> { ok, tipo, count, batchId, duplicado }
 * POST /exec?tipo=validades               -> { ok, tipo, count }
 *
 * O corpo do POST continua sendo um array JSON de linhas separadas por "|".
 * Em caso de falha a resposta é sempre { ok: false, error, ... }.
 */

function doGet(e) {
  try {
    return respostaJson_(lerProdutos_());
  } catch (erro) {
    console.error("Erro no doGet:", erro);
    return respostaJson_({ ok: false, tipo: "produtos", error: mensagemErro_(erro) });
  }
}

function doPost(e) {
  var parametros = (e && e.parameter) || {};
  var tipo = parametros.tipo ? String(parametros.tipo) : "contagem";
  var batchId = parametros.batchId ? String(parametros.batchId) : "";

  try {
    var lista = lerListaDoPost_(e);
    console.log("Processando:", tipo, "| Itens:", lista.length, "| Lote:", batchId || "-");

    if (tipo === "contagem") {
      // O lock da contagem é adquirido e liberado dentro de saveCount.
      var resultado = saveCount(lista, batchId);
      var resposta = { ok: true, tipo: tipo, count: resultado.count };
      if (batchId) {
        resposta.batchId = batchId;
        resposta.duplicado = resultado.duplicado;
      }
      return respostaJson_(resposta);
    }

    if (tipo === "validades") {
      // saveValidades controla o próprio lock e não retorna contagem (count = 0),
      // exatamente como antes. Por isso o doPost não abre outro lock aqui.
      var res = saveValidades(lista);
      return respostaJson_({ ok: true, tipo: tipo, count: (typeof res === "number") ? res : 0 });
    }

    throw new Error("Tipo desconhecido: " + tipo);

  } catch (erro) {
    console.error("Erro no doPost:", erro);
    var falha = { ok: false, tipo: tipo, count: 0, error: mensagemErro_(erro) };
    if (batchId) falha.batchId = batchId;
    if (erro && erro.podeRepetir) falha.retry = true; // servidor ocupado: nada foi gravado
    return respostaJson_(falha);
  }
}
