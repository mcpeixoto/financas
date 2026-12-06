"use strict";

function vistaInvestimentos(dados) {
  const raiz = h("div");
  raiz.append(h("h1", { text: "Sou bom investidor?" }));
  const linhas = dados.linhas || [];
  if (!linhas.length) {
    raiz.append(vazio());
    return raiz;
  }
  if (!linhas.some((linha) => linha.nome === plataformaEscolhida)) plataformaEscolhida = "Total";
  raiz.append(tabelaInvestimentos(linhas));
  const escolha = linhas.find((linha) => linha.nome === plataformaEscolhida) || linhas[linhas.length - 1];
  const controlos = h("div", { class: "controlos" });
  controlos.append(h("label", { class: "campo", text: "Plataforma" }, selecionar(
    plataformaEscolhida,
    linhas.map((linha) => [linha.nome, linha.nome]),
    (evento) => {
      plataformaEscolhida = evento.target.value;
      renderAtual();
    },
  )));
  raiz.append(controlos);
  if (escolha.nota) raiz.append(h("p", { class: "nota", text: escolha.nota }));
  raiz.append(cartoes([
    cartao("A tua XIRR", fmtPct(escolha.xirr)),
    cartao("MSCI World", fmtPct(escolha.xirr_indice)),
    cartao("Ganho", fmtPct(escolha.ganho_pct)),
  ]));
  const comparacao = h("p");
  comparacao.append(etiqueta(escolha.etiqueta), " ", h("span", { text: escolha.veredicto || "" }));
  raiz.append(comparacao);
  const mensal = escolha.mensal || {};
  const datas = mensal.datas || [];
  const curvas = h("div");
  desenharLinhas(curvas, datas, [
    { nome: "Depositado", cor: COR_CAPITAL, valores: mensal.depositado || [] },
    { nome: "Valor", cor: COR_VALOR, valores: mensal.valor || [] },
    { nome: "Se fosse MSCI World", cor: COR_INDICE, tracejado: true, valores: mensal.indice || [] },
  ], mensal.unidade);
  const blocoCurvas = seccao("Capital investido e valor", curvas);
  if (mensal.unidade === "indice") {
    blocoCurvas.append(h("p", { class: "nota", text: "Índice: 100 = total depositado no fim do período." }));
  }
  if (escolha.fonte == null && dados.sem_depositos && dados.sem_depositos.length) {
    blocoCurvas.append(h("p", {
      class: "nota",
      text: "Sem depósitos registados, fora do total: " + dados.sem_depositos.join(", ") + ".",
    }));
  }
  raiz.append(blocoCurvas);
  const barras = h("div");
  const ganho = mensal.ganho || [];
  desenharBarras(barras, datas.map((dia) => String(dia).slice(0, 7)), [{
    nome: "Ganho acumulado",
    cor: COR_REALIZADO,
    cores: ganho.map((valor) => (Number(valor) < 0 ? COR_VALOR : COR_REALIZADO)),
    valores: ganho,
  }], mensal.unidade, "group");
  raiz.append(seccao("Ganho acumulado (valor − depositado)", barras));
  raiz.append(seccao("Rendimentos e lucro realizado", graficoAnos(escolha)));
  return raiz;
}

function tabelaInvestimentos(linhas) {
  const cabeca = h("tr");
  const colunas = ["Plataforma", "Ganho", "XIRR", "MSCI World", "Tu vs índice"];
  const comValores = !esconderLigado() && linhas.some((linha) => linha.depositado != null);
  if (comValores) colunas.splice(1, 0, "Depositado", "Valor");
  colunas.forEach((titulo) => cabeca.append(h("th", { text: titulo })));
  const corpo = h("tbody");
  linhas.forEach((linha) => {
    const tr = h("tr");
    tr.append(h("td", { text: linha.nome }));
    if (comValores) {
      tr.append(h("td", { class: "num", text: montante(linha.depositado) }));
      tr.append(h("td", { class: "num", text: montante(linha.valor) }));
    }
    tr.append(h("td", { class: "num", text: fmtPct(linha.ganho_pct) }));
    tr.append(h("td", { class: "num", text: fmtPct(linha.xirr) }));
    tr.append(h("td", { class: "num", text: fmtPct(linha.xirr_indice) }));
    const vs = h("td");
    vs.append(etiqueta(linha.etiqueta));
    tr.append(vs);
    corpo.append(tr);
  });
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo));
}

function graficoAnos(linha) {
  const caixa = h("div");
  const indice = esconderLigado();
  const chave = indice ? "indice" : "valor";
  const mapa = new Map();
  (linha.rendimentos || []).forEach((item) => mapa.set(item.ano, { ano: item.ano, rendimento: item[chave], realizado: 0 }));
  (linha.realizado || []).forEach((item) => {
    const atual = mapa.get(item.ano) || { ano: item.ano, rendimento: 0, realizado: 0 };
    atual.realizado = item[chave];
    mapa.set(item.ano, atual);
  });
  const anos = Array.from(mapa.values()).sort((a, b) => a.ano - b.ano);
  if (!anos.length) {
    caixa.append(vazio());
    return caixa;
  }
  desenharBarras(caixa, anos.map((item) => String(item.ano)), [
    { nome: "Dividendos e juros", cor: COR_CAPITAL, valores: anos.map((item) => item.rendimento) },
    { nome: "Lucro realizado", cor: COR_REALIZADO, valores: anos.map((item) => item.realizado) },
  ], indice ? "indice" : "eur", "group");
  return caixa;
}

