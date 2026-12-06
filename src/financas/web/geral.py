"""Visão geral: o essencial de todas as páginas numa só resposta."""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from financas.analise import gastos_por_categoria, subscricoes


def _api():
    from financas.web import api

    return api


def _primeiro_do_mes(dia: date, recuar: int = 0) -> date:
    ano, mes = dia.year, dia.month - recuar
    while mes <= 0:
        mes += 12
        ano -= 1
    return date(ano, mes, 1)


def _fim_do_mes(inicio: date) -> date:
    seguinte = _primeiro_do_mes(date(inicio.year, inicio.month, 28), -1)
    return date.fromordinal(seguinte.toordinal() - 1)


def _depositos_investimento(db, inicio: date, fim: date) -> dict[str, Decimal]:
    """Depósitos líquidos em plataformas de investimento, por mês (AAAA-MM)."""
    linhas = db.execute(
        "SELECT booked, amount_eur FROM cashflows WHERE kind = 'deposito' AND booked BETWEEN ? AND ?",
        (inicio.isoformat(), fim.isoformat()),
    ).fetchall()
    por_mes: dict[str, Decimal] = {}
    for booked, montante in linhas:
        chave = str(booked)[:7]
        por_mes[chave] = por_mes.get(chave, Decimal(0)) + Decimal(str(montante or 0))
    return por_mes


def _media(valores: list[Decimal]) -> Decimal | None:
    return sum(valores, start=Decimal(0)) / len(valores) if valores else None


def _variacao(atual: Decimal, referencia: Decimal | None) -> float | None:
    if referencia is None or referencia == 0:
        return None
    return float((atual - referencia) / abs(referencia))


def _meses(db, hoje: date, esconder: bool) -> dict:
    api = _api()
    inicio = _primeiro_do_mes(hoje, 12)
    meses = api._receitas_gastos_decimal(db, inicio, hoje)
    depositos = _depositos_investimento(db, inicio, hoje)
    completos = [linha for linha in meses if linha[0] < f"{hoje.year:04d}-{hoje.month:02d}"]
    com_dados = [linha for linha in completos if linha[1] or linha[2]]
    if not com_dados:
        return {"mes": None, "serie": []}
    chave, receitas, gastos = com_dados[-1]
    anteriores = com_dados[-4:-1]
    poupado = receitas - gastos
    investido = depositos.get(chave, Decimal(0))
    media_r = _media([linha[1] for linha in anteriores])
    media_g = _media([linha[2] for linha in anteriores])
    serie = com_dados[-6:]
    base = max((max(r, g) for _c, r, g in serie), default=Decimal(0)) or None

    def euros(valor):
        return None if esconder else float(valor)

    def indice(valor):
        if base is None:
            return 0.0
        return float(valor / base * 100)

    return {
        "mes": chave,
        "receitas": euros(receitas),
        "gastos": euros(gastos),
        "poupado": euros(poupado),
        "investido": euros(investido),
        "taxa_poupanca": float(poupado / receitas) if receitas else None,
        "receitas_vs_media": _variacao(receitas, media_r),
        "gastos_vs_media": _variacao(gastos, media_g),
        "serie": [
            {
                "mes": c,
                "receitas": indice(r) if esconder else float(r),
                "gastos": indice(g) if esconder else float(g),
                "poupado": indice(r - g) if esconder else float(r - g),
                "investido": indice(depositos.get(c, Decimal(0))) if esconder else float(depositos.get(c, Decimal(0))),
            }
            for c, r, g in serie
        ],
    }


def _categorias(db, mes: str | None, esconder: bool, maximo: int = 7) -> list[dict]:
    if not mes:
        return []
    api = _api()
    inicio = date(int(mes[:4]), int(mes[5:7]), 1)
    mapa = gastos_por_categoria(db, inicio, _fim_do_mes(inicio))
    itens = sorted(((nome, Decimal(valor)) for nome, valor in mapa.items() if valor), key=lambda par: -par[1])
    outros = [par for par in itens if par[0].casefold() == "outros"]
    itens = [par for par in itens if par[0].casefold() != "outros"]
    if len(itens) > maximo:
        resto = sum((valor for _n, valor in itens[maximo:]), start=Decimal(0))
        itens = itens[:maximo]
        outros = [("Outros", resto + sum((v for _n, v in outros), start=Decimal(0)))]
    itens += outros
    total = sum((valor for _n, valor in itens), start=Decimal(0))
    return [
        {
            "nome": nome,
            "valor": None if esconder else float(valor),
            "peso": api._razao(valor, total),
            "cor": api._cor(nome),
        }
        for nome, valor in itens
    ]


def _subscricoes(db, hoje: date, esconder: bool, maximo: int = 5) -> dict:
    api = _api()
    lista = sorted(subscricoes(db, hoje), key=lambda item: -item.custo_anual)
    total = sum((item.custo_anual for item in lista), start=Decimal(0))
    return {
        "n": len(lista),
        "mensal": None if esconder else float(total / 12),
        "itens": [
            {
                "nome": item.nome,
                "periodicidade": item.periodicidade,
                "mensal": None if esconder else float(item.custo_anual / 12),
                "peso": api._razao(item.custo_anual, total),
            }
            for item in lista[:maximo]
        ],
    }


def _total_investimentos(db, params: dict) -> dict | None:
    try:
        linhas = _api().investimentos(db, params)["linhas"]
    except Exception:
        return None
    total = next((linha for linha in linhas if linha["fonte"] in (None, "total") or linha["nome"] == "Total"), None)
    if total is None:
        return None
    return {"xirr": total["xirr"], "xirr_indice": total["xirr_indice"], "etiqueta": total["etiqueta"]}


def geral(db, params: dict, hoje: date | None = None) -> dict:
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    resumo = api.resumo(db, params)
    serie = resumo["serie"]
    totais = [
        sum(float(serie_fonte["valores"][i] or 0) for serie_fonte in serie["series"])
        for i in range(len(serie["datas"]))
    ]
    liquidez = next((classe for classe in resumo["alocacao"] if classe["nome"].casefold() == "cash"), None)
    meses = _meses(db, hoje, esconder)
    return {
        "esconder": esconder,
        "dia": resumo["dia"],
        "patrimonio": resumo["patrimonio"],
        "patrimonio_indice": resumo["patrimonio_indice"],
        "variacao": resumo["variacao"],
        "n_fontes": len(resumo["fontes"]),
        "n_fontes_ok": resumo["n_fontes_ok"],
        "desatualizadas": resumo["desatualizadas"],
        "liquidez": {
            "valor": None if esconder or liquidez is None else liquidez["valor"],
            "peso": liquidez["peso"] if liquidez else None,
        },
        "curva": {"datas": serie["datas"], "valores": totais, "unidade": serie["unidade"]},
        "alocacao": resumo["alocacao"],
        "investimentos": _total_investimentos(db, params),
        "mes": meses,
        "categorias": _categorias(db, meses.get("mes"), esconder),
        "subscricoes": _subscricoes(db, hoje, esconder),
        "avisos": [aviso for aviso in resumo["avisos"] if aviso["estado"] != "ok" or aviso["texto"]],
    }
