"use strict";

ESTADO_PAGINA.fluxo = { periodo: "mês passado" };

const PERIODOS_FLUXO = [
  ["este mês", "Este mês"],
  ["mês passado", "Mês passado"],
  ["últimos 3 meses", "3 meses"],
  ["últimos 12 meses", "12 meses"],
];

function vistaFluxo(dados) {
  const esconder = esconderLigado();
  const raiz = h("div", { class: "vista" });
  const escolha = segmentado(PERIODOS_FLUXO, ESTADO_PAGINA.fluxo.periodo, (valor) => {
    ESTADO_PAGINA.fluxo.periodo = valor;
    renderAtual();
  }, "Período");
  raiz.append(cabecalho("Por onde passou o dinheiro", "De " + fmtData(dados.inicio) + " a " + fmtData(dados.fim), escolha));
  raiz.append(grelha(
    kpi({ rotulo: "Entrou", valor: eurInteiro(dados.total_receitas), classe: "c3" }),
    kpi({ rotulo: "Saiu em gastos", valor: eurInteiro(dados.total_gastos), classe: "c3" }),
    kpi({
      rotulo: "Ficou",
      valor: eurInteiro(dados.saldo),
      linha: dados.taxa == null ? null : pilula(fmtPct(dados.taxa) + " do que entrou", dados.taxa >= 0.2 ? "bom" : dados.taxa < 0 ? "mau" : "neutro"),
      classe: "c3",
    }),
    kpi({ rotulo: "Dias com gastos", valor: String((dados.dias || []).length), linha: h("span", { text: "de " + diasEntre(dados.inicio, dados.fim) + " dias" }), classe: "c3" }),
    blocoSankey(dados, esconder),
    blocoCalendario(dados, esconder),
    blocoMaiores(dados, esconder),
    blocoForaDoHabitual(dados, esconder),
  ));
  return raiz;
}

function diasEntre(inicio, fim) {
  return Math.round((Date.parse(fim) - Date.parse(inicio)) / 86400000) + 1;
}

function blocoSankey(dados, esconder) {
  const alvo = h("div", {});
  const no = bloco({
    titulo: "Das receitas aos gastos",
    pergunta: esconder ? "Larguras em percentagem do que entrou" : "A largura de cada faixa é o dinheiro que passou por ela",
    corpo: alvo,
    classe: "c12",
  });
  requestAnimationFrame(() => {
    if (!alvo.isConnected) return;
    const receitas = dados.receitas || [];
    const gastos = (dados.gastos || []).slice();
    if (!receitas.length && !gastos.length) {
      alvo.append(vazio("Sem movimentos neste período."));
      return;
    }
    const val = (item) => (esconder ? Number(item.peso || 0) * 100 : Number(item.valor || 0));
    const totalR = receitas.reduce((a, item) => a + val(item), 0);
    const totalG = gastos.reduce((a, item) => a + val(item), 0);
    const maximo = 10;
    let lista = gastos.slice(0, maximo);
    if (gastos.length > maximo) {
      const resto = gastos.slice(maximo).reduce((a, item) => a + val(item), 0);
      lista.push({ nome: "Restantes", cor: "#a3a19a", _v: resto });
    }
    const nos = [];
    const cores = [];
    const indice = (nome, cor) => {
      nos.push(nome);
      cores.push(cor);
      return nos.length - 1;
    };
    const hub = indice("Rendimentos", COR_CAPITAL);
    const fonte = [];
    const destino = [];
    const valores = [];
    const corLig = [];
    const ligar = (a, b, v, cor) => {
      if (!(v > 0)) return;
      fonte.push(a);
      destino.push(b);
      valores.push(v);
      corLig.push(cor + "55");
    };
    receitas.forEach((item) => ligar(indice(item.nome, item.cor), hub, val(item), item.cor));
    if (totalG > totalR) ligar(indice("Poupanças usadas", token("--mau", "#c4302f")), hub, totalG - totalR, token("--mau", "#c4302f"));
    lista.forEach((item) => ligar(hub, indice(item.nome, item.cor), item._v != null ? item._v : val(item), item.cor));
    if (totalR > totalG) ligar(hub, indice("Poupança", COR_REALIZADO), totalR - totalG, COR_REALIZADO);
    const fmt = (v) => (esconder ? fmtNum(v, 1) + "%" : eurInteiro(v));
    grafico(alvo, [{
      type: "sankey",
      arrangement: "snap",
      valueformat: esconder ? ".1f" : ",.0f",
      valuesuffix: esconder ? "%" : " €",
      node: {
        label: nos,
        color: cores,
        pad: 14,
        thickness: 14,
        line: { width: 0 },
        hovertemplate: "%{label}: %{value}<extra></extra>",
      },
      link: {
        source: fonte,
        target: destino,
        value: valores,
        color: corLig,
        customdata: valores.map((v, i) => nos[fonte[i]] + " → " + nos[destino[i]] + ": " + fmt(v)),
        hovertemplate: "%{customdata}<extra></extra>",
      },
    }], {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: FONTE_GRAFICOS, color: token("--texto", "#111"), size: 12 },
      margin: { l: 8, r: 8, t: 8, b: 8 },
      height: Math.max(320, 26 * Math.max(nos.length - 1, 8)),
      separators: ", ",
    });
  });
  return no;
}

const DIAS_SEMANA = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

function blocoCalendario(dados, esconder) {
  const alvo = h("div", {});
  const no = bloco({
    titulo: "Calendário de gastos",
    pergunta: esconder ? "Mais escuro = mais gasto (índice: 100 é o dia mais caro)" : "Mais escuro = mais gasto nesse dia",
    corpo: alvo,
    classe: "c7",
  });
  requestAnimationFrame(() => {
    if (!alvo.isConnected) return;
    const porDia = new Map((dados.dias || []).map((d) => [d.dia, esconder ? d.indice : d.valor]));
    const inicio = new Date(dados.inicio + "T00:00:00");
    const fim = new Date(dados.fim + "T00:00:00");
    const segunda = new Date(inicio);
    segunda.setDate(segunda.getDate() - ((segunda.getDay() + 6) % 7));
    const semanas = [];
    for (let d = new Date(segunda); d <= fim; d.setDate(d.getDate() + 7)) semanas.push(isoLocal(d));
    const z = DIAS_SEMANA.map(() => semanas.map(() => null));
    const texto = DIAS_SEMANA.map(() => semanas.map(() => ""));
    for (let d = new Date(inicio); d <= fim; d.setDate(d.getDate() + 1)) {
      const iso = isoLocal(d);
      const dow = (d.getDay() + 6) % 7;
      const s = Math.floor((d - segunda) / (7 * 86400000));
      const v = porDia.get(iso);
      z[dow][s] = v == null ? 0 : Number(v);
      texto[dow][s] = fmtData(iso) + ": " + (v == null ? "sem gastos" : esconder ? "índice " + fmtIndice(v) : eurInteiro(v));
    }
    const rotulos = semanas.map((s) => s.slice(8, 10) + "/" + s.slice(5, 7));
    grafico(alvo, [{
      type: "heatmap",
      x: rotulos,
      y: DIAS_SEMANA,
      z,
      customdata: texto,
      hovertemplate: "%{customdata}<extra></extra>",
      colorscale: [[0, token("--cartao-2", "#f1f0ec")], [0.0001, "#cce3fd"], [0.35, "#6aabf1"], [0.7, "#2370cd"], [1, "#0e3d7e"]],
      showscale: false,
      xgap: 3,
      ygap: 3,
    }], {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: FONTE_GRAFICOS, color: corTexto(), size: 11 },
      margin: { l: 36, r: 8, t: 8, b: 30 },
      height: 250,
      xaxis: { type: "category", showgrid: false, fixedrange: true, title: { text: "semana de", font: { size: 11 } } },
      yaxis: { autorange: "reversed", showgrid: false, fixedrange: true },
    });
  });
  return no;
}

function blocoMaiores(dados, esconder) {
  const linhas = (dados.maiores || []).map((m) => h(
    "tr",
    {},
    h("td", { text: fmtData(m.dia) }),
    h("td", { class: "largo", text: m.descricao }),
    h("td", {}, h("span", { class: "barra-nome" }, amostra(m.cor), h("span", { text: m.categoria }))),
    h("td", { class: "num", text: esconder ? fmtPct(m.peso) : eurInteiro(m.valor) }),
  ));
  return bloco({
    titulo: "Maiores gastos",
    pergunta: esconder ? "Peso de cada um no total gasto" : "Os 10 maiores do período",
    corpo: linhas.length
      ? h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: "Dia" }), h("th", { text: "Descrição" }), h("th", { text: "Categoria" }), h("th", { class: "num", text: esconder ? "Peso" : "Valor" }))), h("tbody", {}, linhas)))
      : vazio("Sem gastos neste período."),
    classe: "c5",
  });
}

function blocoForaDoHabitual(dados, esconder) {
  const itens = (dados.fora_do_habitual || []).map((m) => alerta(
    "info",
    m.descricao,
    fmtData(m.dia) + " · " + m.categoria + " · " + (esconder ? "" : eurInteiro(m.valor) + " · ") + fmtNum(m.vezes, 1) + "× o habitual nesta categoria",
  ));
  return bloco({
    titulo: "Fora do habitual",
    pergunta: "Gastos acima de 3× a mediana da categoria nos 12 meses anteriores",
    corpo: itens.length ? itens : vazio("Nada fora do habitual neste período."),
    classe: "c12",
  });
}
