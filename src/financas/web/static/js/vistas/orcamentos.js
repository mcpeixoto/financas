"use strict";

function vistaOrcamentos(dados) {
  const esconder = esconderLigado();
  const raiz = h("div", { class: "vista" });
  const lista = dados.orcamentos || [];
  raiz.append(cabecalho(
    "Estou dentro do orçamento?",
    nomeMes(dados.mes).replace(/^./, (c) => c.toUpperCase()) + " · dia " + dados.dia + " de " + dados.dias_mes +
      ". O traço em cada barra é onde vais chegar ao ritmo dos últimos 90 dias.",
  ));
  const excedidos = lista.filter((o) => o.estado === "excedido").length;
  const risco = lista.filter((o) => o.estado === "em risco").length;
  const decorrido = dados.dia / dados.dias_mes;
  raiz.append(grelha(
    kpi({ rotulo: "Gasto nos orçamentos", valor: esconder ? fmtPct(dados.total.usado) : eurInteiro(dados.total.gasto), linha: h("span", { text: esconder ? "do total orçamentado" : "de " + eurInteiro(dados.total.limite) }), classe: "c3" }),
    kpi({ rotulo: "Mês decorrido", valor: fmtPct(decorrido), linha: dados.total.usado == null ? null : pilula(dados.total.usado <= decorrido ? "a gastar abaixo do ritmo" : "a gastar acima do ritmo", dados.total.usado <= decorrido ? "bom" : "mau"), classe: "c3" }),
    kpi({ rotulo: "Em risco", valor: String(risco), linha: h("span", { text: "a projeção passa o limite" }), classe: "c3" }),
    kpi({ rotulo: "Excedidos", valor: String(excedidos), linha: h("span", { text: "já passaram o limite" }), classe: "c3" }),
    bloco({
      titulo: "Este mês",
      pergunta: lista.length ? "Verde: dentro · amarelo: em risco · vermelho: excedido" : "Ainda não tens orçamentos. Escolhe um nas sugestões ao lado.",
      corpo: lista.length ? h("div", { class: "orc" }, lista.map((o) => linhaOrcamento(o, esconder))) : vazio("Sem orçamentos."),
      classe: "c7",
    }),
    blocoSugestoes(dados, esconder),
    lista.length ? blocoHistoricoOrcamentos(lista) : null,
  ));
  return raiz;
}

const TOM_ORCAMENTO = { dentro: "bom", "em risco": "aviso", excedido: "mau" };

function linhaOrcamento(o, esconder) {
  const cor = "var(--" + TOM_ORCAMENTO[o.estado] + ")";
  const texto = esconder ? fmtPct(o.usado) : eurInteiro(o.gasto) + " de " + eurInteiro(o.limite);
  const apagar = h("button", { type: "button", class: "ligacao", text: "Remover", title: "Remover este orçamento" });
  apagar.addEventListener("click", () => guardarOrcamento(o.nome, null));
  return h(
    "div",
    { class: "orc-linha" },
    h("div", { class: "orc-topo" },
      h("span", {}, amostra(o.cor), " " + o.nome, o.grupo ? h("span", { class: "est", text: "grupo" }) : null),
      h("span", { class: "num" }, texto, " · ", apagar),
    ),
    h("div", { class: "orc-trilho" },
      h("i", { style: "width:" + Math.min(100, o.usado * 100).toFixed(1) + "%;background:" + cor }),
      o.projecao_usado == null ? null : h("span", { class: "proj", style: "left:" + Math.min(100, o.projecao_usado * 100).toFixed(1) + "%", title: "Projeção: " + (esconder ? fmtPct(o.projecao_usado) : eurInteiro(o.projecao)) }),
    ),
    h("p", { class: "meta", text: "Projeção: " + (esconder ? fmtPct(o.projecao_usado) : eurInteiro(o.projecao)) + " · cumprido em " + o.cumpridos + " de " + o.historico.length + " meses" }),
  );
}

async function guardarOrcamento(nome, limite) {
  try {
    await enviar("orcamento", { nome, limite });
    toast(limite ? "Orçamento guardado." : "Orçamento removido.", "bom");
    memoria.clear();
    renderAtual();
  } catch (exc) {
    toast(exc.message, "mau");
  }
}

function blocoSugestoes(dados, esconder) {
  const tipo = (ESTADO_PAGINA.orcamentos && ESTADO_PAGINA.orcamentos.tipo) || "grupos";
  const itens = (dados.sugestoes[tipo] || []).filter((s) => !s.tem).slice(0, 10);
  const linhas = itens.map((s) => {
    const campo = h("input", { type: "number", min: 1, step: 10, value: s.media == null ? "" : Math.ceil(s.media / 10) * 10, "aria-label": "Limite para " + s.nome });
    const botao = h("button", { type: "button", class: "botao", text: "Criar" });
    botao.addEventListener("click", () => guardarOrcamento(s.nome, Number(campo.value)));
    return h("tr", {},
      h("td", { text: s.nome }),
      h("td", { class: "num", text: esconder ? "—" : eurInteiro(s.media) }),
      h("td", { class: "num" }, h("div", { class: "linha-form" }, campo, botao)));
  });
  return bloco({
    titulo: "Sugestões",
    pergunta: "Média dos últimos 3 meses; ajusta o valor e cria",
    acao: segmentado([["grupos", "Grupos"], ["categorias", "Categorias"]], tipo, (valor) => {
      ESTADO_PAGINA.orcamentos = { tipo: valor };
      renderAtual();
    }, "Tipo"),
    corpo: linhas.length
      ? h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", { text: "Nome" }), h("th", { class: "num", text: "Média/mês" }), h("th", { class: "num", text: "Limite" }))), h("tbody", {}, linhas)))
      : vazio("Já tens orçamento para tudo o que gastaste."),
    classe: "c5",
  });
}

function blocoHistoricoOrcamentos(lista) {
  const meses = lista[0].historico.map((x) => x.mes);
  const tabela = h("table", {},
    h("thead", {}, h("tr", {}, h("th", { text: "Orçamento" }), meses.map((m) => h("th", { class: "num", text: nomeMes(m, true) + " " + m.slice(2, 4) })))),
    h("tbody", {}, lista.map((o) => h("tr", {},
      h("td", { text: o.nome }),
      o.historico.map((x) => {
        const ok = x.usado != null && x.usado <= 1;
        return h("td", { class: "num " + (x.usado == null || x.usado === 0 ? "" : ok ? "pos" : "neg"), text: x.usado == null ? "—" : fmtPct(x.usado) });
      }),
    ))));
  return bloco({ titulo: "Meses anteriores", pergunta: "Percentagem do limite gasta em cada mês (verde: cumprido)", corpo: h("div", { class: "tabela-wrap" }, tabela), classe: "c12" });
}
