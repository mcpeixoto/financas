"use strict";

function vistaGastos(dados) {
  const raiz = h("div");
  raiz.append(h("h1", { text: "Para onde vai o meu dinheiro?" }));
  raiz.append(controlosGastos());
  raiz.append(h("p", { class: "nota", text: "De " + fmtData(dados.inicio) + " a " + fmtData(dados.fim) + "." }));
  (dados.avisos || []).forEach((aviso) => raiz.append(h("p", { class: "aviso", text: aviso })));
  if (dados.frases && dados.frases.length) {
    const lista = h("ul", { class: "frases" });
    dados.frases.forEach((frase) => lista.append(h("li", { text: frase })));
    raiz.append(lista);
  }
  raiz.append(cartao("Taxa de poupança", fmtPct(dados.taxa_poupanca)));
  raiz.append(blocoGastosAgrupados(dados));
  const esconder = esconderLigado();
  const barras = h("div");
  const empilhado = (dados.empilhado || []).map((serie) => ({
    nome: serie.nome,
    cor: serie.cor,
    valores: esconder || serie.valores == null
      ? (serie.pesos || []).map((peso) => Number(peso || 0) * 100)
      : serie.valores,
  }));
  desenharBarras(barras, dados.periodos || [], empilhado, esconder ? "pct" : "eur", "stack");
  raiz.append(seccao("Por período", barras));
  const fluxo = h("div");
  const meses = dados.receitas_gastos || [];
  desenharBarras(fluxo, meses.map((item) => item.periodo), [
    { nome: "Receitas", cor: COR_REALIZADO, valores: meses.map((item) => (esconder ? item.indice_receitas : item.receitas)) },
    { nome: "Gastos", cor: COR_VALOR, valores: meses.map((item) => (esconder ? item.indice_gastos : item.gastos)) },
  ], esconder ? "indice" : "eur", "group");
  raiz.append(seccao("Receitas e gastos", fluxo));
  raiz.append(seccao("Top comerciantes", tabelaPares(dados.comerciantes || [], dados.categorias || [], "Comerciante", "valor")));
  raiz.append(seccao("Subscrições", tabelaSubscricoes(dados.subscricoes || [])));
  const dias = h("div");
  const listaDias = dados.dias || [];
  desenharColunas(
    dias,
    listaDias.map((item) => item.nome),
    listaDias.map((item) => (esconder ? Number(item.peso || 0) * 100 : item.valor)),
    "Gastos",
    COR_CAPITAL,
    esconder ? "pct" : "eur",
  );
  raiz.append(seccao("Dia da semana", dias));
  raiz.append(seccao("Comparação com o mês anterior", tabelaComparacao(dados.comparacao || [])));
  return raiz;
}

function controlosGastos() {
  const linha = h("div", { class: "controlos" });
  linha.append(h("label", { class: "campo", text: "Período" }, selecionar(
    gastosEstado.periodo,
    [
      ["este mês", "Este mês"],
      ["mês passado", "Mês passado"],
      ["últimos 3 meses", "Últimos 3 meses"],
      ["últimos 12 meses", "Últimos 12 meses"],
      ["personalizado", "Personalizado"],
    ],
    (evento) => {
      gastosEstado.periodo = evento.target.value;
      if (gastosEstado.periodo === "personalizado") {
        const hoje = new Date();
        if (!gastosEstado.inicio) gastosEstado.inicio = isoLocal(new Date(hoje.getFullYear(), hoje.getMonth(), 1));
        if (!gastosEstado.fim) gastosEstado.fim = isoLocal(hoje);
      }
      renderAtual();
    },
  )));
  linha.append(h("label", { class: "campo", text: "Frequência" }, selecionar(
    gastosEstado.freq,
    [["mes", "Mês"], ["semana", "Semana"]],
    (evento) => {
      gastosEstado.freq = evento.target.value;
      renderAtual();
    },
  )));
  if (gastosEstado.periodo === "personalizado") {
    linha.append(campoData("De", gastosEstado.inicio, (evento) => {
      gastosEstado.inicio = evento.target.value;
      if (gastosEstado.inicio && gastosEstado.fim) renderAtual();
    }));
    linha.append(campoData("Até", gastosEstado.fim, (evento) => {
      gastosEstado.fim = evento.target.value;
      if (gastosEstado.inicio && gastosEstado.fim) renderAtual();
    }));
  }
  return linha;
}

function campoData(rotulo, valor, aoMudar) {
  const input = h("input", { type: "date", value: valor || "", onchange: aoMudar });
  return h("label", { class: "campo", text: rotulo }, input);
}

function selecionar(valor, pares, aoMudar) {
  const sel = h("select", { onchange: aoMudar });
  pares.forEach((par) => {
    const opt = h("option", { value: par[0], text: par[1] });
    if (par[0] === valor) opt.selected = true;
    sel.append(opt);
  });
  return sel;
}

function tabelaPares(linhas, categorias, titulo, chave) {
  if (!linhas.length) return vazio();
  const total = (categorias || []).reduce((soma, item) => soma + Number(item.valor || 0), 0);
  const cabeca = h("tr", {}, h("th", { text: titulo }), h("th", { class: "num", text: esconderLigado() ? "Peso" : "Valor" }));
  const corpo = h("tbody");
  linhas.forEach((linha) => {
    const peso = linha.peso != null ? linha.peso : total ? Number(linha[chave]) / total : null;
    corpo.append(h("tr", {}, h("td", { class: "largo", text: linha.nome }), h("td", {
      class: "num",
      text: esconderLigado() ? fmtPct(peso) : montante(linha[chave]),
    })));
  });
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo));
}

function tabelaSubscricoes(linhas) {
  if (!linhas.length) return vazio();
  const total = linhas.reduce((soma, item) => soma + Number(item.custo_anual || 0), 0);
  const cabeca = h("tr", {}, h("th", { text: "Nome" }), h("th", { text: "Periodicidade" }), h("th", { class: "num", text: esconderLigado() ? "Peso" : "Custo anual" }));
  const corpo = h("tbody");
  linhas.forEach((linha) => {
    const peso = linha.peso != null ? linha.peso : total ? Number(linha.custo_anual) / total : null;
    corpo.append(h("tr", {},
      h("td", { class: "largo", text: linha.nome }),
      h("td", { text: linha.periodicidade || "" }),
      h("td", { class: "num", text: esconderLigado() ? fmtPct(peso) : montante(linha.custo_anual) }),
    ));
  });
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo));
}

function tabelaComparacao(linhas) {
  if (!linhas.length) return vazio();
  const cabeca = h("tr");
  const titulos = esconderLigado()
    ? ["Categoria", "Vs mês anterior", "Vs média 3 meses"]
    : ["Categoria", "Este mês", "Mês anterior", "Média 3 meses", "Vs mês anterior", "Vs média 3 meses"];
  titulos.forEach((titulo, indice) => cabeca.append(h("th", { class: indice ? "num" : "", text: titulo })));
  const corpo = h("tbody");
  linhas.forEach((linha) => {
    const tr = h("tr");
    tr.append(h("td", {}, amostra(linha.cor), " ", h("span", { text: linha.categoria })));
    if (!esconderLigado()) {
      tr.append(h("td", { class: "num", text: montante(linha.este_mes) }));
      tr.append(h("td", { class: "num", text: montante(linha.mes_anterior) }));
      tr.append(h("td", { class: "num", text: montante(linha.media_3_meses) }));
    }
    tr.append(h("td", { class: "num", text: fmtPct(linha.vs_anterior) }));
    tr.append(h("td", { class: "num", text: fmtPct(linha.vs_media) }));
    corpo.append(tr);
  });
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo));
}


/* Gastos por grupo ou por categoria. Um grupo mostra as suas categorias; uma categoria abre os movimentos. */
function blocoGastosAgrupados(dados) {
  const porGrupo = gastosEstado.agrupar !== "categoria";
  const corpo = porGrupo
    ? h("div", { class: "grupos" }, (dados.grupos || []).map((grupo) => {
        const linha = barrasLista([grupo]);
        const filhas = (grupo.categorias || []).filter((nome) => nome !== grupo.nome);
        return h("div", { class: "grupo-item" }, linha, filhas.length ? h("p", { class: "meta grupo-cats", text: filhas.join(" · ") }) : null);
      }))
    : barrasLista(dados.categorias || [], (item) => abrirMovimentos({ categoria: item.nome === "Outros" ? "" : item.nome, inicio: dados.inicio, fim: dados.fim }));
  if (porGrupo && dados.grupos && dados.grupos.length) {
    const maximo = Math.max(...dados.grupos.map((g) => Number(g.peso || 0)), 0.0001);
    corpo.querySelectorAll(".enchimento").forEach((barra, i) => {
      barra.style.width = ((Number(dados.grupos[i].peso || 0) / maximo) * 100).toFixed(1) + "%";
    });
  }
  return bloco({
    titulo: porGrupo ? "Por grupo" : "Por categoria",
    pergunta: porGrupo ? "Os grupos juntam categorias parecidas (editáveis em categorias.toml)" : "Clica numa categoria para ver os movimentos",
    acao: segmentado([["grupo", "Grupo"], ["categoria", "Categoria"]], porGrupo ? "grupo" : "categoria", (valor) => {
      gastosEstado.agrupar = valor;
      renderAtual();
    }, "Agrupar"),
    corpo: (porGrupo ? dados.grupos : dados.categorias) && (porGrupo ? dados.grupos : dados.categorias).length ? corpo : vazio("Sem gastos neste período."),
    classe: "seccao",
  });
}
