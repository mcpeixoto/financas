"use strict";

function vistaSubscricoes(dados) {
  const esconder = esconderLigado();
  const itens = dados.itens || [];
  const ativas = itens.filter((s) => s.ativa);
  const paradas = itens.filter((s) => !s.ativa);
  const subiram = ativas.filter((s) => s.variacao != null && s.variacao > 0.02);
  const proximas = ativas.filter((s) => s.dias_ate >= 0 && s.dias_ate <= 14).sort((a, b) => a.dias_ate - b.dias_ate);
  const raiz = h("div", { class: "vista" });
  raiz.append(cabecalho("Quanto pago em subscrições?", "Detetadas nos movimentos: o mesmo comerciante, valor parecido, todos os meses ou todos os anos."));
  raiz.append(grelha(
    kpi({ rotulo: "Por mês", valor: eurInteiro(dados.mensal), linha: h("span", { text: dados.n_ativas + " ativas" }), classe: "c3" }),
    kpi({ rotulo: "Por ano", valor: eurInteiro(dados.anual), classe: "c3" }),
    kpi({ rotulo: "Subiram de preço", valor: String(subiram.length), linha: h("span", { text: "desde a primeira cobrança" }), classe: "c3" }),
    kpi({ rotulo: "Próximos 14 dias", valor: String(proximas.length), linha: h("span", { text: "cobranças previstas" }), classe: "c3" }),
    bloco({
      titulo: "Ativas",
      pergunta: "Ordenadas pelo custo anual",
      corpo: ativas.length ? tabelaSubs(ativas, esconder) : vazio("Nenhuma subscrição ativa detetada."),
      classe: "c8",
    }),
    bloco({
      titulo: "A seguir",
      pergunta: "Cobranças previstas",
      corpo: proximas.length
        ? h("ul", { class: "lista-li" }, proximas.map((s) => h("li", {},
            h("span", { class: "avatar", text: s.nome.charAt(0).toUpperCase() }),
            h("div", { class: "li-texto" }, h("span", { class: "li-nome", text: s.nome }), h("span", { class: "meta", text: s.dias_ate === 0 ? "hoje" : "daqui a " + s.dias_ate + (s.dias_ate === 1 ? " dia" : " dias") + " · " + fmtData(s.proxima) })),
            h("span", { class: "li-dir num", text: esconder ? fmtPct(s.peso) : eurInteiro(s.valor) }),
          )))
        : vazio("Nada nos próximos 14 dias."),
      classe: "c4",
    }),
    paradas.length ? bloco({ titulo: "Paradas ou canceladas", pergunta: "A cobrança esperada não apareceu", corpo: tabelaSubs(paradas, esconder), classe: "c12" }) : null,
  ));
  return raiz;
}

function tabelaSubs(lista, esconder) {
  const cab = h("tr", {}, ["Nome", "Categoria", "Periodicidade", esconder ? "Peso" : "Valor", esconder ? "" : "Por ano", "Preço", "Última", "Próxima"].filter((t) => t !== "").map((t, i) => h("th", { class: i >= 3 && i <= 5 ? "num" : "", text: t })));
  const linhas = lista.map((s) => h("tr", {},
    h("td", { class: "largo", text: s.nome }),
    h("td", {}, h("span", { class: "barra-nome" }, amostra(s.cor), h("span", { text: s.categoria }))),
    h("td", { text: s.periodicidade }),
    h("td", { class: "num", text: esconder ? fmtPct(s.peso) : eurInteiro(s.valor) }),
    esconder ? null : h("td", { class: "num", text: eurInteiro(s.anual) }),
    h("td", { class: "num " + (s.variacao > 0.02 ? "neg" : s.variacao < -0.02 ? "pos" : "") }, s.variacao == null || Math.abs(s.variacao) <= 0.02 ? "igual" : (s.variacao > 0 ? "▲ " : "▼ ") + fmtPct(Math.abs(s.variacao))),
    h("td", { text: fmtData(s.ultima) }),
    h("td", { text: fmtData(s.proxima) }),
  ));
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cab), h("tbody", {}, linhas)));
}
