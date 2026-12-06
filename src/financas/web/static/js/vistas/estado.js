"use strict";

function vistaEstado(dados) {
  const raiz = h("div");
  raiz.append(h("h1", { text: "Estado" }));
  raiz.append(h("p", { class: "nota", text: "Última corrida: " + fmtData(dados.ultima_corrida) + "." }));
  const fontes = dados.fontes || [];
  if (!fontes.length) {
    raiz.append(vazio());
    return raiz;
  }
  const cabeca = h("tr");
  ["Fonte", "Estado", "Avisos", "Consentimento", "Movimentos"].forEach((titulo) => cabeca.append(h("th", { text: titulo })));
  const corpo = h("tbody");
  fontes.forEach((fonte) => {
    const tr = h("tr");
    const nome = h("td");
    nome.append(amostra(fonte.cor), " ", h("span", { text: fonte.nome }));
    tr.append(nome);
    tr.append(h("td", { text: fonte.estado || "—" }));
    tr.append(h("td", { class: "largo", text: fonte.avisos || "—" }));
    tr.append(h("td", { text: textoConsentimento(fonte) }));
    tr.append(h("td", { class: "num", text: String(fonte.movimentos == null ? 0 : fonte.movimentos) }));
    corpo.append(tr);
  });
  raiz.append(h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo)));
  return raiz;
}

function textoConsentimento(fonte) {
  if (fonte.dias == null) return "—";
  if (fonte.dias >= 0) return fonte.dias + " dias";
  return "expirado há " + (-fonte.dias) + " dias";
}

