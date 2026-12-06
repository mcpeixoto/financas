"""Páginas Orçamentos e Subscrições."""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from financas import config, planeamento


def _api():
    from financas.web import api

    return api


def _eur(valor, esconder: bool):
    return None if valor is None or esconder else float(valor)


def orcamentos(db, params: dict, hoje: date | None = None) -> dict:
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    limites = {str(k): float(v) for k, v in config.section("orcamentos").items() if v}
    lista = planeamento.orcamentos(db, hoje, limites)
    sugestoes = planeamento.sugestoes(db, hoje)
    total_limite = sum((o.limite for o in lista), start=Decimal(0))
    total_gasto = sum((o.gasto for o in lista), start=Decimal(0))
    return {
        "esconder": esconder,
        "mes": f"{hoje.year:04d}-{hoje.month:02d}",
        "dia": hoje.day,
        "dias_mes": (date(hoje.year + (hoje.month == 12), hoje.month % 12 + 1, 1) - date(hoje.year, hoje.month, 1)).days,
        "total": {"limite": _eur(total_limite, esconder), "gasto": _eur(total_gasto, esconder), "usado": float(total_gasto / total_limite) if total_limite else None},
        "orcamentos": [
            {
                "nome": o.nome,
                "grupo": o.e_grupo,
                "cor": api._cor(o.nome),
                "limite": _eur(o.limite, esconder),
                "gasto": _eur(o.gasto, esconder),
                "projecao": _eur(o.projecao, esconder),
                "usado": float(o.usado),
                "projecao_usado": float(o.projecao / o.limite) if o.limite else None,
                "estado": o.estado,
                "cumpridos": o.meses_cumpridos,
                "historico": [
                    {"mes": mes, "gasto": _eur(gasto, esconder), "usado": float(gasto / o.limite) if o.limite else None}
                    for mes, gasto in o.historico
                ],
            }
            for o in lista
        ],
        "sugestoes": {
            tipo: [{"nome": nome, "media": _eur(valor, esconder), "tem": nome in limites} for nome, valor in itens.items()]
            for tipo, itens in sugestoes.items()
        },
    }


def gravar_orcamento(db, params: dict) -> dict:
    """Define ou apaga (limite vazio ou 0) o orçamento mensal de uma categoria ou grupo."""
    nome = str(params.get("nome") or "").strip()
    if not nome or len(nome) > 80:
        raise ValueError("nome inválido")
    limite = params.get("limite")
    cfg = config.load()
    atuais = dict(cfg.get("orcamentos") or {})
    if limite in (None, "", 0, "0"):
        atuais.pop(nome, None)
    else:
        valor = float(limite)
        if not 0 < valor <= 1_000_000:
            raise ValueError("limite fora do intervalo")
        atuais[nome] = round(valor, 2)
    cfg["orcamentos"] = atuais
    config.save(cfg)
    return {"ok": True, "orcamentos": atuais}


def subscricoes(db, params: dict, hoje: date | None = None) -> dict:
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    lista = planeamento.subscricoes_detalhe(db, hoje)
    ativas = [s for s in lista if s.ativa]
    total = sum((s.custo_anual for s in ativas), start=Decimal(0))
    return {
        "esconder": esconder,
        "n_ativas": len(ativas),
        "anual": _eur(total, esconder),
        "mensal": _eur(total / 12, esconder),
        "itens": [
            {
                "nome": s.nome,
                "categoria": s.categoria,
                "cor": api._cor(s.categoria),
                "periodicidade": s.periodicidade,
                "valor": _eur(s.valor_atual, esconder),
                "anual": _eur(s.custo_anual, esconder),
                "peso": api._razao(s.custo_anual, total) if s.ativa else None,
                "variacao": None if s.variacao is None else float(s.variacao),
                "ultima": s.ultima.isoformat(),
                "proxima": s.proxima.isoformat(),
                "dias_ate": (s.proxima - hoje).days,
                "cobrancas": s.n_cobrancas,
                "ativa": s.ativa,
            }
            for s in lista
        ],
    }
