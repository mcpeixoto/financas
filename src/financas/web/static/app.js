"use strict";

/* Arranque: menu lateral, tema, pesquisa (⌘K), atalhos e atualização. */

const PAGINAS = [
  { id: "resumo", nome: "Visão geral", tecla: "v" },
  { grupo: "Dia a dia" },
  { id: "mes", nome: "Mês a mês", tecla: "m" },
  { id: "gastos", nome: "Gastos", tecla: "g" },
  { id: "fluxo", nome: "Fluxo", tecla: "f" },
  { id: "movimentos", nome: "Movimentos", tecla: "t" },
  { id: "subscricoes", nome: "Subscrições", tecla: "s" },
  { grupo: "Património" },
  { id: "patrimonio", nome: "Património", tecla: "p" },
  { id: "investimentos", nome: "Investimentos", tecla: "i" },
  { id: "posicoes", nome: "Posições", tecla: "o" },
  { grupo: "Planeamento" },
  { id: "orcamentos", nome: "Orçamentos", tecla: "r" },
  { id: "objetivos", nome: "Objetivos", tecla: "b" },
  { id: "casa", nome: "Casa", tecla: "c" },
  { grupo: "Sistema" },
  { id: "estado", nome: "Estado", tecla: "e" },
  { id: "definicoes", nome: "Definições", tecla: "d" },
];

const VISTAS = {
  resumo: vistaGeral,
  patrimonio: vistaPatrimonio,
  investimentos: vistaInvestimentos,
  posicoes: vistaPosicoes,
  gastos: vistaGastos,
  movimentos: vistaMovimentos,
  estado: vistaEstado,
};
/* Páginas que ainda não têm vista não aparecem no menu. */
[
  ["mes", "vistaMes"],
  ["fluxo", "vistaFluxo"],
  ["subscricoes", "vistaSubscricoes"],
  ["orcamentos", "vistaOrcamentos"],
  ["objetivos", "vistaObjetivos"],
  ["casa", "vistaCasa"],
  ["definicoes", "vistaDefinicoes"],
].forEach(([id, funcao]) => {
  if (typeof window[funcao] === "function") VISTAS[id] = window[funcao];
});

const CHAVE_TEMA = "financas.tema";

function paginasDisponiveis() {
  return PAGINAS.filter((p) => p.id && VISTAS[p.id]);
}

function construirNav() {
  const nav = document.getElementById("nav");
  const itens = [];
  let grupoPendente = null;
  PAGINAS.forEach((pagina) => {
    if (pagina.grupo) {
      grupoPendente = pagina.grupo;
      return;
    }
    if (!VISTAS[pagina.id]) return;
    if (grupoPendente) {
      itens.push(h("p", { class: "nav-grupo", text: grupoPendente }));
      grupoPendente = null;
    }
    itens.push(h("a", { href: "#" + pagina.id, title: "Atalho: g e depois " + pagina.tecla }, icone(pagina.id), h("span", { text: pagina.nome })));
  });
  nav.replaceChildren(...itens);
}

/* ---- tema ---- */

function lerTema() {
  try {
    return localStorage.getItem(CHAVE_TEMA) || "auto";
  } catch (exc) {
    return "auto";
  }
}

function aplicarTema(escolha) {
  const escuro = escolha === "dark" || (escolha === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = escuro ? "dark" : "light";
  document.querySelectorAll("#tema button").forEach((botao) => {
    const on = botao.dataset.tema === escolha;
    botao.classList.toggle("on", on);
    botao.setAttribute("aria-pressed", on ? "true" : "false");
  });
}

function mudarTema(escolha) {
  try {
    localStorage.setItem(CHAVE_TEMA, escolha);
  } catch (exc) {
    /* vale só nesta página */
  }
  aplicarTema(escolha);
  renderAtual();
}

/* ---- pesquisa / paleta ---- */

let paletaEscolha = 0;

function itensPaleta(texto) {
  const t = texto.trim().toLowerCase();
  const itens = paginasDisponiveis()
    .filter((p) => !t || p.nome.toLowerCase().includes(t))
    .map((p) => ({ rotulo: p.nome, dica: "página", ir: () => (location.hash = "#" + p.id), icone: p.id }));
  if (t.length >= 2) {
    itens.push({
      rotulo: "Pesquisar «" + texto.trim() + "» nos movimentos",
      dica: "movimentos",
      ir: () => abrirMovimentos({ texto: texto.trim() }),
      icone: "lupa",
    });
  }
  return itens;
}

function desenharPaleta() {
  const texto = document.getElementById("paleta-texto").value;
  const lista = document.getElementById("paleta-lista");
  const itens = itensPaleta(texto);
  paletaEscolha = Math.min(paletaEscolha, Math.max(itens.length - 1, 0));
  lista.replaceChildren(...itens.map((item, i) => {
    const li = h(
      "li",
      { role: "option", class: i === paletaEscolha ? "on" : "", "aria-selected": i === paletaEscolha ? "true" : "false" },
      icone(item.icone),
      h("span", { text: item.rotulo }),
      h("span", { class: "meta", text: item.dica }),
    );
    li.addEventListener("click", () => escolherPaleta(item));
    return li;
  }));
}

function escolherPaleta(item) {
  document.getElementById("paleta").close();
  item.ir();
}

function abrirPaleta() {
  const dialogo = document.getElementById("paleta");
  const campo = document.getElementById("paleta-texto");
  campo.value = "";
  paletaEscolha = 0;
  desenharPaleta();
  if (!dialogo.open) dialogo.showModal();
  campo.focus();
}

function ligarPaleta() {
  const dialogo = document.getElementById("paleta");
  const campo = document.getElementById("paleta-texto");
  document.getElementById("abrir-paleta").addEventListener("click", abrirPaleta);
  campo.addEventListener("input", () => {
    paletaEscolha = 0;
    desenharPaleta();
  });
  campo.addEventListener("keydown", (ev) => {
    const itens = itensPaleta(campo.value);
    if (ev.key === "ArrowDown") paletaEscolha = Math.min(paletaEscolha + 1, itens.length - 1);
    else if (ev.key === "ArrowUp") paletaEscolha = Math.max(paletaEscolha - 1, 0);
    else if (ev.key === "Enter" && itens[paletaEscolha]) {
      ev.preventDefault();
      escolherPaleta(itens[paletaEscolha]);
      return;
    } else return;
    ev.preventDefault();
    desenharPaleta();
  });
  dialogo.addEventListener("click", (ev) => {
    if (ev.target === dialogo) dialogo.close();
  });
}

/* ---- atalhos ---- */

let esperaG = 0;

function emCampo(ev) {
  const alvo = ev.target;
  return alvo && (alvo.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(alvo.tagName));
}

function ligarAtalhos() {
  document.addEventListener("keydown", (ev) => {
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === "k") {
      ev.preventDefault();
      abrirPaleta();
      return;
    }
    if (emCampo(ev) || ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (ev.key === "/") {
      ev.preventDefault();
      abrirPaleta();
      return;
    }
    if (esperaG && Date.now() - esperaG < 1200) {
      esperaG = 0;
      const pagina = paginasDisponiveis().find((p) => p.tecla === ev.key.toLowerCase());
      if (pagina) location.hash = "#" + pagina.id;
      return;
    }
    if (ev.key === "g") {
      esperaG = Date.now();
      return;
    }
    if (ev.key === "e") {
      const caixa = document.getElementById("esconder");
      caixa.checked = !caixa.checked;
      caixa.dispatchEvent(new Event("change"));
    }
  });
}

/* ---- atualizar ---- */

async function atualizarAgora() {
  const botao = document.getElementById("atualizar");
  const progresso = document.getElementById("progresso");
  botao.disabled = true;
  progresso.hidden = false;
  progresso.textContent = "A atualizar…";
  try {
    const resposta = await fetch("/api/atualizar", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Financas": "1" },
      body: "{}",
    });
    let dados = {};
    try {
      dados = await resposta.json();
    } catch (exc) {
      dados = {};
    }
    if (!resposta.ok) throw new Error(dados.erro || "A atualização falhou.");
    acompanhar();
  } catch (exc) {
    progresso.textContent = exc.message || "A atualização falhou.";
    botao.disabled = false;
  }
}

async function acompanhar() {
  const botao = document.getElementById("atualizar");
  const progresso = document.getElementById("progresso");
  let dados = {};
  try {
    const resposta = await fetch("/api/atualizar");
    dados = await resposta.json();
  } catch (exc) {
    progresso.textContent = "Não foi possível ler o progresso.";
    botao.disabled = false;
    return;
  }
  const linhas = dados.ultimas_linhas || [];
  const ultima = linhas.length ? linhas[linhas.length - 1] : "";
  if (dados.a_correr) {
    progresso.hidden = false;
    progresso.textContent = ultima ? "A atualizar… " + ultima : "A atualizar…";
    botao.disabled = true;
    clearTimeout(timerAtualizar);
    timerAtualizar = setTimeout(acompanhar, 800);
    return;
  }
  botao.disabled = false;
  const estavaVisivel = !progresso.hidden;
  progresso.hidden = true;
  progresso.textContent = "";
  if (!estavaVisivel || (dados.ultimo_codigo == null && !dados.fim)) return;
  toast(dados.ultimo_codigo ? "A atualização falhou. Vê a página Estado." : "Atualização concluída.", dados.ultimo_codigo ? "mau" : "bom");
  memoria.clear();
  renderAtual();
}

/* ---- menu em ecrã estreito ---- */

function ligarMenu() {
  const botao = document.getElementById("menu");
  const lateral = document.getElementById("lateral");
  botao.append(icone("menu"));
  botao.addEventListener("click", () => {
    const aberto = lateral.classList.toggle("aberta");
    botao.setAttribute("aria-expanded", aberto ? "true" : "false");
  });
  window.addEventListener("hashchange", () => {
    lateral.classList.remove("aberta");
    botao.setAttribute("aria-expanded", "false");
  });
}

function iniciar() {
  construirNav();
  document.querySelector("#abrir-paleta .lupa").append(icone("lupa"));
  const caixa = document.getElementById("esconder");
  caixa.checked = lerEsconder();
  caixa.addEventListener("change", () => {
    guardarEsconder(caixa.checked);
    memoria.clear();
    renderAtual();
  });
  aplicarTema(lerTema());
  document.querySelectorAll("#tema button").forEach((botao) => botao.addEventListener("click", () => mudarTema(botao.dataset.tema)));
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (lerTema() === "auto") {
      aplicarTema("auto");
      renderAtual();
    }
  });
  document.getElementById("atualizar").addEventListener("click", atualizarAgora);
  ligarPaleta();
  ligarAtalhos();
  ligarMenu();
  window.addEventListener("hashchange", () => {
    renderAtual();
    window.scrollTo(0, 0);
  });
  window.addEventListener("resize", () => {
    graficos.forEach((no) => {
      try {
        Plotly.Plots.resize(no);
      } catch (exc) {
        /* gráfico já purgado */
      }
    });
  });
  if (!location.hash) history.replaceState(null, "", "#resumo");
  renderAtual();
  acompanhar();
}

iniciar();
