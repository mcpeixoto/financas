"use strict";

const SEPARADORES = ["resumo", "mes", "gastos", "fluxo", "movimentos", "subscricoes", "patrimonio", "investimentos", "posicoes", "orcamentos", "objetivos", "casa", "estado", "definicoes"];
const CHAVE_ESCONDER = "financas.esconder";
const CFG = { displayModeBar: false, responsive: true };
const COR_CAPITAL = "#257de0";
const COR_VALOR = "#f47230";
const COR_REALIZADO = "#00b894";
const COR_INDICE = "#6a4ce2";

const memoria = new Map();
/* Parâmetros de cada página nova (mês escolhido, período...). */
const ESTADO_PAGINA = {};
const ordemTabelas = { posicoes: { chave: "peso", dir: -1 } };
const graficos = [];
const gastosEstado = { periodo: "este mês", inicio: "", fim: "", freq: "mes" };
const PASSO_MOVIMENTOS = 500;
const movEstado = { texto: "", fonte: "", categoria: "", tipo: "", inicio: "", fim: "", limite: PASSO_MOVIMENTOS };
let geracao = 0;
let plataformaEscolhida = "Total";
let filtroPosicao = "";
let timerPesquisa = 0;
let timerAtualizar = 0;

function h(tag, props) {
  const no = document.createElement(tag);
  if (props) {
    Object.keys(props).forEach((chave) => {
      const valor = props[chave];
      if (valor == null || valor === false) return;
      if (chave === "class") no.className = valor;
      else if (chave === "text") no.textContent = String(valor);
      else if (chave === "title") no.title = String(valor);
      else if (chave.slice(0, 2) === "on" && typeof valor === "function") no.addEventListener(chave.slice(2), valor);
      else no.setAttribute(chave, String(valor));
    });
  }
  for (let i = 2; i < arguments.length; i += 1) acrescentar(no, arguments[i]);
  return no;
}

function acrescentar(no, kid) {
  if (kid == null || kid === false) return;
  if (Array.isArray(kid)) {
    kid.forEach((item) => acrescentar(no, item));
    return;
  }
  no.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
}

function esconderLigado() {
  const caixa = document.getElementById("esconder");
  return !caixa || caixa.checked;
}

function lerEsconder() {
  try {
    const valor = localStorage.getItem(CHAVE_ESCONDER);
    if (valor === null) return false;
    return valor !== "0";
  } catch (exc) {
    return false;
  }
}

function guardarEsconder(ligado) {
  try {
    localStorage.setItem(CHAVE_ESCONDER, ligado ? "1" : "0");
  } catch (exc) {
    /* o modo continua a valer nesta página */
  }
}

function fmtNum(valor, casas) {
  const numero = Number(valor);
  if (!Number.isFinite(numero)) return "—";
  const negativo = numero < 0;
  const [inteiro, fraccao] = Math.abs(numero).toFixed(casas).split(".");
  const grupos = inteiro.replace(/\B(?=(\d{3})+(?!\d))/g, " ");
  const corpo = casas ? grupos + "," + fraccao : grupos;
  return (negativo ? "-" : "") + corpo;
}

function fmtEur(valor, moeda) {
  if (valor == null || !Number.isFinite(Number(valor))) return "—";
  const numero = fmtNum(valor, 2);
  if (!moeda || moeda === "EUR") return numero + " €";
  return numero + " " + moeda;
}

function montante(valor, moeda) {
  if (esconderLigado()) return "—";
  return fmtEur(valor, moeda);
}

function fmtPct(razao) {
  if (razao == null || !Number.isFinite(Number(razao))) return "—";
  return fmtNum(Number(razao) * 100, 1) + "%";
}

function fmtIndice(valor) {
  if (valor == null || !Number.isFinite(Number(valor))) return "—";
  return fmtNum(valor, 1);
}

function isoLocal(data) {
  const mes = String(data.getMonth() + 1).padStart(2, "0");
  const dia = String(data.getDate()).padStart(2, "0");
  return data.getFullYear() + "-" + mes + "-" + dia;
}

function fmtData(iso) {
  const texto = String(iso || "");
  const partes = texto.slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!partes) return "—";
  return partes[3] + "/" + partes[2] + "/" + partes[1];
}

function fmtPeriodo(chave) {
  const mes = String(chave || "").match(/^(\d{4})-(\d{2})$/);
  if (mes) return mes[2] + "/" + mes[1];
  const semana = String(chave || "").match(/^(\d{4})-W(\d{2})$/);
  if (semana) return "sem. " + Number(semana[2]) + "/" + semana[1];
  return String(chave || "");
}

function vazio(texto) {
  return h("p", { class: "vazio", text: texto || "Sem dados" });
}

function seccao(titulo) {
  const no = h("section", { class: "seccao" });
  no.append(h("h2", { text: titulo }));
  for (let i = 1; i < arguments.length; i += 1) acrescentar(no, arguments[i]);
  return no;
}

function cartao(rotulo, valor, nota) {
  return h(
    "article",
    { class: "cartao" },
    h("p", { class: "rotulo", text: rotulo }),
    h("p", { class: "valor", text: valor }),
    nota ? h("p", { class: "nota", text: nota }) : null,
  );
}

function cartoes(lista) {
  return h("div", { class: "cartoes" }, lista);
}

const ETIQUETAS = {
  bateu: ["▲", "Bateu o índice"],
  ficou_atras: ["▼", "Ficou atrás"],
  empatou: ["=", "Empatou"],
  sem_dados: ["–", "Sem dados"],
};

function etiqueta(id) {
  const par = ETIQUETAS[id] || ETIQUETAS.sem_dados;
  return h(
    "span",
    { class: "etiqueta " + (ETIQUETAS[id] ? id : "sem_dados") },
    h("span", { "aria-hidden": "true", text: par[0] }),
    " " + par[1],
  );
}

function amostra(cor) {
  const no = h("span", { class: "amostra", "aria-hidden": "true" });
  if (cor) no.style.background = cor;
  return no;
}

function separadorAtual() {
  const nome = (location.hash || "#resumo").slice(1);
  return SEPARADORES.indexOf(nome) === -1 || !VISTAS[nome] ? "resumo" : nome;
}

function marcarNav() {
  const atual = separadorAtual();
  document.querySelectorAll(".nav a").forEach((ligacao) => {
    const ativo = ligacao.getAttribute("href") === "#" + atual;
    ligacao.classList.toggle("ativo", ativo);
    if (ativo) ligacao.setAttribute("aria-current", "page");
    else ligacao.removeAttribute("aria-current");
  });
}

function limparGraficos() {
  graficos.splice(0).forEach((no) => {
    try {
      Plotly.purge(no);
    } catch (exc) {
      /* o nó já saiu */
    }
  });
}

function token(nome, omissao) {
  return getComputedStyle(document.documentElement).getPropertyValue(nome).trim() || omissao;
}

function corTexto() {
  return token("--texto-2", "#5f5d57");
}

const FONTE_GRAFICOS = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif';

function layoutBase(eixo, sufixo) {
  const cor = corTexto();
  const grelha = token("--grelha", "rgba(128,128,128,0.18)");
  const eixoY = {
    gridcolor: grelha,
    zeroline: false,
    automargin: true,
    tickfont: { color: cor },
    ticksuffix: sufixo || "",
    fixedrange: true,
  };
  if (eixo) eixoY.title = { text: eixo, font: { color: cor, size: 11 } };
  return {
    paper_bgcolor: "rgba(0,0,0,0)",
    plot_bgcolor: "rgba(0,0,0,0)",
    font: { family: FONTE_GRAFICOS, color: cor, size: 12 },
    margin: { l: 8, r: 8, t: 8, b: 40 },
    legend: { orientation: "h", y: -0.18, font: { color: cor } },
    hovermode: "x unified",
    hoverlabel: {
      bgcolor: token("--cartao", "#fff"),
      bordercolor: token("--linha", "#ddd"),
      font: { family: FONTE_GRAFICOS, color: token("--texto", "#111") },
    },
    separators: ", ",
    height: 300,
    xaxis: {
      showgrid: false,
      zeroline: false,
      linecolor: token("--linha", "#ddd"),
      tickfont: { color: cor },
      automargin: true,
      fixedrange: true,
    },
    yaxis: eixoY,
  };
}

function grafico(pai, traces, layout) {
  const no = h("div", { class: "grafico" });
  pai.append(no);
  Plotly.newPlot(no, traces, layout, CFG);
  graficos.push(no);
  return no;
}

function temNumeros(series) {
  return (series || []).some((serie) => (serie.valores || []).some((valor) => valor != null && Number(valor) !== 0));
}

/* Em modo escondido a API já devolve índices e pesos: aqui só se formata. */
function rotuloValor(numero, unidade) {
  if (numero == null || !Number.isFinite(Number(numero))) return "—";
  if (unidade === "indice") return fmtIndice(numero);
  if (unidade === "pct") return fmtNum(numero, 1) + "%";
  if (esconderLigado()) return "—";
  return fmtEur(numero);
}

function layoutUnidade(unidade) {
  if (unidade === "indice") return layoutBase("Índice (base 100)", "");
  if (unidade === "pct") return layoutBase("Percentagem", "");
  return layoutBase("", " €");
}

function unidadeSegura(unidade) {
  /* Nunca desenha euros com o interruptor ligado, mesmo que a resposta venha errada. */
  if (esconderLigado() && unidade !== "indice" && unidade !== "pct") return null;
  return unidade || "eur";
}

function eixoDatas(layout, datas) {
  const lista = (datas || []).filter(Boolean);
  layout.xaxis.type = "date";
  layout.xaxis.tickformat = "%d/%m/%Y";
  if (lista.length < 2) {
    layout.xaxis.tickmode = "array";
    layout.xaxis.tickvals = lista;
    layout.xaxis.ticktext = lista.map(fmtData);
    return;
  }
  const dia = 86400000;
  const intervalo = (Date.parse(lista[lista.length - 1]) - Date.parse(lista[0])) / dia;
  layout.xaxis.tick0 = lista[0];
  if (intervalo <= 14) {
    layout.xaxis.dtick = dia;
  } else if (intervalo <= 120) {
    layout.xaxis.dtick = 7 * dia;
  } else if (intervalo <= 800) {
    layout.xaxis.dtick = "M1";
    layout.xaxis.tickformat = "%m/%Y";
  } else {
    layout.xaxis.dtick = "M3";
    layout.xaxis.tickformat = "%m/%Y";
  }
}

function dica(quando, nome, rotulo) {
  return (quando ? fmtData(quando) + " · " : "") + nome + ": " + rotulo;
}

function desenharArea(pai, datas, series, unidade) {
  const modo = unidadeSegura(unidade);
  if (!modo || !datas || !datas.length || !temNumeros(series)) {
    pai.append(vazio());
    return;
  }
  const traces = series.map((serie) => {
    const y = (serie.valores || []).map((valor) => Number(valor || 0));
    return {
      type: "scatter",
      mode: "lines",
      name: serie.nome,
      x: datas,
      y: y,
      stackgroup: "um",
      line: { color: serie.cor, width: 1.5 },
      customdata: y.map((numero, indice) => dica(datas[indice], serie.nome, rotuloValor(numero, modo))),
      hovertemplate: "%{customdata}<extra></extra>",
    };
  });
  const layout = layoutUnidade(modo);
  eixoDatas(layout, datas);
  grafico(pai, traces, layout);
}

function desenharLinhas(pai, datas, series, unidade) {
  const modo = unidadeSegura(unidade);
  if (!modo || !datas || !datas.length || !temNumeros(series)) {
    pai.append(vazio());
    return;
  }
  const traces = series.map((serie) => {
    const y = (serie.valores || []).map((valor) => (valor == null ? null : Number(valor)));
    return {
      type: "scatter",
      mode: datas.length > 24 ? "lines" : "lines+markers",
      name: serie.nome,
      x: datas,
      y: y,
      connectgaps: false,
      line: { color: serie.cor, width: 2, dash: serie.tracejado ? "dot" : "solid" },
      customdata: y.map((numero, indice) => dica(datas[indice], serie.nome, rotuloValor(numero, modo))),
      hovertemplate: "%{customdata}<extra></extra>",
    };
  });
  const layout = layoutUnidade(modo);
  eixoDatas(layout, datas);
  grafico(pai, traces, layout);
}

function desenharDonut(pai, partes) {
  const esconder = esconderLigado();
  const uteis = (partes || [])
    .map((parte) => ({
      nome: parte.nome,
      cor: parte.cor,
      peso: parte.peso == null ? null : Number(parte.peso),
      valor: esconder || parte.valor == null ? null : Number(parte.valor),
    }))
    .filter((parte) => (esconder ? parte.peso : parte.valor != null ? parte.valor : parte.peso));
  if (!uteis.length) {
    pai.append(vazio());
    return;
  }
  const texto = uteis.map((parte) => {
    if (parte.valor == null) return parte.nome + ": " + fmtPct(parte.peso);
    return parte.nome + ": " + fmtEur(parte.valor) + " (" + fmtPct(parte.peso) + ")";
  });
  const cor = corTexto();
  grafico(
    pai,
    [{
      type: "pie",
      labels: uteis.map((parte) => parte.nome),
      values: uteis.map((parte) => (parte.valor == null ? Number(parte.peso || 0) * 100 : parte.valor)),
      hole: 0.55,
      sort: false,
      marker: { colors: uteis.map((parte) => parte.cor) },
      textinfo: "percent",
      textposition: "outside",
      textfont: { color: cor },
      customdata: texto,
      hovertemplate: "%{customdata}<extra></extra>",
    }],
    {
      paper_bgcolor: "rgba(0,0,0,0)",
      plot_bgcolor: "rgba(0,0,0,0)",
      font: { family: "inherit", color: cor, size: 12 },
      margin: { l: 16, r: 16, t: 16, b: 16 },
      height: 340,
      showlegend: true,
      separators: ", ",
    },
  );
}

function desenharBarras(pai, chaves, series, unidade, barmode) {
  const modo = unidadeSegura(unidade);
  if (!modo || !chaves || !chaves.length || !temNumeros(series)) {
    pai.append(vazio());
    return;
  }
  const rotulos = chaves.map(fmtPeriodo);
  const traces = series.map((serie) => {
    const y = (serie.valores || []).map((valor) => (valor == null ? null : Number(valor)));
    return {
      type: "bar",
      name: serie.nome,
      x: rotulos,
      y: y,
      marker: { color: serie.cores || serie.cor },
      customdata: y.map((numero, indice) => serie.nome + " · " + rotulos[indice] + ": " + rotuloValor(numero, modo)),
      hovertemplate: "%{customdata}<extra></extra>",
    };
  });
  const layout = layoutUnidade(modo);
  layout.barmode = barmode || "group";
  layout.xaxis.type = "category";
  grafico(pai, traces, layout);
}

function desenharBarrasH(pai, rotulos, valores, cores, unidade) {
  const modo = unidadeSegura(unidade);
  if (!modo || !valores || !valores.some((valor) => valor != null && Number(valor) !== 0)) {
    pai.append(vazio());
    return;
  }
  const x = valores.map((valor) => (valor == null ? 0 : Number(valor)));
  const layout = layoutUnidade(modo);
  layout.xaxis = Object.assign(layout.xaxis, { ticksuffix: layout.yaxis.ticksuffix, title: layout.yaxis.title });
  layout.yaxis = { automargin: true, tickfont: { color: corTexto() }, type: "category" };
  layout.margin = { l: 12, r: 12, t: 16, b: 48 };
  layout.height = Math.max(240, 28 * rotulos.length + 80);
  layout.hovermode = "closest";
  layout.showlegend = false;
  grafico(pai, [{
    type: "bar",
    orientation: "h",
    x: x,
    y: rotulos,
    marker: { color: cores },
    customdata: x.map((numero, indice) => rotulos[indice] + ": " + rotuloValor(numero, modo)),
    hovertemplate: "%{customdata}<extra></extra>",
  }], layout);
}

function desenharColunas(pai, rotulos, valores, nome, cor, unidade) {
  desenharBarras(pai, rotulos, [{ nome: nome, cor: cor || COR_CAPITAL, valores: valores }], unidade, "group");
}

function queryDe(nome) {
  if (nome === "gastos") {
    const params = { periodo: gastosEstado.periodo, freq: gastosEstado.freq };
    if (gastosEstado.periodo === "personalizado") {
      params.inicio = gastosEstado.inicio;
      params.fim = gastosEstado.fim;
    }
    return params;
  }
  if (nome === "movimentos") {
    return {
      fonte: movEstado.fonte,
      categoria: movEstado.categoria,
      tipo: movEstado.tipo,
      texto: movEstado.texto,
      inicio: movEstado.inicio,
      fim: movEstado.fim,
      limite: String(movEstado.limite),
    };
  }
  return Object.assign({}, ESTADO_PAGINA[nome] || {});
}

function queryComEsconder(nome) {
  const params = queryDe(nome);
  params.esconder = esconderLigado() ? "1" : "0";
  return params;
}

function urlDe(nome, params) {
  const pesquisa = new URLSearchParams();
  Object.keys(params || {}).forEach((chave) => {
    const valor = params[chave];
    if (valor != null && String(valor) !== "") pesquisa.set(chave, String(valor));
  });
  const texto = pesquisa.toString();
  return "/api/" + nome + (texto ? "?" + texto : "");
}

/* Páginas cujo pedido à API tem outro nome. */
const API_DE = { resumo: "geral", patrimonio: "resumo" };

async function obter(nome) {
  const url = urlDe(API_DE[nome] || nome, queryComEsconder(nome));
  if (memoria.has(url)) return memoria.get(url);
  const resposta = await fetch(url);
  let dados = {};
  try {
    dados = await resposta.json();
  } catch (exc) {
    dados = {};
  }
  if (!resposta.ok) throw new Error(dados.erro || "erro " + resposta.status);
  memoria.set(url, dados);
  return dados;
}

function esquecer(prefixo) {
  Array.from(memoria.keys()).forEach((chave) => {
    if (chave.indexOf("/api/" + prefixo) === 0) memoria.delete(chave);
  });
}

function painel() {
  return document.getElementById("painel");
}

async function renderAtual() {
  const token = geracao + 1;
  geracao = token;
  const nome = separadorAtual();
  marcarNav();
  limparGraficos();
  const raiz = painel();
  raiz.setAttribute("aria-busy", "true");
  raiz.replaceChildren(h("p", { class: "carregar", text: "A carregar…" }));
  try {
    const dados = await obter(nome);
    if (token !== geracao) return;
    limparGraficos();
    raiz.removeAttribute("aria-busy");
    raiz.replaceChildren(VISTAS[nome](dados));
  } catch (exc) {
    if (token !== geracao) return;
    raiz.removeAttribute("aria-busy");
    raiz.replaceChildren(
      h("p", { class: "erro", text: "Não foi possível carregar." }),
      h("p", { class: "detalhe", text: exc && exc.message ? exc.message : "" }),
    );
  }
}

