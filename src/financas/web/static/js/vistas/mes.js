"use strict";

ESTADO_PAGINA.mes = {};

function rotuloMes(chave, comAno) {
  const m = String(chave || "").match(/^(\d{4})-(\d{2})/);
  if (!m) return String(chave || "");
  const nome = nomeMes(chave, true);
  return comAno ? nome + " " + m[1].slice(2) : nome;
}

function vistaMes(dados) {
  const esconder = esconderLigado();
  const meses = dados.meses || [];
  const raiz = h("div", { class: "vista" });
  raiz.append(cabecalho("Mês a mês", "Quanto entrou, quanto saiu e com quanto fiquei, em cada mês. Não conta transferências entre as tuas contas."));
  if (!meses.length) {
    raiz.append(bloco({ titulo: "Sem movimentos", corpo: vazio("Ainda não há movimentos bancários.") }));
    return raiz;
  }
  const medias = dados.medias || {};
  const n = dados.n_completos;
  raiz.append(grelha(
    kpi({ rotulo: "Média recebida por mês", valor: eurInteiro(medias.receitas), linha: h("span", { text: n + (n === 1 ? " mês completo" : " meses completos") }), classe: "c3" }),
    kpi({ rotulo: "Média gasta por mês", valor: eurInteiro(medias.gastos), linha: h("span", { text: "sem transferências internas" }), classe: "c3" }),
    kpi({
      rotulo: "Taxa de poupança",
      valor: fmtPct(medias.taxa),
      linha: pilula(medias.taxa == null ? "—" : medias.taxa >= 0.2 ? "acima de 20%" : medias.taxa >= 0 ? "abaixo de 20%" : "a gastar mais do que entra", medias.taxa >= 0.2 ? "bom" : medias.taxa < 0 ? "mau" : "neutro"),
      classe: "c3",
    }),
    kpi({
      rotulo: "Melhor mês",
      valor: dados.melhor ? nomeMes(dados.melhor.mes).replace(/^./, (c) => c.toUpperCase()) : "—",
      linha: dados.melhor ? h("span", { text: "poupou " + fmtPct(dados.melhor.taxa) + " do recebido" + (dados.pior ? " · pior: " + nomeMes(dados.pior.mes) + " (" + fmtPct(dados.pior.taxa) + ")" : "") }) : null,
      classe: "c3",
    }),
    blocoBarrasMes(meses, esconder),
    blocoTabelaMes(dados, esconder),
    blocoCascata(dados, esconder),
    blocoSaldos(meses, esconder),
  ));
  return raiz;
}

function blocoBarrasMes(meses, esconder) {
  const alvo = h("div", {});
  const no = bloco({
    titulo: "Recebi e gastei",
    pergunta: esconder ? "Índice: 100 é o maior valor do período" : "Por mês; o último mês ainda está a decorrer",
    corpo: alvo,
    classe: "c12",
  });
  requestAnimationFrame(() => {
    if (!alvo.isConnected) return;
    const x = meses.map((m) => rotuloMes(m.mes, true) + (m.parcial ? "*" : ""));
    const serie = (nome, cor, campo, campoIndice) => ({
      type: "bar",
      name: nome,
      x,
      y: meses.map((m) => (esconder ? m[campoIndice] : m[campo])),
      marker: { color: cor, cornerradius: 4 },
      customdata: meses.map((m) => nome + " · " + nomeMes(m.mes) + ": " + (esconder ? fmtIndice(m[campoIndice]) : eurInteiro(m[campo]))),
      hovertemplate: "%{customdata}<extra></extra>",
    });
    const layout = layoutUnidade(esconder ? "indice" : "eur");
    layout.barmode = "group";
    layout.bargap = 0.35;
    layout.bargroupgap = 0.08;
    layout.xaxis.type = "category";
    layout.hovermode = "x unified";
    layout.yaxis.title = null;
    grafico(alvo, [serie("Recebi", COR_REALIZADO, "receitas", "indice_receitas"), serie("Gastei", COR_VALOR, "gastos", "indice_gastos")], layout);
  });
  return no;
}

function blocoTabelaMes(dados, esconder) {
  const meses = (dados.meses || []).slice().reverse();
  const cabeca = h("tr", {}, ["Mês", "Recebi", "Gastei", "Poupei", "Taxa", "Investido", "Saldo das contas"].map((t, i) => h("th", { class: i ? "num" : "", text: t })));
  const linhas = meses.map((m) => {
    const tr = h(
      "tr",
      { class: m.mes === dados.escolhido ? "sel" : "", title: "Ver a cascata deste mês" },
      h("td", {}, nomeMes(m.mes).replace(/^./, (c) => c.toUpperCase()) + " " + m.mes.slice(0, 4), m.parcial ? h("span", { class: "est", text: "a decorrer" }) : null),
      h("td", { class: "num", text: eurInteiro(m.receitas) }),
      h("td", { class: "num", text: eurInteiro(m.gastos) }),
      h("td", { class: "num " + (m.poupado == null ? "" : m.poupado >= 0 ? "pos" : "neg"), text: m.poupado == null ? "—" : (m.poupado > 0 ? "+" : "") + eurInteiro(m.poupado) }),
      h("td", { class: "num" }, m.taxa == null ? "—" : [fmtPct(m.taxa), barraTaxa(m.taxa)]),
      h("td", { class: "num", text: eurInteiro(m.investido) }),
      h("td", { class: "num" }, eurInteiro(m.saldo_bancos), m.saldo_estimado ? h("span", { class: "est", title: "Reconstruído para trás a partir dos movimentos", text: "estimado" }) : null),
    );
    tr.addEventListener("click", () => {
      ESTADO_PAGINA.mes.mes = m.mes;
      renderAtual();
    });
    tr.style.cursor = "pointer";
    return tr;
  });
  return bloco({
    titulo: "Tabela mensal",
    pergunta: "Clica num mês para ver para onde foi o dinheiro",
    acao: esconder ? null : h("a", { href: "#", text: "Exportar CSV", onclick: (ev) => { ev.preventDefault(); exportarMesesCsv(dados.meses); } }),
    corpo: h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), h("tbody", {}, linhas))),
    classe: "c12",
  });
}

function barraTaxa(taxa) {
  const largura = Math.max(0, Math.min(1, Number(taxa))) * 100;
  return h("span", { class: "mini", "aria-hidden": "true" }, h("i", { style: "width:" + largura.toFixed(0) + "%" }));
}

function exportarMesesCsv(meses) {
  const cab = ["mes", "recebi", "gastei", "poupei", "taxa", "investido", "saldo_contas", "saldo_estimado"];
  const linhas = (meses || []).map((m) => [m.mes, m.receitas, m.gastos, m.poupado, m.taxa, m.investido, m.saldo_bancos, m.saldo_estimado].map((v) => (v == null ? "" : String(v))).join(";"));
  const blob = new Blob([[cab.join(";")].concat(linhas).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = h("a", { href: URL.createObjectURL(blob), download: "mes-a-mes.csv" });
  document.body.append(a);
  a.click();
  a.remove();
}

function blocoCascata(dados, esconder) {
  const c = dados.cascata || {};
  const alvo = h("div", {});
  const no = bloco({
    titulo: c.mes ? nomeMes(c.mes).replace(/^./, (x) => x.toUpperCase()) + ": do recebido ao poupado" : "Cascata",
    pergunta: esconder ? "Em percentagem do que recebeste" : "Cada degrau é uma categoria de gastos",
    corpo: alvo,
    classe: "c6",
  });
  requestAnimationFrame(() => {
    if (!alvo.isConnected) return;
    const cats = c.categorias || [];
    if (!cats.length) {
      alvo.append(vazio("Sem gastos neste mês."));
      return;
    }
    const maximo = 7;
    const principais = cats.slice(0, maximo);
    const resto = cats.slice(maximo);
    const valorDe = (item) => (esconder ? Number(item.peso_receitas || 0) * 100 : Number(item.valor || 0));
    const degraus = principais.map((item) => [item.nome, -valorDe(item)]);
    if (resto.length) degraus.push(["Restantes", -resto.reduce((a, item) => a + valorDe(item), 0)]);
    const inicio = esconder ? (c.receitas_peso ? 100 : 0) : Number(c.receitas || 0);
    const fmt = (v) => (esconder ? fmtNum(v, 1) + "%" : eurInteiro(v));
    const x = ["Recebi"].concat(degraus.map((d) => d[0]), ["Poupei"]);
    const y = [inicio].concat(degraus.map((d) => d[1]), [0]);
    const final = y.slice(0, -1).reduce((a, v) => a + v, 0);
    const layout = layoutUnidade(esconder ? "pct" : "eur");
    layout.height = 340;
    layout.hovermode = "closest";
    layout.showlegend = false;
    layout.yaxis.title = null;
    layout.xaxis.tickangle = -35;
    grafico(alvo, [{
      type: "waterfall",
      x,
      y,
      measure: ["absolute"].concat(degraus.map(() => "relative"), ["total"]),
      connector: { line: { color: token("--linha", "#ddd"), width: 1 } },
      increasing: { marker: { color: COR_REALIZADO } },
      decreasing: { marker: { color: COR_VALOR } },
      totals: { marker: { color: final >= 0 ? COR_CAPITAL : token("--mau", "#c4302f") } },
      customdata: x.map((nome, i) => nome + ": " + fmt(i === x.length - 1 ? final : Math.abs(y[i]))),
      hovertemplate: "%{customdata}<extra></extra>",
      textposition: "none",
    }], layout);
  });
  return no;
}

function blocoSaldos(meses, esconder) {
  const alvo = h("div", {});
  const no = bloco({
    titulo: "Saldo das contas no fim de cada mês",
    pergunta: "Bancos apenas. Os pontos tracejados são reconstruídos a partir dos movimentos.",
    corpo: alvo,
    classe: "c6",
  });
  requestAnimationFrame(() => {
    if (!alvo.isConnected) return;
    if (esconder) {
      alvo.append(vazio("Escondido: este gráfico só tem valores em euros."));
      return;
    }
    const com = meses.filter((m) => m.saldo_bancos != null);
    if (com.length < 2) {
      alvo.append(vazio("Ainda há poucos meses para desenhar."));
      return;
    }
    const estimados = com.filter((m) => m.saldo_estimado);
    const reais = com.filter((m) => !m.saldo_estimado);
    if (estimados.length && reais.length) estimados.push(reais[0]);
    const traco = (lista, nome, tracejado) => ({
      type: "scatter",
      mode: "lines+markers",
      name: nome,
      x: lista.map((m) => rotuloMes(m.mes, true)),
      y: lista.map((m) => m.saldo_bancos),
      line: { color: COR_CAPITAL, width: 2, dash: tracejado ? "dot" : "solid" },
      marker: { size: 7, color: COR_CAPITAL },
      customdata: lista.map((m) => nome + " · " + nomeMes(m.mes) + ": " + eurInteiro(m.saldo_bancos)),
      hovertemplate: "%{customdata}<extra></extra>",
    });
    const layout = layoutUnidade("eur");
    layout.height = 260;
    layout.xaxis.type = "category";
    layout.xaxis.categoryorder = "array";
    layout.xaxis.categoryarray = com.map((m) => rotuloMes(m.mes, true));
    layout.hovermode = "closest";
    layout.yaxis.title = null;
    const traces = [];
    if (estimados.length) traces.push(traco(estimados, "Estimado", true));
    if (reais.length) traces.push(traco(reais, "Saldo", false));
    grafico(alvo, traces, layout);
  });
  return no;
}
