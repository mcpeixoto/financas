"use strict";

const ATALHOS = [
  ["⌘K ou /", "pesquisar páginas e movimentos"],
  ["g e depois uma letra", "ir para uma página (v visão geral, m mês a mês, g gastos, f fluxo, t movimentos, s subscrições, p património, i investimentos, o posições, r orçamentos, b objetivos, c casa, e estado, d definições)"],
  ["e", "esconder ou mostrar os valores em euros"],
];

const NOMES_FONTES = {
  bdp: "Banco de Portugal: medida macroprudencial (notificação ao ESRB)",
  bdp_pagina: "Banco de Portugal: limites ao LTV, DSTI e maturidade",
  imt: "Portal das Finanças: escalões do IMT",
  imposto_selo: "Portal das Finanças: tabela do Imposto do Selo",
  isencao_jovem: "Portal das Finanças: isenção de IMT para jovens",
  garantia_publica: "Governo: garantia pública para jovens",
  casa_pronta: "gov.pt: Casa Pronta (escritura e registo)",
};

function vistaDefinicoes(dados) {
  const raiz = h("div", { class: "vista" });
  raiz.append(cabecalho("Definições", "Tudo fica neste computador. Versão " + dados.versao + (dados.demo ? " · modo demo (dados inventados)" : "")));
  const tema = segmentado([["light", "Claro"], ["dark", "Escuro"], ["auto", "Igual ao sistema"]], lerTema(), (valor) => mudarTema(valor), "Tema");
  const esconder = h("label", { class: "campo-caixa" }, h("input", { type: "checkbox" }), " Esconder os valores em euros ao abrir");
  const caixa = esconder.querySelector("input");
  caixa.checked = lerEsconder();
  caixa.addEventListener("change", () => {
    const topo = document.getElementById("esconder");
    topo.checked = caixa.checked;
    topo.dispatchEvent(new Event("change"));
  });
  const fontes = Object.entries(dados.credito.fontes || {}).map(([nome, url]) => h("li", {}, h("a", { href: url, target: "_blank", rel: "noopener", text: NOMES_FONTES[nome] || nome.replace(/_/g, " ") })));
  raiz.append(grelha(
    bloco({ titulo: "Aparência", corpo: [tema, h("div", { class: "espaco-v" }), esconder], classe: "c6" }),
    bloco({
      titulo: "Dados",
      pergunta: "Base de dados, configuração e regras pessoais",
      corpo: [h("p", {}, h("code", { text: dados.pasta })), h("p", { class: "nota", text: "data/config.json guarda o perfil de crédito, os orçamentos e os objetivos. data/categorias.toml guarda as tuas regras e grupos de categorias." })],
      classe: "c6",
    }),
    bloco({
      titulo: "Grupos de categorias",
      pergunta: "Para mudar, acrescenta uma tabela [grupos] em data/categorias.toml, por exemplo: \"Essenciais\" = [\"Casa\", \"Supermercado\"]",
      corpo: h("div", { class: "tabela-wrap" }, h("table", {}, h("tbody", {}, (dados.grupos || []).map((g) => h("tr", {}, h("td", {}, h("strong", { text: g.grupo })), h("td", { class: "largo", text: g.categorias.join(" · ") })))))),
      classe: "c6",
    }),
    bloco({
      titulo: "Regras do crédito habitação",
      pergunta: dados.credito.validade + " · taxa de esforço máxima " + fmtPct(dados.credito.dsti_max) + " · LTV " + fmtPct(dados.credito.ltv_max),
      acao: h("a", { href: "#casa", text: "Casa" }),
      corpo: [h("p", { class: "nota", text: "Os valores legais estão em src/financas/regras/credito.toml. Mudam todos os anos: confirma nas fontes." }), h("ul", { class: "frases" }, fontes)],
      classe: "c6",
    }),
    bloco({
      titulo: "Atalhos de teclado",
      corpo: h("table", {}, h("tbody", {}, ATALHOS.map(([tecla, faz]) => h("tr", {}, h("td", {}, h("kbd", { text: tecla })), h("td", { class: "largo", text: faz }))))),
      classe: "c12",
    }),
  ));
  return raiz;
}
