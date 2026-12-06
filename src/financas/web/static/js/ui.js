"use strict";

/* Componentes partilhados por todas as páginas. Dependem de nucleo.js. */

const ICONES = {
  resumo: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  mes: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M8 2v4M16 2v4"/>',
  gastos: '<path d="M21 12a9 9 0 1 1-9-9v9z"/><path d="M14 3a7 7 0 0 1 7 7h-7z"/>',
  fluxo: '<path d="M3 6h7c4 0 4 12 8 12h3M3 18h7c4 0 4-12 8-12h3"/>',
  movimentos: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  subscricoes: '<path d="M4 12a8 8 0 0 1 14-5l2 2M20 12a8 8 0 0 1-14 5l-2-2"/><path d="M20 4v5h-5M4 20v-5h5"/>',
  patrimonio: '<path d="M3 20h18M5 20V10M10 20V6M15 20v-8M20 20V4"/>',
  investimentos: '<path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/>',
  posicoes: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  orcamentos: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 3"/>',
  objetivos: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  casa: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/>',
  estado: '<circle cx="12" cy="12" r="9"/><path d="M12 8v4M12 16h.01"/>',
  definicoes: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  lupa: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  seta: '<path d="M9 6l6 6-6 6"/>',
};

function icone(nome) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", "ico");
  svg.innerHTML = ICONES[nome] || "";
  return svg;
}

/* Cabeçalho de página: título que responde a uma pergunta e um subtítulo. */
function cabecalho(titulo, subtitulo, acoes) {
  return h(
    "header",
    { class: "cabecalho" },
    h("div", {}, h("h1", { text: titulo }), subtitulo ? h("p", { class: "sub", text: subtitulo }) : null),
    acoes ? h("div", { class: "cabecalho-acoes" }, acoes) : null,
  );
}

/* Cartão de conteúdo com título, pergunta e uma ligação opcional. */
function bloco(opcoes) {
  const o = opcoes || {};
  const topo = h(
    "div",
    { class: "bloco-topo" },
    h("div", {}, h("h2", { text: o.titulo || "" }), o.pergunta ? h("p", { class: "pergunta", text: o.pergunta }) : null),
    o.acao ? h("div", { class: "bloco-acao" }, o.acao) : null,
  );
  const no = h("section", { class: "bloco " + (o.classe || "") }, topo);
  acrescentar(no, o.corpo);
  return no;
}

function grelha() {
  const no = h("div", { class: "grelha" });
  for (let i = 0; i < arguments.length; i += 1) acrescentar(no, arguments[i]);
  return no;
}

/* Variação em pílula. bom: "sobe" (subir é bom), "desce" (descer é bom) ou null (neutro). */
function delta(razao, bom, sufixo) {
  if (razao == null || !Number.isFinite(Number(razao))) return null;
  const n = Number(razao);
  const sobe = n > 0.0005;
  const desce = n < -0.0005;
  let tom = "neutro";
  if (bom === "sobe") tom = sobe ? "bom" : desce ? "mau" : "neutro";
  if (bom === "desce") tom = desce ? "bom" : sobe ? "mau" : "neutro";
  const seta = sobe ? "▲ " : desce ? "▼ " : "";
  return h("span", { class: "delta " + tom, text: seta + fmtNum(Math.abs(n) * 100, 1) + "%" + (sufixo ? " " + sufixo : "") });
}

function pilula(texto, tom) {
  return h("span", { class: "delta " + (tom || "neutro"), text: texto });
}

/* Cartão KPI: rótulo, valor grande, linha de contexto e sparkline opcional. */
function kpi(opcoes) {
  const o = opcoes || {};
  const no = h(
    "article",
    { class: "bloco kpi" + (o.classe ? " " + o.classe : "") },
    h("p", { class: "rotulo", text: o.rotulo }),
    h("p", { class: "kpi-valor", text: o.valor == null ? "—" : o.valor }),
    o.linha ? h("div", { class: "kpi-linha" }, o.linha) : null,
  );
  if (o.spark && o.spark.length > 1) {
    const alvo = h("div", { class: "spark" });
    no.append(alvo);
    requestAnimationFrame(() => sparkline(alvo, o.spark, o.cor || COR_CAPITAL));
  }
  return no;
}

function sparkline(alvo, valores, cor) {
  if (!alvo.isConnected) return;
  Plotly.newPlot(
    alvo,
    [{
      y: valores.map((v) => (v == null ? null : Number(v))),
      type: "scatter",
      mode: "lines",
      line: { width: 2, color: cor, shape: "spline", smoothing: 0.6 },
      fill: "tozeroy",
      fillcolor: cor + "22",
      hoverinfo: "skip",
    }],
    {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      margin: { l: 0, r: 0, t: 2, b: 2 },
      height: 40,
      xaxis: { visible: false, fixedrange: true },
      yaxis: { visible: false, fixedrange: true, rangemode: "tozero" },
      showlegend: false,
    },
    { displayModeBar: false, staticPlot: true, responsive: true },
  );
  graficos.push(alvo);
}

/* Lista de barras horizontais em HTML: nome, trilho e valor. Mais legível que um donut. */
function barrasLista(itens, aoClicar) {
  const uteis = (itens || []).filter((item) => item.peso != null || item.valor != null);
  if (!uteis.length) return vazio("Sem gastos neste período.");
  const maximo = Math.max(...uteis.map((item) => Number(item.peso || 0)), 0.0001);
  return h(
    "div",
    { class: "barras" },
    uteis.map((item) => {
      const largura = (Number(item.peso || 0) / maximo) * 100;
      const texto = esconderLigado() || item.valor == null ? fmtPct(item.peso) : fmtEur(item.valor).replace(/,\d\d €$/, " €");
      const linha = h(
        aoClicar ? "button" : "div",
        { class: "barra", type: aoClicar ? "button" : null, title: item.nome + " · " + fmtPct(item.peso), onclick: aoClicar ? () => aoClicar(item) : null },
        h("span", { class: "barra-nome" }, amostra(item.cor), h("span", { text: item.nome })),
        h("span", { class: "trilho" }, h("span", { class: "enchimento", style: "width:" + largura.toFixed(1) + "%;background:" + (item.cor || COR_CAPITAL) })),
        h("span", { class: "barra-valor num", text: texto }),
      );
      return linha;
    }),
  );
}

/* Controlo segmentado: [[valor, rótulo], ...]. */
function segmentado(pares, atual, aoMudar, rotulo) {
  const no = h("div", { class: "seg", role: "group", "aria-label": rotulo || null });
  pares.forEach(([valor, texto]) => {
    no.append(h("button", {
      type: "button",
      class: valor === atual ? "on" : "",
      "aria-pressed": valor === atual ? "true" : "false",
      text: texto,
      onclick: () => aoMudar(valor),
    }));
  });
  return no;
}

function alerta(tom, titulo, texto) {
  return h("div", { class: "alerta " + tom }, h("strong", { text: titulo }), h("span", { text: texto }));
}

/* Euros sem cêntimos, para valores grandes e cartões. */
function eurInteiro(valor) {
  if (valor == null || !Number.isFinite(Number(valor))) return "—";
  if (esconderLigado()) return "•••";
  return fmtNum(Math.round(Number(valor)), 0) + " €";
}

const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

function nomeMes(chave, curto) {
  const m = String(chave || "").match(/^(\d{4})-(\d{2})/);
  if (!m) return String(chave || "");
  const nome = NOMES_MES[Number(m[2]) - 1];
  return curto ? nome.slice(0, 3) : nome;
}

function toast(texto, tom) {
  const caixa = document.getElementById("toasts");
  if (!caixa) return;
  const no = h("div", { class: "toast " + (tom || ""), text: texto });
  caixa.append(no);
  setTimeout(() => no.classList.add("sai"), 2600);
  setTimeout(() => no.remove(), 3000);
}

/* POST para a API local (exige o cabeçalho X-Financas e JSON). */
async function enviar(nome, corpo) {
  const resposta = await fetch("/api/" + nome, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Financas": "1" },
    body: JSON.stringify(corpo || {}),
  });
  let dados = {};
  try {
    dados = await resposta.json();
  } catch (exc) {
    dados = {};
  }
  if (!resposta.ok) throw new Error(dados.erro || "erro " + resposta.status);
  return dados;
}
