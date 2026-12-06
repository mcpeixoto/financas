"use strict";

function vistaPosicoes(dados) {
  const raiz = h("div");
  raiz.append(h("h1", { text: "Posições" }));
  if (!dados || dados.indisponivel) {
    raiz.append(vazio());
    return raiz;
  }
  const fontes = [];
  (dados.atuais || []).forEach((linha) => {
    if (!fontes.some((item) => item.fonte === linha.fonte)) fontes.push({ fonte: linha.fonte, nome: linha.nome_fonte || linha.fonte });
  });
  const filtro = filtroPosicao;
  const controlos = h("div", { class: "controlos" });
  controlos.append(h("label", { class: "campo", text: "Fonte" }, selecionar(
    filtro,
    [["", "Todas"]].concat(fontes.map((item) => [item.fonte, item.nome])),
    (evento) => {
      filtroPosicao = evento.target.value;
      renderAtual();
    },
  )));
  raiz.append(controlos);
  const resumo = dados.cartoes;
  if (resumo) {
    raiz.append(cartoes([
      cartao("Posições abertas", String(resumo.abertas == null ? 0 : resumo.abertas)),
      cartao("Peso das 3 maiores", fmtPct(resumo.peso_top3)),
      cartao("Ganho latente total", fmtPct(resumo.latente_pct), "sobre o custo"),
    ]));
  }
  const visiveis = (dados.atuais || []).filter((linha) => !filtro || linha.fonte === filtro);
  raiz.append(tabelaPosicoes(visiveis));
  raiz.append(seccao("Ganho por posição", graficoGanhos(dados.ganho_por_posicao || [], filtro)));
  const custo = h("div");
  const historicoCusto = dados.historico_custo || {};
  desenharArea(custo, historicoCusto.datas || [], historicoCusto.series || [], historicoCusto.unidade);
  raiz.append(seccao("Capital investido por posição", custo));
  const valor = h("div");
  const historicoValor = dados.historico_valor || {};
  desenharArea(valor, historicoValor.datas || [], historicoValor.series || [], historicoValor.unidade);
  const blocoValor = seccao("Valor de mercado por posição", valor);
  const semPreco = historicoValor.sem_preco || [];
  if (semPreco.length) blocoValor.append(h("p", { class: "nota", text: "Sem preço: " + semPreco.join(", ") }));
  raiz.append(blocoValor);
  raiz.append(seccao("Negócios fechados", cartoesNegocios(dados.estatisticas)));
  raiz.append(seccao("Realizado por símbolo", tabelaRealizado(dados.realizado_por_simbolo || [])));
  return raiz;
}

function graficoGanhos(linhas, filtro) {
  const caixa = h("div");
  const esconder = esconderLigado();
  const chave = esconder ? "ganho_pct" : "ganho_eur";
  const uteis = linhas.filter((linha) => (!filtro || linha.fonte === filtro) && linha[chave] != null);
  const valores = uteis.map((linha) => (esconder ? Number(linha[chave]) * 100 : Number(linha[chave])));
  desenharBarrasH(
    caixa,
    uteis.map((linha) => linha.rotulo),
    valores,
    valores.map((valor) => (valor < 0 ? COR_VALOR : COR_REALIZADO)),
    esconder ? "pct" : "eur",
  );
  caixa.append(h("p", {
    class: "nota",
    text: esconder
      ? "Ganho latente + realizado + dividendos, em % do custo."
      : "Ganho latente + realizado + dividendos.",
  }));
  return caixa;
}

function barraLatente(pct, maximo) {
  const caixa = h("span", { class: "divergente" });
  const esq = h("span", { class: "metade esq" });
  const dir = h("span", { class: "metade dir" });
  const numero = Number(pct);
  if (Number.isFinite(numero) && maximo) {
    const largura = Math.min(100, (Math.abs(numero) / maximo) * 100);
    const barra = h("span", { class: numero < 0 ? "neg" : "pos" });
    barra.style.width = largura + "%";
    if (numero < 0) esq.append(barra);
    else if (numero > 0) dir.append(barra);
  }
  caixa.append(esq, dir);
  const linha = h("span", { title: fmtPct(pct) });
  linha.append(caixa, h("span", { text: fmtPct(pct) }));
  return linha;
}

function tabelaPosicoes(linhas) {
  if (!linhas.length) return vazio();
  const maximo = linhas.reduce((maior, linha) => Math.max(maior, Math.abs(Number(linha.latente_pct) || 0)), 0);
  const estado = ordemTabelas.posicoes;
  const esconder = esconderLigado();
  const colunas = [
    { chave: "nome", titulo: "Posição", ordem: (linha) => linha.rotulo || linha.nome || linha.simbolo },
    { chave: "fonte", titulo: "Fonte", ordem: (linha) => linha.nome_fonte || linha.fonte || "" },
    { chave: "classe", titulo: "Classe", ordem: (linha) => linha.classe_nome || linha.classe || "" },
    { chave: "peso", titulo: "Peso", num: true, ordem: (linha) => Number(linha.peso) },
    { chave: "latente_pct", titulo: "Ganho latente", num: true, ordem: (linha) => Number(linha.latente_pct) },
    {
      chave: "realizado_eur",
      titulo: esconder ? "Realizado %" : "Realizado",
      num: true,
      ordem: (linha) => Number(esconder ? linha.realizado_pct : linha.realizado_eur),
    },
    {
      chave: "dividendos_eur",
      titulo: esconder ? "Dividendos %" : "Dividendos",
      num: true,
      ordem: (linha) => Number(esconder ? linha.dividendos_pct : linha.dividendos_eur),
    },
  ];
  const ordenadas = linhas.slice().sort((a, b) => comparar(a, b, colunas, estado));
  const cabeca = h("tr");
  colunas.forEach((coluna) => {
    const seta = estado.chave === coluna.chave ? (estado.dir > 0 ? " ↑" : " ↓") : "";
    const botao = h("button", {
      type: "button",
      class: "ordenar",
      text: coluna.titulo + seta,
      onclick: () => {
        if (estado.chave === coluna.chave) estado.dir *= -1;
        else {
          estado.chave = coluna.chave;
          estado.dir = coluna.num ? -1 : 1;
        }
        renderAtual();
      },
    });
    cabeca.append(h("th", { class: coluna.num ? "num" : "" }, botao));
  });
  const corpo = h("tbody");
  ordenadas.forEach((linha) => {
    const base = linha.rotulo || linha.nome || linha.simbolo || "";
    const nome = base + (linha.simbolo && linha.simbolo !== base ? " · " + linha.simbolo : "");
    const tr = h("tr");
    tr.append(h("td", { text: nome }));
    tr.append(h("td", { text: linha.nome_fonte || linha.fonte || "—" }));
    tr.append(h("td", { text: linha.classe_nome || linha.classe || "—" }));
    tr.append(h("td", { class: "num", text: fmtPct(linha.peso) }));
    const ganho = h("td", { class: "num" });
    ganho.append(barraLatente(linha.latente_pct, maximo));
    tr.append(ganho);
    tr.append(h("td", { class: "num", text: esconder ? fmtPct(linha.realizado_pct) : montante(linha.realizado_eur) }));
    tr.append(h("td", { class: "num", text: esconder ? fmtPct(linha.dividendos_pct) : montante(linha.dividendos_eur) }));
    corpo.append(tr);
  });
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo));
}

function comparar(a, b, colunas, estado) {
  const coluna = colunas.find((item) => item.chave === estado.chave) || colunas[0];
  const va = coluna.ordem ? coluna.ordem(a) : a[coluna.chave];
  const vb = coluna.ordem ? coluna.ordem(b) : b[coluna.chave];
  if (!Number.isFinite(va) && !Number.isFinite(vb) && (va == null || vb == null)) {
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
  }
  if (typeof va === "number" && typeof vb === "number") {
    if (!Number.isFinite(va) && !Number.isFinite(vb)) return 0;
    if (!Number.isFinite(va)) return 1;
    if (!Number.isFinite(vb)) return -1;
    return (va - vb) * estado.dir;
  }
  return String(va).localeCompare(String(vb), "pt") * estado.dir;
}

function cartoesNegocios(estatisticas) {
  if (!estatisticas) return vazio();
  const lista = [
    cartao("Negócios fechados", String(estatisticas.fechados)),
    cartao("Taxa de acerto", fmtPct(estatisticas.taxa_acerto)),
    cartao("Fator de lucro", estatisticas.fator_lucro == null ? "—" : fmtNum(estatisticas.fator_lucro, 2)),
  ];
  const melhor = estatisticas.melhor;
  const pior = estatisticas.pior;
  if (!esconderLigado()) {
    lista.push(cartao("Melhor", melhor ? montante(melhor.valor) : "—", melhor ? melhor.nome : null));
    lista.push(cartao("Pior", pior ? montante(pior.valor) : "—", pior ? pior.nome : null));
  } else {
    lista.push(cartao("Melhor", melhor ? melhor.nome : "—"));
    lista.push(cartao("Pior", pior ? pior.nome : "—"));
  }
  return cartoes(lista);
}

function tabelaRealizado(linhas) {
  if (!linhas.length) return vazio();
  const esconder = esconderLigado();
  const cabeca = h("tr");
  ["Símbolo", "Fonte", "Vendas", "Ganhos", "Acerto", esconder ? "" : "Realizado", "Estado"].filter(Boolean).forEach((titulo) => {
    cabeca.append(h("th", { text: titulo }));
  });
  const corpo = h("tbody");
  linhas.forEach((linha) => {
    const acerto = linha.vendas ? linha.ganhos / linha.vendas : null;
    const tr = h("tr");
    const nome = linha.rotulo || linha.nome;
    tr.append(h("td", { text: nome ? nome + " (" + linha.simbolo + ")" : linha.simbolo }));
    tr.append(h("td", { text: linha.nome_fonte || linha.fonte || "" }));
    tr.append(h("td", { class: "num", text: String(linha.vendas) }));
    tr.append(h("td", { class: "num", text: String(linha.ganhos) }));
    tr.append(h("td", { class: "num", text: fmtPct(acerto) }));
    if (!esconder) tr.append(h("td", { class: "num", text: montante(linha.realizado_eur) }));
    tr.append(h("td", { text: linha.ainda_aberta ? "Ainda aberta" : "Fechada" }));
    corpo.append(tr);
  });
  return h("div", { class: "tabela-wrap" }, h("table", {}, h("thead", {}, cabeca), corpo));
}

