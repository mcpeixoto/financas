"use strict";

function saudacao() {
  const hora = new Date().getHours();
  if (hora < 6) return "Boa noite";
  if (hora < 13) return "Bom dia";
  if (hora < 20) return "Boa tarde";
  return "Boa noite";
}

function vistaGeral(dados) {
  const esconder = esconderLigado();
  const mes = dados.mes || {};
  const nomeDoMes = mes.mes ? nomeMes(mes.mes) : "mês passado";
  const fontes = dados.n_fontes_ok + " de " + dados.n_fontes + " fontes ok";
  const raiz = h("div", { class: "vista" });
  raiz.append(cabecalho(saudacao(), "Dados de " + fmtData(dados.dia) + " · " + fontes));

  raiz.append(grelha(
    heroPatrimonio(dados, esconder),
    kpi({
      rotulo: "Recebi em " + nomeDoMes,
      valor: eurInteiro(mes.receitas),
      linha: [delta(mes.receitas_vs_media, "sobe"), h("span", { text: "vs média dos 3 meses antes" })],
      spark: (mes.serie || []).map((m) => m.receitas),
      cor: COR_REALIZADO,
      classe: "c3",
    }),
    kpi({
      rotulo: "Gastei em " + nomeDoMes,
      valor: eurInteiro(mes.gastos),
      linha: [delta(mes.gastos_vs_media, "desce"), h("span", { text: "vs média dos 3 meses antes" })],
      spark: (mes.serie || []).map((m) => m.gastos),
      cor: COR_VALOR,
      classe: "c3",
    }),
    kpi({
      rotulo: "Poupei",
      valor: eurInteiro(mes.poupado),
      linha: mes.taxa_poupanca == null ? null : pilula(fmtPct(mes.taxa_poupanca) + " do que recebi", mes.taxa_poupanca >= 0.2 ? "bom" : mes.taxa_poupanca < 0 ? "mau" : "neutro"),
      spark: (mes.serie || []).map((m) => m.poupado),
      cor: COR_CAPITAL,
      classe: "c3",
    }),
    kpi({
      rotulo: "Depositei em investimentos",
      valor: eurInteiro(mes.investido),
      linha: h("span", { text: "depósitos em corretoras no mês" }),
      spark: (mes.serie || []).map((m) => m.investido),
      cor: COR_INDICE,
      classe: "c3",
    }),
    bloco({
      titulo: "Para onde foi o dinheiro",
      pergunta: nomeDoMes.charAt(0).toUpperCase() + nomeDoMes.slice(1) + ", por categoria · clica para ver os movimentos",
      acao: h("a", { href: "#gastos", text: "Ver gastos" }),
      corpo: barrasLista(dados.categorias, (item) => abrirMovimentos({ categoria: item.nome === "Outros" ? "" : item.nome, mes: mes.mes })),
      classe: "c7",
    }),
    blocoAlocacao(dados),
    blocoAvisosGeral(dados),
    blocoSubscricoesGeral(dados),
    blocoInvestimentosGeral(dados),
  ));
  return raiz;
}

function heroPatrimonio(dados, esconder) {
  const v = dados.variacao || {};
  const valor = esconder ? fmtIndice(dados.patrimonio_indice) : eurInteiro(dados.patrimonio);
  const esquerda = h(
    "div",
    { class: "hero-texto" },
    h("p", { class: "rotulo", text: esconder ? "Património (índice, base 100 no início)" : "Património líquido" }),
    h("p", { class: "hero-valor", text: valor }),
    h("div", { class: "pilulas" }, delta(v.delta_anterior_pct, "sobe", "desde " + fmtData(v.dia_anterior)), delta(v.delta_30_pct, "sobe", "em 30 dias")),
    h(
      "dl",
      { class: "hero-notas" },
      h("div", {}, h("dt", { text: "Liquidez" }), h("dd", { text: esconder ? fmtPct(dados.liquidez.peso) : eurInteiro(dados.liquidez.valor) })),
      h("div", {}, h("dt", { text: "Peso da liquidez" }), h("dd", { text: fmtPct(dados.liquidez.peso) })),
      dados.investimentos ? h("div", {}, h("dt", { text: "Rentab. anual" }), h("dd", { text: fmtPct(dados.investimentos.xirr) })) : null,
      dados.investimentos ? h("div", {}, h("dt", { text: "MSCI World" }), h("dd", { text: fmtPct(dados.investimentos.xirr_indice) })) : null,
    ),
  );
  const direita = h("div", { class: "hero-grafico" });
  const no = h("section", { class: "bloco hero c12" }, esquerda, direita);
  requestAnimationFrame(() => {
    const curva = dados.curva || {};
    if (!direita.isConnected) return;
    desenharCurva(direita, curva.datas, curva.valores, curva.unidade, "Património");
  });
  return no;
}

/* Uma série no tempo, com área suave e eixo que não começa no zero. */
function desenharCurva(pai, datas, valores, unidade, nome) {
  const modo = unidadeSegura(unidade);
  const ys = (valores || []).map((v) => (v == null ? null : Number(v)));
  if (!modo || !datas || datas.length < 2 || !ys.some((v) => v)) {
    pai.append(vazio("Ainda há poucos dias de histórico para desenhar a curva."));
    return;
  }
  const validos = ys.filter((v) => v != null);
  const minimo = Math.min(...validos);
  const maximo = Math.max(...validos);
  const folga = Math.max((maximo - minimo) * 0.25, maximo * 0.02);
  const layout = layoutUnidade(modo);
  layout.height = 250;
  layout.showlegend = false;
  layout.yaxis.range = [Math.max(0, minimo - folga), maximo + folga * 0.6];
  layout.yaxis.nticks = 5;
  layout.yaxis.title = null;
  layout.xaxis.type = "date";
  layout.xaxis.tickformat = "%d/%m";
  layout.xaxis.nticks = 7;
  layout.xaxis.tickangle = 0;
  const cor = COR_CAPITAL;
  grafico(pai, [{
    type: "scatter",
    mode: "lines",
    x: datas,
    y: ys,
    line: { color: cor, width: 2.2, shape: "spline", smoothing: 0.5 },
    fill: "tozeroy",
    fillcolor: cor + "1f",
    customdata: ys.map((v, i) => dica(datas[i], nome, rotuloValor(v, modo))),
    hovertemplate: "%{customdata}<extra></extra>",
  }], layout);
}

function blocoAlocacao(dados) {
  return bloco({
    titulo: "Onde está o património",
    pergunta: "Por classe de ativo",
    acao: h("a", { href: "#patrimonio", text: "Detalhe" }),
    corpo: barrasLista(dados.alocacao),
    classe: "c5",
  });
}

function blocoAvisosGeral(dados) {
  const lista = [];
  (dados.desatualizadas || []).forEach((fonte) => {
    lista.push(alerta("aviso", fonte === "traderepublic" ? "Trade Republic" : fonte, "usa o último valor conhecido; a fonte não respondeu na última atualização."));
  });
  (dados.avisos || []).forEach((aviso) => {
    const texto = aviso.texto || aviso.estado;
    lista.push(alerta(aviso.estado === "ok" ? "info" : "aviso", aviso.nome, texto.replace(new RegExp("^" + aviso.nome + ":\\s*"), "")));
  });
  return bloco({
    titulo: "Precisa de ti",
    pergunta: lista.length ? lista.length + (lista.length === 1 ? " aviso" : " avisos") : "Está tudo em dia",
    acao: h("a", { href: "#estado", text: "Estado" }),
    corpo: lista.length ? lista : h("p", { class: "vazio", text: "Nenhuma fonte precisa de atenção." }),
    classe: "c4",
  });
}

function blocoSubscricoesGeral(dados) {
  const s = dados.subscricoes || { itens: [] };
  const itens = (s.itens || []).map((item) =>
    h(
      "li",
      {},
      h("span", { class: "avatar", text: (item.nome || "?").charAt(0).toUpperCase() }),
      h("div", { class: "li-texto" }, h("span", { class: "li-nome", text: item.nome }), h("span", { class: "meta", text: item.periodicidade })),
      h("span", { class: "li-dir num", text: esconderLigado() ? fmtPct(item.peso) : eurInteiro(item.mensal) + "/mês" }),
    ));
  return bloco({
    titulo: "Subscrições",
    pergunta: s.n ? s.n + " detetadas" + (esconderLigado() ? "" : " · " + eurInteiro(s.mensal) + " por mês") : "Nenhuma detetada",
    acao: h("a", { href: "#gastos", text: "Todas" }),
    corpo: itens.length ? h("ul", { class: "lista-li" }, itens) : vazio("Sem subscrições detetadas."),
    classe: "c4",
  });
}

function blocoInvestimentosGeral(dados) {
  const inv = dados.investimentos;
  if (!inv) {
    return bloco({ titulo: "Investimentos", corpo: vazio("Sem dados de rentabilidade."), classe: "c4" });
  }
  const diferenca = inv.xirr != null && inv.xirr_indice != null ? inv.xirr - inv.xirr_indice : null;
  return bloco({
    titulo: "Sou bom investidor?",
    pergunta: "Rentabilidade anual (XIRR) contra o MSCI World com os mesmos depósitos",
    acao: h("a", { href: "#investimentos", text: "Detalhe" }),
    corpo: [
      h(
        "div",
        { class: "comparar" },
        h("div", {}, h("p", { class: "rotulo", text: "Tu" }), h("p", { class: "kpi-valor", text: fmtPct(inv.xirr) })),
        h("div", {}, h("p", { class: "rotulo", text: "MSCI World" }), h("p", { class: "kpi-valor suave", text: fmtPct(inv.xirr_indice) })),
      ),
      diferenca == null ? null : pilula(
        (diferenca >= 0 ? "▲ " : "▼ ") + fmtNum(Math.abs(diferenca) * 100, 1) + " p.p. " + (diferenca >= 0 ? "acima" : "abaixo") + " do índice",
        Math.abs(diferenca) < 0.005 ? "neutro" : diferenca > 0 ? "bom" : "mau",
      ),
    ],
    classe: "c4",
  });
}

/* Abre Movimentos com filtros já postos (categoria e mês). */
function abrirMovimentos(filtro) {
  movEstado.texto = filtro.texto || "";
  movEstado.categoria = filtro.categoria || "";
  movEstado.fonte = filtro.fonte || "";
  movEstado.tipo = filtro.tipo || "";
  if (filtro.mes) {
    const [ano, mes] = filtro.mes.split("-").map(Number);
    const ultimo = new Date(ano, mes, 0).getDate();
    movEstado.inicio = filtro.mes + "-01";
    movEstado.fim = filtro.mes + "-" + String(ultimo).padStart(2, "0");
  } else {
    movEstado.inicio = filtro.inicio || "";
    movEstado.fim = filtro.fim || "";
  }
  movEstado.limite = PASSO_MOVIMENTOS;
  if (location.hash === "#movimentos") renderAtual();
  else location.hash = "#movimentos";
}
