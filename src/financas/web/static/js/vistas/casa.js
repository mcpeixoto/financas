"use strict";

ESTADO_PAGINA.casa = {};

function pctTaxa(v) {
  return v == null ? "—" : fmtNum(Number(v) * 100, 2).replace(/,?0+$/, "") + "%";
}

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

function vistaCasa(dados) {
  const esconder = esconderLigado();
  const raiz = h("div", { class: "vista" });
  raiz.append(cabecalho(
    "Que casa consigo comprar?",
    "Simulação pelas regras públicas (Banco de Portugal, IMT e Imposto do Selo" + (dados.regras.validade ? ", " + dados.regras.validade : "") + "). Quem decide é o banco.",
  ));
  if (dados.falta) {
    raiz.append(grelha(blocoPerfil(dados, true)));
    return raiz;
  }
  const cap = dados.capacidade;
  raiz.append(grelha(
    heroCasa(dados, esconder),
    kpi({
      rotulo: "Prestação ao preço máximo",
      valor: eurInteiro(cap.prestacao_real),
      linha: h("span", { text: "taxa de esforço " + fmtPct(cap.taxa_esforco_real) + " a " + pctTaxa(cap.taxa_anual) }),
      classe: "c3",
    }),
    kpi({
      rotulo: "Empréstimo",
      valor: eurInteiro(cap.emprestimo),
      linha: h("span", { text: "LTV " + fmtPct(cap.ltv) + " · " + cap.prazo_anos + " anos" }),
      classe: "c3",
    }),
    kpi({
      rotulo: "Entrada e custos",
      valor: eurInteiro(cap.entrada_necessaria),
      linha: h("span", { text: "tens " + eurInteiro(dados.entrada.total) + " disponíveis" }),
      classe: "c3",
    }),
    kpi({
      rotulo: "Prestação máxima (com choque)",
      valor: eurInteiro(cap.prestacao_max),
      linha: h("span", { text: fmtPct(dados.regras.dsti_max) + " do rendimento a " + pctTaxa(cap.taxa_stress) }),
      classe: "c3",
    }),
    blocoLimites(dados, esconder),
    blocoCustos(dados, esconder),
    blocoSimulador(dados, esconder),
    blocoSensibilidade(dados, esconder),
    blocoComparar(dados, esconder),
    blocoAlvo(dados, esconder),
    blocoPerfil(dados, false),
  ));
  return raiz;
}

function heroCasa(dados, esconder) {
  const cap = dados.capacidade;
  const chips = [pilula("Limita: " + cap.limitante, "neutro")];
  if (dados.jovem) chips.push(pilula("Benefícios jovem", "bom"));
  if (dados.jovem && dados.perfil.usar_garantia_publica) chips.push(pilula("Garantia pública", "bom"));
  return h(
    "section",
    { class: "bloco c12 hero-casa" },
    h(
      "div",
      {},
      h("p", { class: "rotulo", text: "Preço máximo da casa, hoje" }),
      h("p", { class: "hero-valor", text: esconder ? "Escondido" : eurInteiro(cap.preco_max) }),
      h("div", { class: "pilulas" }, chips),
    ),
    h(
      "p",
      { class: "hero-explica" },
      "Com " + (esconder ? "o teu rendimento" : eurInteiro(dados.perfil.rendimento_mensal || dados.detetado.rendimento_mensal) + " líquidos por mês") +
        (dados.perfil.rendimento_origem === "detetado" ? " (média de " + dados.detetado.meses + " meses de movimentos; confirma no perfil em baixo)" : "") +
        ", " + cap.prazo_anos + " anos de prazo e uma taxa de " + pctTaxa(cap.taxa_anual) +
        ". O banco testa a prestação a " + pctTaxa(cap.taxa_stress) + " e não a deixa passar " + fmtPct(dados.regras.dsti_max) + " do rendimento.",
    ),
  );
}

function linhaLimite(rotulo, usado, maximo, texto, tom) {
  const razao = maximo ? Math.min(1, Math.max(0, usado / maximo)) : 0;
  return h(
    "div",
    { class: "orc-linha" },
    h("div", { class: "orc-topo" }, h("span", { text: rotulo }), h("span", { class: "num", text: texto })),
    h("div", { class: "orc-trilho" }, h("i", { style: "width:" + (razao * 100).toFixed(1) + "%;background:var(--" + (tom || "acento") + ")" })),
  );
}

function blocoLimites(dados, esconder) {
  const cap = dados.capacidade;
  const r = dados.regras;
  const ltvMax = dados.jovem && dados.perfil.usar_garantia_publica ? 1 : r.ltv_max;
  const linhas = [
    linhaLimite("Taxa de esforço (com choque de " + fmtNum(r.choque_pp, 1) + " p.p.)", cap.emprestimo, cap.emprestimo_max_dsti,
      esconder ? fmtPct(cap.emprestimo_max_dsti ? cap.emprestimo / cap.emprestimo_max_dsti : null) : eurInteiro(cap.emprestimo) + " de " + eurInteiro(cap.emprestimo_max_dsti), cap.limitante === "taxa de esforço" ? "aviso" : "acento"),
    linhaLimite("Financiamento (LTV)", cap.ltv, ltvMax, fmtPct(cap.ltv) + " de " + fmtPct(ltvMax), "acento"),
    linhaLimite("Entrada e custos", cap.entrada_necessaria || 0, dados.entrada.total || cap.entrada_necessaria || 1,
      esconder ? "—" : eurInteiro(cap.entrada_necessaria) + " de " + eurInteiro(dados.entrada.total), cap.limitante === "entrada" ? "aviso" : "acento"),
    linhaLimite("Prazo", cap.prazo_anos, r.prazo_max_anos, cap.prazo_anos + " de " + r.prazo_max_anos + " anos", "acento"),
  ];
  return bloco({
    titulo: "O que me limita",
    pergunta: "A barra amarela é a regra que trava o preço",
    corpo: h("div", { class: "orc" }, linhas),
    classe: "c6",
  });
}

function blocoCustos(dados, esconder) {
  const cap = dados.capacidade;
  const e = dados.entrada;
  if (esconder) return bloco({ titulo: "Entrada e custos", corpo: vazio("Escondido: esta tabela só tem euros."), classe: "c6" });
  const c = cap.custos || {};
  const linhas = [
    ["Entrada (preço − empréstimo)", cap.preco_max - cap.emprestimo],
    ["IMT", c.imt],
    ["Imposto do Selo (compra)", c.selo_compra],
    ["Imposto do Selo (crédito)", c.selo_credito],
    ["Escritura, registo e banco (indicativo)", c.outros],
  ];
  const tabela = h("table", {}, h("tbody", {},
    linhas.map(([n, v]) => h("tr", {}, h("td", { text: n }), h("td", { class: "num", text: eurInteiro(v) }))),
    c.isencao_jovem ? h("tr", {}, h("td", { class: "pos", text: "Isenção jovem (já descontada)" }), h("td", { class: "num pos", text: "−" + eurInteiro(c.isencao_jovem) })) : null,
  ), h("tfoot", {}, h("tr", {}, h("td", { text: "Precisas de ter" }), h("td", { class: "num", text: eurInteiro(cap.entrada_necessaria) }))));
  const disponivel = h("p", { class: "nota" },
    "Disponível: " + eurInteiro(e.cash) + " em dinheiro − " + eurInteiro(e.reserva) + " de reserva (" + dados.perfil.meses_reserva + " meses de gastos)" +
      (e.investimentos_usados ? " + " + eurInteiro(e.investimentos_usados) + " de investimentos" : "") + " = " + eurInteiro(e.total) + ".");
  return bloco({ titulo: "Entrada e custos", pergunta: "No preço máximo", corpo: [h("div", { class: "tabela-wrap" }, tabela), disponivel], classe: "c6" });
}

/* ---- simulador ---- */

function blocoSimulador(dados, esconder) {
  const s = dados.simulacao;
  const cap = dados.capacidade;
  const resultado = h("div", { class: "sim-resultado" });
  const grafico_ = h("div", {});
  const estado = ESTADO_PAGINA.casa;
  const preco0 = estado.preco || s.preco || cap.preco_max || 200000;
  const campos = [
    ["preco", "Preço da casa", 50000, Math.max(800000, Math.round((cap.preco_max || 0) * 1.6 / 5000) * 5000), 5000, preco0, (v) => eurInteiro(v)],
    ["entrada", "Entrada", 0, Math.max(200000, preco0), 1000, estado.entrada != null ? estado.entrada : s.entrada, (v) => eurInteiro(v)],
    ["prazo", "Prazo", 10, dados.prazo_max, 1, estado.prazo || s.prazo_anos, (v) => v + " anos"],
    ["taxa", "Taxa de juro (TAN)", 0.005, 0.07, 0.0005, estado.taxa != null ? estado.taxa : s.taxa_anual, (v) => pctTaxa(v)],
  ];
  const controlos = h("div", { class: "sim-controlos" });
  let timer = 0;
  const valores = {};
  campos.forEach(([chave, rotulo, min, max, passo, valor, fmt]) => {
    valores[chave] = Number(valor);
    const saida = h("output", { class: "num", text: esconder && chave !== "prazo" && chave !== "taxa" ? "—" : fmt(valor) });
    const entrada = h("input", { type: "range", min, max, step: passo, value: valor, "aria-label": rotulo });
    if (esconder && (chave === "preco" || chave === "entrada")) entrada.disabled = true;
    entrada.addEventListener("input", () => {
      valores[chave] = Number(entrada.value);
      saida.textContent = fmt(valores[chave]);
      clearTimeout(timer);
      timer = setTimeout(async () => {
        Object.assign(ESTADO_PAGINA.casa, valores);
        try {
          const novo = await (await fetch(urlDe("casa", queryComEsconder("casa")))).json();
          desenharSimulacao(resultado, grafico_, novo.simulacao, esconder);
        } catch (exc) {
          resultado.replaceChildren(h("p", { class: "erro", text: "Não foi possível simular." }));
        }
      }, 180);
    });
    controlos.append(h("label", { class: "sim-campo" }, h("span", { class: "sim-rotulo" }, h("span", { text: rotulo }), saida), entrada));
  });
  requestAnimationFrame(() => desenharSimulacao(resultado, grafico_, s, esconder));
  return bloco({
    titulo: "Simulador",
    pergunta: "Mexe nos cursores: a prestação e a taxa de esforço recalculam",
    acao: h("a", { href: "#casa", text: "Repor", onclick: (ev) => { ev.preventDefault(); ESTADO_PAGINA.casa = {}; memoria.clear(); renderAtual(); } }),
    corpo: h("div", { class: "sim" }, controlos, h("div", {}, resultado, grafico_)),
    classe: "c12",
  });
}

function desenharSimulacao(resultado, alvo, s, esconder) {
  if (!resultado.isConnected) return;
  const okLtv = s.dentro_ltv;
  const okDsti = s.dentro_dsti;
  resultado.replaceChildren(
    h("div", { class: "sim-kpis" },
      h("div", {}, h("p", { class: "rotulo", text: "Prestação" }), h("p", { class: "kpi-valor", text: eurInteiro(s.prestacao) })),
      h("div", {}, h("p", { class: "rotulo", text: "Taxa de esforço" }), h("p", { class: "kpi-valor", text: fmtPct(s.taxa_esforco) }), h("p", { class: "meta", text: "com choque: " + fmtPct(s.taxa_esforco_stress) })),
      h("div", {}, h("p", { class: "rotulo", text: "Juros ao longo do prazo" }), h("p", { class: "kpi-valor", text: eurInteiro(s.juros_totais) })),
      h("div", {}, h("p", { class: "rotulo", text: "Total a pagar (aprox.)" }), h("p", { class: "kpi-valor", text: eurInteiro(s.mtic) })),
    ),
    h("div", { class: "pilulas" },
      pilula((okLtv ? "✓ " : "✗ ") + "LTV " + fmtPct(s.ltv), okLtv ? "bom" : "mau"),
      pilula((okDsti ? "✓ " : "✗ ") + "Taxa de esforço com choque", okDsti ? "bom" : "mau"),
    ),
    h("table", { class: "stress" }, h("thead", {}, h("tr", {}, h("th", { text: "Se a taxa subir" }), h("th", { class: "num", text: "Prestação" }), h("th", { class: "num", text: "Taxa de esforço" }))),
      h("tbody", {}, (s.stress || []).map((linha) => h("tr", {},
        h("td", { text: linha.pp ? "+" + linha.pp + " p.p." : "Hoje" }),
        h("td", { class: "num", text: eurInteiro(linha.prestacao) }),
        h("td", { class: "num " + (linha.taxa_esforco > 0.5 ? "neg" : ""), text: fmtPct(linha.taxa_esforco) }),
      )))),
  );
  alvo.replaceChildren();
  const anos = (s.divida_por_ano || []).map((_, i) => i + 1);
  if (!anos.length) return;
  const layout = layoutUnidade(esconder ? "pct" : "eur");
  layout.height = 200;
  layout.hovermode = "x unified";
  layout.yaxis.title = null;
  layout.xaxis.title = { text: "ano", font: { size: 11 } };
  Plotly.newPlot(alvo, [{
    type: "scatter",
    mode: "lines",
    x: anos,
    y: s.divida_por_ano,
    line: { color: COR_CAPITAL, width: 2 },
    fill: "tozeroy",
    fillcolor: COR_CAPITAL + "1f",
    customdata: s.divida_por_ano.map((v, i) => "Fim do ano " + (i + 1) + ": " + (esconder ? fmtNum(v, 0) + "% em dívida" : eurInteiro(v) + " em dívida")),
    hovertemplate: "%{customdata}<extra></extra>",
  }], layout, { displayModeBar: false, responsive: true });
  graficos.push(alvo);
}

function blocoSensibilidade(dados, esconder) {
  const sens = dados.sensibilidade;
  const todos = sens.linhas.flatMap((l) => l.precos).filter((v) => v != null);
  const max = Math.max(...todos, 1);
  const tabela = h("table", { class: "sens" },
    h("thead", {}, h("tr", {}, h("th", { text: "Taxa \\ prazo" }), sens.prazos.map((p) => h("th", { class: "num", text: p + " anos" })))),
    h("tbody", {}, sens.linhas.map((linha) => h("tr", { class: Math.abs(linha.taxa - dados.capacidade.taxa_anual) < 1e-9 ? "sel" : "" },
      h("td", { text: pctTaxa(linha.taxa) }),
      linha.precos.map((v) => {
        const td = h("td", { class: "num", text: v == null ? "—" : eurInteiro(v) });
        if (v != null) td.style.background = "color-mix(in srgb, var(--acento) " + Math.round((v / max) * 22) + "%, transparent)";
        return td;
      }),
    ))));
  return bloco({
    titulo: "E se a taxa ou o prazo mudarem?",
    pergunta: esconder ? "Escondido: esta tabela só tem euros" : (dados.capacidade.limitante === "entrada" ? "Hoje o que te limita é a entrada, por isso a taxa e o prazo quase não mudam o preço máximo" : "Preço máximo para cada combinação; a linha marcada é a taxa que assumiste"),
    corpo: esconder ? vazio("Desliga «Esconder valores» para ver.") : h("div", { class: "tabela-wrap" }, tabela),
    classe: "c7",
  });
}

function blocoComparar(dados, esconder) {
  const c = dados.comparar;
  const itens = [
    { nome: "Com benefícios jovem e garantia", valor: c.com_tudo, cor: COR_CAPITAL },
    { nome: "Sem garantia pública", valor: c.sem_garantia_publica, cor: COR_INDICE },
    { nome: "Sem benefícios jovem", valor: c.sem_beneficios_jovem, cor: "#a3a19a" },
  ];
  const max = Math.max(...itens.map((i) => i.valor || 0), 1);
  return bloco({
    titulo: "Quanto valem os benefícios jovem",
    pergunta: dados.jovem ? "Preço máximo em cada cenário" : "Não se aplicam ao teu perfil (idade ou primeira habitação)",
    corpo: esconder ? vazio("Escondido.") : barrasLista(itens.map((i) => ({ nome: i.nome, valor: i.valor, peso: (i.valor || 0) / max, cor: i.cor }))),
    classe: "c5",
  });
}

function blocoAlvo(dados, esconder) {
  const campo = h("input", { type: "number", min: 0, step: 5000, placeholder: "ex.: 300000", value: dados.perfil.preco_alvo || "" });
  const resposta = h("p", { class: "alvo-resposta" });
  if (dados.alvo) {
    const m = dados.alvo.meses;
    resposta.textContent = m === 0
      ? "Já consegues comprar uma casa deste preço."
      : m == null
        ? "Ao ritmo de poupança atual não chegas lá em 50 anos: o limite é a taxa de esforço, não a entrada."
        : "Faltam cerca de " + m + (m === 1 ? " mês" : " meses") + " (" + fmtNum(m / 12, 1) + " anos) a poupar " + eurInteiro(dados.detetado.poupanca_mensal) + " por mês.";
  }
  const botao = h("button", { type: "button", class: "botao", text: "Calcular" });
  botao.addEventListener("click", async () => {
    try {
      await enviar("credito", { preco_alvo: campo.value === "" ? null : Number(campo.value) });
      memoria.clear();
      renderAtual();
    } catch (exc) {
      toast(exc.message, "mau");
    }
  });
  return bloco({
    titulo: "Quanto tempo me falta?",
    pergunta: "Para uma casa de um preço à tua escolha, ao ritmo de poupança dos últimos meses",
    corpo: esconder ? vazio("Escondido.") : [h("div", { class: "linha-form" }, campo, botao), resposta],
    classe: "c12",
  });
}

function blocoPerfil(dados, destaque) {
  const p = dados.perfil;
  const d = dados.detetado || {};
  const campo = (chave, rotulo, tipo, extra) => {
    const atrib = Object.assign({ type: tipo, name: chave }, extra || {});
    if (tipo === "checkbox") {
      const caixa = h("input", atrib);
      caixa.checked = !!p[chave];
      return h("label", { class: "campo-caixa" }, caixa, " " + rotulo);
    }
    const valor = p[chave] == null ? "" : p[chave];
    return h("label", { class: "campo" }, rotulo, h("input", Object.assign(atrib, { value: chave === "taxa_anual" || chave === "fracao_investimentos" ? Number((Number(valor) * 100).toFixed(2)) : valor })));
  };
  const form = h("form", { class: "perfil-form" },
    campo("idade", "Idade", "number", { min: 18, max: 80, required: true }),
    campo("rendimento_mensal", "Rendimento líquido/mês (vazio = detetado" + (d.rendimento_mensal && !esconderLigado() ? ": " + eurInteiro(d.rendimento_mensal) : "") + ")", "number", { min: 0, step: 10 }),
    campo("outras_prestacoes", "Outras prestações/mês", "number", { min: 0, step: 10 }),
    campo("taxa_anual", "Taxa assumida (TAN, %)", "number", { min: 0, max: 15, step: 0.05 }),
    campo("prazo_anos", "Prazo (vazio = máximo)", "number", { min: 5, max: 40 }),
    h("label", { class: "campo" }, "Tipo de taxa", (() => {
      const sel = h("select", { name: "tipo_taxa" }, [["variavel", "Variável"], ["mista", "Mista"], ["fixa", "Fixa"]].map(([v, t]) => h("option", { value: v, text: t })));
      sel.value = p.tipo_taxa || "variavel";
      return sel;
    })()),
    campo("meses_reserva", "Reserva de emergência (meses de gastos)", "number", { min: 0, max: 24 }),
    campo("fracao_investimentos", "Investimentos a usar na entrada (%)", "number", { min: 0, max: 100, step: 5 }),
    campo("primeira_habitacao", "Primeira habitação própria", "checkbox"),
    campo("usar_beneficios_jovem", "Usar benefícios jovem (IMT/Selo)", "checkbox"),
    campo("usar_garantia_publica", "Usar garantia pública", "checkbox"),
    h("button", { type: "submit", class: "botao primario", text: "Guardar" }),
  );
  form.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const corpo = {};
    Array.from(form.elements).forEach((el) => {
      if (!el.name) return;
      if (el.type === "checkbox") corpo[el.name] = el.checked;
      else if (el.name === "tipo_taxa") corpo[el.name] = el.value;
      else if (el.value === "") corpo[el.name] = null;
      else corpo[el.name] = el.name === "taxa_anual" || el.name === "fracao_investimentos" ? Number(el.value) / 100 : Number(el.value);
    });
    try {
      await enviar("credito", corpo);
      toast("Perfil guardado.", "bom");
      memoria.clear();
      renderAtual();
    } catch (exc) {
      toast(exc.message, "mau");
    }
  });
  return bloco({
    titulo: destaque ? "Primeiro, o teu perfil" : "O teu perfil",
    pergunta: "Fica só neste computador, em data/config.json",
    corpo: form,
    classe: "c12" + (destaque ? " destaque" : ""),
  });
}
