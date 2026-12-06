"use strict";

function vistaPatrimonio(dados) {
  const raiz = h("div");
  raiz.append(h("h1", { text: "Quanto tenho e onde?" }));
  if (dados.dia) raiz.append(h("p", { class: "nota", text: "Snapshot de " + fmtData(dados.dia) + "." }));
  const variacao = dados.variacao || {};
  const esconder = esconderLigado();
  raiz.append(cartoes([
    cartao(
      "Património",
      esconder ? fmtIndice(dados.patrimonio_indice) : montante(dados.patrimonio),
      esconder ? "Índice (base 100)" : null,
    ),
    cartao(
      "Desde o snapshot anterior",
      esconder ? fmtPct(variacao.delta_anterior_pct) : montante(variacao.delta_anterior),
      esconder ? null : fmtPct(variacao.delta_anterior_pct),
    ),
    cartao(
      "Há 30 dias",
      esconder ? fmtPct(variacao.delta_30_pct) : montante(variacao.delta_30),
      esconder ? null : fmtPct(variacao.delta_30_pct),
    ),
    cartao("Fontes ok", String(dados.n_fontes_ok == null ? 0 : dados.n_fontes_ok)),
  ]));
  if (dados.serie && dados.serie.preenchida) {
    raiz.append(h("p", { class: "nota", text: "Algumas fontes foram preenchidas com o último valor conhecido, para o total não saltar quando uma fonte falta num dia." }));
  }
  raiz.append(blocoVeredicto(dados.veredicto));
  raiz.append(grelha(blocoLiquidez(dados), blocoConcentracao(dados), blocoVariacoes(dados, esconder)));
  const area = h("div");
  const serie = dados.serie || {};
  desenharArea(area, serie.datas || [], serie.series || [], serie.unidade);
  raiz.append(seccao("Património por fonte", area));
  if (dados.fontes && dados.fontes.length) raiz.append(listaPesos(dados.fontes));
  const donut = h("div");
  desenharDonut(donut, dados.alocacao || []);
  raiz.append(seccao("Alocação", donut));
  raiz.append(blocoAvisos(dados.avisos || []));
  return raiz;
}

function listaPesos(fontes) {
  const lista = h("ul", { class: "lista" });
  fontes.forEach((fonte) => {
    const texto = esconderLigado() || fonte.valor == null
      ? fonte.nome + " · " + fmtPct(fonte.peso)
      : fonte.nome + " · " + fmtEur(fonte.valor) + " (" + fmtPct(fonte.peso) + ")";
    const item = h("li", {}, amostra(fonte.cor), h("span", { text: texto }));
    if (fonte.desatualizada_desde) {
      item.append(" ", h("span", {
        class: "desatualizada",
        title: "Esta fonte falhou na última corrida.",
        text: "(valor de " + fmtData(fonte.desatualizada_desde).slice(0, 5) + ")",
      }));
    }
    lista.append(item);
  });
  return lista;
}

function blocoVeredicto(veredicto) {
  if (!veredicto || veredicto.indisponivel || !veredicto.frases || !veredicto.frases.length) {
    return seccao("Veredicto", vazio());
  }
  const lista = h("ul", { class: "veredicto" });
  veredicto.frases.forEach((frase) => lista.append(h("li", { text: frase })));
  return seccao("Veredicto", lista);
}

function blocoAvisos(avisos) {
  const relevantes = avisos.filter((aviso) => aviso.estado !== "ok" || aviso.texto);
  if (!relevantes.length) return seccao("Avisos", h("p", { class: "vazio", text: "Sem avisos." }));
  const bloco = seccao("Avisos");
  relevantes.forEach((aviso) => {
    const texto = aviso.texto ? aviso.nome + ": " + aviso.estado + " — " + aviso.texto : aviso.nome + ": " + aviso.estado;
    bloco.append(h("p", { class: aviso.estado === "ok" ? "info" : "aviso", text: texto }));
  });
  return bloco;
}


const CORES_LIQUIDEZ = { "Já": "#00b894", "Em dias": "#257de0", "Resgatável": "#f2a600", Outros: "#a3a19a" };

function blocoLiquidez(dados) {
  const itens = (dados.liquidez || []).map((item) => Object.assign({}, item, { cor: CORES_LIQUIDEZ[item.nome] || "#a3a19a" }));
  return bloco({
    titulo: "Quão depressa chego ao dinheiro",
    pergunta: "Já: contas e cash · Em dias: vender ações, ETF ou bitcoin · Resgatável: certificados de aforro",
    corpo: barrasLista(itens),
    classe: "c6",
  });
}

function blocoConcentracao(dados) {
  const itens = (dados.concentracao || []).map((item, i) => Object.assign({}, item, { cor: i === 0 && item.peso > 0.1 ? "#f47230" : "#257de0" }));
  return bloco({
    titulo: "Onde estou mais exposto",
    pergunta: "As maiores posições, em peso no património total",
    acao: h("a", { href: "#posicoes", text: "Posições" }),
    corpo: itens.length ? barrasLista(itens) : vazio("Sem posições."),
    classe: "c6",
  });
}

function blocoVariacoes(dados, esconder) {
  const lista = (dados.variacoes || []).slice().reverse();
  const corpo = lista.length
    ? h("div", { class: "tabela-wrap" }, h("table", {},
        h("thead", {}, h("tr", {}, ["Mês", "Variação", "Do que poupei", "Dos mercados", "%"].map((t, i) => h("th", { class: i ? "num" : "", text: t })))),
        h("tbody", {}, lista.map((v) => h("tr", {},
          h("td", {}, nomeMes(v.mes).replace(/^./, (c) => c.toUpperCase()) + " " + v.mes.slice(0, 4), v.parcial ? h("span", { class: "est", text: "a decorrer" }) : null),
          h("td", { class: "num " + (v.delta == null ? "" : v.delta >= 0 ? "pos" : "neg"), text: eurInteiro(v.delta) }),
          h("td", { class: "num", text: eurInteiro(v.poupanca) }),
          h("td", { class: "num " + (v.valorizacao == null ? "" : v.valorizacao >= 0 ? "pos" : "neg"), text: eurInteiro(v.valorizacao) }),
          h("td", { class: "num", text: fmtPct(v.delta_pct) }),
        )))))
    : vazio("Ainda não há dois meses com snapshots para comparar.");
  return bloco({
    titulo: "De onde veio a variação",
    pergunta: esconder ? "Percentagens apenas" : "Variação do património em cada mês: a parte que poupaste e a que os mercados deram (ou tiraram)",
    corpo,
    classe: "c12",
  });
}
