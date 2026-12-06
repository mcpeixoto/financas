"use strict";

function vistaMovimentos(dados) {
  const raiz = h("div");
  raiz.append(h("h1", { text: "Movimentos" }));
  raiz.append(filtrosMovimentos(dados));
  const lista = h("div", { id: "lista-mov" });
  lista.append(tabelaMovimentos(dados));
  raiz.append(lista);
  return raiz;
}

function filtrosMovimentos(dados) {
  const linha = h("div", { class: "filtros" });
  const pesquisa = h("input", {
    id: "pesquisa",
    type: "search",
    value: movEstado.texto,
    placeholder: "Pesquisar",
    oninput: (evento) => {
      movEstado.texto = evento.target.value;
      movEstado.limite = PASSO_MOVIMENTOS;
      clearTimeout(timerPesquisa);
      timerPesquisa = setTimeout(atualizarTabelaMovimentos, 180);
    },
  });
  linha.append(h("label", { class: "campo", text: "Pesquisa" }, pesquisa));
  linha.append(h("label", { class: "campo", text: "Fonte" }, selecionar(
    movEstado.fonte,
    [["", "Contas bancárias"], ["todas", "Todas"]].concat((dados.fontes || []).map((item) => [item.fonte, item.nome])),
    (evento) => {
      movEstado.fonte = evento.target.value;
      movEstado.limite = PASSO_MOVIMENTOS;
      renderAtual();
    },
  )));
  linha.append(h("label", { class: "campo", text: "Categoria" }, selecionar(
    movEstado.categoria,
    [["", "Todas"]].concat((dados.categorias || []).map((nome) => [nome, nome])),
    (evento) => {
      movEstado.categoria = evento.target.value;
      movEstado.limite = PASSO_MOVIMENTOS;
      renderAtual();
    },
  )));
  linha.append(h("label", { class: "campo", text: "Tipo" }, selecionar(
    movEstado.tipo,
    [["", "Todos"]].concat((dados.tipos || []).map((nome) => [nome, nome])),
    (evento) => {
      movEstado.tipo = evento.target.value;
      movEstado.limite = PASSO_MOVIMENTOS;
      renderAtual();
    },
  )));
  linha.append(campoData("De", movEstado.inicio, (evento) => {
    movEstado.inicio = evento.target.value;
    movEstado.limite = PASSO_MOVIMENTOS;
    renderAtual();
  }));
  linha.append(campoData("Até", movEstado.fim, (evento) => {
    movEstado.fim = evento.target.value;
    movEstado.limite = PASSO_MOVIMENTOS;
    renderAtual();
  }));
  return linha;
}

async function atualizarTabelaMovimentos() {
  const texto = movEstado.texto;
  const token = geracao;
  try {
    const dados = await obter("movimentos");
    if (texto !== movEstado.texto || token !== geracao) return;
    const lista = document.getElementById("lista-mov");
    if (!lista) return;
    lista.replaceChildren(tabelaMovimentos(dados));
  } catch (exc) {
    const lista = document.getElementById("lista-mov");
    if (!lista || token !== geracao) return;
    lista.replaceChildren(h("p", { class: "erro", text: exc.message || "Não foi possível carregar." }));
  }
}

function tabelaMovimentos(dados) {
  const linhas = dados.linhas || [];
  if (!linhas.length) return vazio();
  const bloco = h("div");
  if (dados.total > linhas.length) {
    bloco.append(h("p", { class: "nota", text: "A mostrar " + linhas.length + " de " + dados.total + "." }));
  }
  const categorias = dados.categorias || [];
  const cabeca = h("tr");
  ["Data", "Fonte", "Descrição", "Categoria", "Tipo", esconderLigado() ? "Sentido" : "Montante"].forEach((titulo) => {
    cabeca.append(h("th", { text: titulo }));
  });
  const corpo = h("tbody");
  linhas.forEach((linha) => {
    const tr = h("tr");
    tr.append(h("td", { text: fmtData(linha.data) }));
    tr.append(h("td", { text: linha.nome_fonte || linha.fonte || "" }));
    tr.append(h("td", { class: "largo", text: linha.descricao || "" }));
    tr.append(h("td", {}, editorCategoria(linha, categorias)));
    tr.append(h("td", { text: linha.tipo || "" }));
    tr.append(h("td", {
      class: "num",
      text: esconderLigado() || linha.montante == null
        ? linha.sentido || sentido(linha.montante)
        : fmtEur(linha.montante, linha.moeda),
    }));
    corpo.append(tr);
  });
  bloco.append(h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo)));
  if (dados.total > linhas.length) {
    bloco.append(h("p", {}, h("button", {
      type: "button",
      class: "mais",
      text: "Mostrar mais " + PASSO_MOVIMENTOS,
      onclick: (evento) => {
        evento.currentTarget.disabled = true;
        movEstado.limite += PASSO_MOVIMENTOS;
        atualizarTabelaMovimentos();
      },
    })));
  }
  return bloco;
}

function sentido(valor) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return "—";
  if (numero < 0) return "saída";
  if (numero > 0) return "entrada";
  return "zero";
}

function editorCategoria(linha, categorias) {
  const nomes = categorias.slice();
  if (linha.categoria && nomes.indexOf(linha.categoria) === -1) nomes.unshift(linha.categoria);
  const sel = selecionar(linha.categoria, nomes.map((nome) => [nome, nome]), () => {});
  const estado = h("span", { class: "estado-guardar" });
  const botao = h("button", {
    type: "button",
    text: "Guardar",
    onclick: () => guardarCategoria(linha, sel.value, estado),
  });
  return h("div", { class: "celula-acao" }, sel, botao, estado);
}

async function guardarCategoria(linha, categoria, estado) {
  estado.textContent = "A guardar…";
  try {
    const resposta = await fetch("/api/categoria", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Financas": "1" },
      body: JSON.stringify({ descricao: linha.descricao, categoria: categoria, tipo: linha.tipo }),
    });
    let dados = {};
    try {
      dados = await resposta.json();
    } catch (exc) {
      dados = {};
    }
    if (!resposta.ok) throw new Error(dados.erro || "Não foi possível guardar.");
    esquecer("movimentos");
    esquecer("gastos");
    estado.textContent = "Guardado.";
    renderAtual();
  } catch (exc) {
    estado.textContent = exc.message || "Não foi possível guardar.";
  }
}

