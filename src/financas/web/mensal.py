"""Páginas Mês a mês e Fluxo."""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from financas import mensal


def _api():
    from financas.web import api

    return api


def _eur(valor, esconder: bool):
    if valor is None or esconder:
        return None
    return float(valor)


def _indice(valor, base: Decimal | None):
    if valor is None or not base:
        return None
    return float(Decimal(valor) / base * 100)


def _categorias(itens: dict[str, Decimal], esconder: bool) -> list[dict]:
    api = _api()
    total = sum(itens.values(), start=Decimal(0))
    return [
        {"nome": nome, "valor": _eur(valor, esconder), "peso": api._razao(valor, total), "cor": api._cor(nome)}
        for nome, valor in itens.items()
    ]


def mes(db, params: dict, hoje: date | None = None) -> dict:
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    meses = mensal.resumo_mensal(db, hoje)
    base = max((max(m.receitas, m.gastos) for m in meses), default=Decimal(0)) or None
    completos = [m for m in meses if not m.parcial and (m.receitas or m.gastos)]
    escolhido = params.get("mes") or (completos[-1].mes if completos else (meses[-1].mes if meses else None))

    def linha(m: mensal.Mes) -> dict:
        return {
            "mes": m.mes,
            "parcial": m.parcial,
            "receitas": _eur(m.receitas, esconder),
            "gastos": _eur(m.gastos, esconder),
            "poupado": _eur(m.poupado, esconder),
            "investido": _eur(m.investido, esconder),
            "saldo_bancos": _eur(m.saldo_bancos, esconder),
            "saldo_estimado": m.saldo_estimado,
            "patrimonio": _eur(m.patrimonio, esconder),
            "taxa": None if m.taxa is None else float(m.taxa),
            "indice_receitas": _indice(m.receitas, base),
            "indice_gastos": _indice(m.gastos, base),
            "n_movimentos": m.n_movimentos,
        }

    def media(campo: str) -> Decimal | None:
        valores = [getattr(m, campo) for m in completos]
        return sum(valores, start=Decimal(0)) / len(valores) if valores else None

    receitas_total = sum((m.receitas for m in completos), start=Decimal(0))
    poupado_total = sum((m.poupado for m in completos), start=Decimal(0))
    com_taxa = [m for m in completos if m.taxa is not None]
    melhor = max(com_taxa, key=lambda m: m.taxa, default=None)
    pior = min(com_taxa, key=lambda m: m.taxa, default=None)
    categorias = mensal.gastos_por_categoria_mes(db, escolhido) if escolhido else {}
    escolhido_linha = next((m for m in meses if m.mes == escolhido), None)
    return {
        "esconder": esconder,
        "meses": [linha(m) for m in meses],
        "n_completos": len(completos),
        "medias": {
            "receitas": _eur(media("receitas"), esconder),
            "gastos": _eur(media("gastos"), esconder),
            "taxa": float(poupado_total / receitas_total) if receitas_total else None,
        },
        "melhor": {"mes": melhor.mes, "taxa": float(melhor.taxa)} if melhor else None,
        "pior": {"mes": pior.mes, "taxa": float(pior.taxa)} if pior else None,
        "escolhido": escolhido,
        "cascata": {
            "mes": escolhido,
            "receitas": _eur(escolhido_linha.receitas, esconder) if escolhido_linha else None,
            "receitas_peso": 1.0 if escolhido_linha and escolhido_linha.receitas else None,
            "categorias": [
                dict(item, peso_receitas=api._razao(categorias[item["nome"]], escolhido_linha.receitas) if escolhido_linha else None)
                for item in _categorias(categorias, esconder)
            ],
        },
    }


def fluxo(db, params: dict, hoje: date | None = None) -> dict:
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    periodo = api._texto(params, "periodo") or "mês passado"
    inicio, fim = api.resolver_periodo(periodo, hoje, api._data(api._texto(params, "inicio")), api._data(api._texto(params, "fim")))
    f = mensal.fluxo(db, inicio, fim)
    total_r = f.total_receitas
    total_g = f.total_gastos
    referencia = total_r or total_g or Decimal(1)
    maximo_dia = max(f.por_dia.values(), default=Decimal(0)) or None

    def parte(valor: Decimal) -> dict:
        return {"valor": _eur(valor, esconder), "peso": float(valor / referencia)}

    return {
        "esconder": esconder,
        "inicio": inicio.isoformat(),
        "fim": fim.isoformat(),
        "periodo": periodo,
        "total_receitas": _eur(total_r, esconder),
        "total_gastos": _eur(total_g, esconder),
        "saldo": _eur(total_r - total_g, esconder),
        "taxa": float((total_r - total_g) / total_r) if total_r else None,
        "receitas": [dict(item, **parte(f.receitas[item["nome"]])) for item in _categorias(f.receitas, esconder)],
        "gastos": [dict(item, **parte(f.gastos[item["nome"]])) for item in _categorias(f.gastos, esconder)],
        "dias": [
            {"dia": dia.isoformat(), "valor": _eur(valor, esconder), "indice": _indice(valor, maximo_dia)}
            for dia, valor in f.por_dia.items()
        ],
        "maiores": [
            {
                "dia": dia.isoformat(),
                "descricao": descricao,
                "categoria": categoria,
                "cor": api._cor(categoria),
                "valor": _eur(valor, esconder),
                "peso": api._razao(valor, total_g),
            }
            for dia, descricao, categoria, valor in f.maiores
        ],
        "fora_do_habitual": [
            {
                "dia": dia.isoformat(),
                "descricao": descricao,
                "categoria": categoria,
                "valor": _eur(valor, esconder),
                "vezes": float(vezes),
            }
            for dia, descricao, categoria, valor, vezes in f.fora_do_habitual
        ],
    }
