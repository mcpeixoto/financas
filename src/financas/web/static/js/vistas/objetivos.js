"use strict";

function vistaObjetivos(dados) {
  const esconder = esconderLigado();
  const lista = dados.objetivos || [];
  const raiz = h("div", { class: "vista" });
  raiz.append(cabecalho(
    "Para onde estou a poupar?",
    "O dinheiro nas contas enche os objetivos por ordem: primeiro a reserva, depois a casa, depois os teus. As datas usam a poupança média dos últimos " + dados.meses_dados + " meses.",
  ));
  const cumpridos = lista.filter((o) => o.progresso >= 1).length;
  raiz.append(grelha(
    kpi({ rotulo: "Dinheiro disponível", valor: eurInteiro(dados.disponivel), linha: h("span", { text: "contas e cash das corretoras" }), classe: "c4" }),
    kpi({ rotulo: "Poupança por mês", valor: eurInteiro(dados.poupanca_mensal), linha: h("span", { text: "média recebida − média gasta" }), classe: "c4" }),
    kpi({ rotulo: "Objetivos cumpridos", valor: cumpridos + " de " + lista.length, linha: dados.sobra ? h("span", { text: "sobram " + eurInteiro(dados.sobra) }) : null, classe: "c4" }),
    bloco({
      titulo: "Objetivos",
      pergunta: "A barra é o que já está coberto",
      corpo: h("div", { class: "objetivos" }, lista.map((o) => cartaoObjetivo(o, esconder))),
      classe: "c8",
    }),
    blocoNovoObjetivo(),
  ));
  return raiz;
}

function cartaoObjetivo(o, esconder) {
  const feito = o.progresso >= 1;
  let quando;
  if (feito) quando = pilula("✓ Cumprido", "bom");
  else if (o.meses == null) quando = pilula("Sem poupança para lá chegar", "mau");
  else quando = pilula("≈ " + o.meses + (o.meses === 1 ? " mês" : " meses") + " ao ritmo atual", "neutro");
  const extra = [];
  if (o.data && !feito) {
    extra.push(pilula(
      (o.chega_a_tempo ? "✓ " : "✗ ") + "até " + fmtData(o.data) + (esconder ? "" : ": " + eurInteiro(o.precisa_por_mes) + "/mês"),
      o.chega_a_tempo ? "bom" : "mau",
    ));
  }
  const remover = o.tipo === "livre" ? h("button", { type: "button", class: "ligacao", text: "Remover" }) : null;
  if (remover) remover.addEventListener("click", () => guardarObjetivo({ nome: o.nome, valor: null }));
  return h(
    "div",
    { class: "objetivo" },
    h("div", { class: "orc-topo" },
      h("span", {}, h("strong", { text: o.nome }), o.nota ? h("span", { class: "est", text: o.nota }) : null),
      h("span", { class: "num" }, esconder ? fmtPct(o.progresso) : eurInteiro(o.atribuido) + " de " + eurInteiro(o.alvo), remover ? [" · ", remover] : null),
    ),
    h("div", { class: "orc-trilho grande" }, h("i", { style: "width:" + Math.min(100, o.progresso * 100).toFixed(1) + "%;background:var(--" + (feito ? "bom" : "acento") + ")" })),
    h("div", { class: "pilulas" }, quando, extra),
  );
}

async function guardarObjetivo(corpo) {
  try {
    await enviar("objetivo", corpo);
    toast("Objetivos atualizados.", "bom");
    memoria.clear();
    renderAtual();
  } catch (exc) {
    toast(exc.message, "mau");
  }
}

function blocoNovoObjetivo() {
  const nome = h("input", { type: "text", name: "nome", placeholder: "ex.: Carro, Viagem ao Japão", required: true, maxlength: 60 });
  const valor = h("input", { type: "number", name: "valor", min: 1, step: 100, required: true });
  const data = h("input", { type: "date", name: "data" });
  const form = h("form", { class: "perfil-form uma-coluna" },
    h("label", { class: "campo" }, "Nome", nome),
    h("label", { class: "campo" }, "Valor (€)", valor),
    h("label", { class: "campo" }, "Até quando (opcional)", data),
    h("button", { type: "submit", class: "botao primario", text: "Acrescentar" }),
  );
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    guardarObjetivo({ nome: nome.value, valor: Number(valor.value), data: data.value || null });
  });
  const reserva = h("input", { type: "number", min: 0, max: 36, step: 1, placeholder: "6" });
  const guardar = h("button", { type: "button", class: "botao", text: "Guardar" });
  guardar.addEventListener("click", () => guardarObjetivo({ reserva_meses: Number(reserva.value || 6) }));
  return bloco({
    titulo: "Novo objetivo",
    pergunta: "A entrada da casa aparece sozinha quando defines um preço-alvo na página Casa",
    corpo: [form, h("p", { class: "nota", text: "Meses de gastos na reserva de emergência:" }), h("div", { class: "linha-form" }, reserva, guardar)],
    classe: "c4",
  });
}
