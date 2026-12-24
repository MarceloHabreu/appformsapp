# AppFormSAPP

Contagem de estoque pelo celular (FormsApp - Contagem), com envio para uma planilha Google.
Site estático, sem etapa de build: HTML, CSS e módulos JavaScript puros.

```text
index.html            tela
netlify.toml          publicação e cabeçalhos HTTP
css/styles.css        visual
js/config.js          URL do GAS, depósitos, tamanho do lote
js/storage.js         dados salvos no aparelho e arquivos
js/api.js             leitura do Google Apps Script
js/products.js        cadastro e pesquisa de produtos
js/recount.js         fila de recontagem
js/count-engine.js    regra da contagem, backup e envio em lotes
js/ui.js              tela, teclado e janelas
js/app.js             liga tudo
gas/*.gs              código do Google Apps Script (não é servido pelo site)
```

## 1. Publicar o Google Apps Script (faça antes do site)

1. Na planilha: **Extensões > Apps Script**.
2. Substitua o conteúdo dos arquivos `main`, `envio`, `utils`, `recontagem` e `testes` pelos de `gas/`. Salve.
3. Na primeira vez, execute `prepararAbasRecontagem`: cria as abas `Recontagem_Fila` e `Recontagem` se não existirem.
   Execute `testarProdutos`, `testarValidacaoContagem` e `testarFila` (não gravam nada). Autorize se for pedido.
   `testarPostContagem` grava 2 linhas de teste na aba Contagem; apague depois.
4. **Implantar > Gerenciar implantações**, escolha a implantação da URL oficial e clique no **lápis**.
   - Versão: **Nova versão**
   - Executar como: **Eu**
   - Quem pode acessar: **Qualquer pessoa** (não "Qualquer pessoa com uma Conta do Google")
5. Clique em **Implantar**. Editar a implantação existente mantém a mesma URL; "Nova implantação" cria outra.
6. Abra a URL `/exec` em uma janela anônima. Deve aparecer `[{"codigo":"...","descricao":"..."}, ...]`.
   Se aparecer a tela de login do Google, volte ao passo 4: o app não funciona assim.
   Se os códigos vierem sem aspas (`"codigo":982`), a implantação ainda usa o script antigo: publique uma **Nova versão**.

## 2. Publicar o site

Na Netlify, importe este repositório. Não há comando de build; o `netlify.toml` já define a pasta publicada.
Cada `git push` na branch `main` publica de novo.

## Rodar no computador

```bash
python3 -m http.server 8080
```

Abra `http://localhost:8080`. Abrir o `index.html` direto do disco não funciona, por causa dos módulos JS.

## Comunicação com o GAS

| Pedido | Resposta |
| --- | --- |
| `GET /exec` | `[{ codigo, descricao }]` |
| `GET /exec?tipo=recontagem_fila` | `[{ deposito, codigo, rodada, status }]`, só os pendentes |
| `POST /exec?tipo=recontagem&batchId=...` com um array de linhas | `{ ok, tipo, count, updatedFila, batchId, duplicado }` |
| `POST /exec?tipo=contagem&batchId=...` com um array de linhas | `{ ok, tipo, count, batchId, duplicado }` |
| Qualquer falha | `{ ok: false, tipo, error }` (`retry: true` se o servidor estava ocupado) |

Cada linha tem o formato `Data|Hora|Dep|Cod|Contagem`; na recontagem, termina em `|Rodada`. Um lote é gravado inteiro ou não é gravado.
Quando a confirmação se perde, o app reenvia com o mesmo `batchId` e o GAS não duplica as linhas.

## Recontagem

| Aba | Cabeçalho (linha 1) |
| --- | --- |
| `Recontagem_Fila` | `deposito`, `codigo`, `rodada`, `status` |
| `Recontagem` | `data`, `hora`, `deposito`, `codigo`, `contagem`, `rodada` |

Inclua os itens divergentes em `Recontagem_Fila` com status `pendente`. Quando a resposta chega, ela é gravada em
`Recontagem` e as linhas com o mesmo depósito, código e rodada passam para `enviado`. No app, a coluna `rodada`
aparece como "Recontagem 1", "Recontagem 2" etc. Só produtos da fila podem ser recontados; os demais vão pelo modo Contagem.

O script relê a fila depois de marcar e avisa no app se algum status não mudou. Se houver itens já respondidos que
continuam `pendente`, execute `corrigirStatusFila` pelo editor do Apps Script.

A regra da contagem está em `js/count-engine.js` e em `gas/envio.gs`. Se mudar, mude nos dois.
