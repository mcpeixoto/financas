"""Página Casa: que crédito habitação consigo hoje."""
from __future__ import annotations

from dataclasses import asdict, replace
from datetime import date
from decimal import Decimal

from financas import config, credito, mensal

# Valores por omissão do perfil (genéricos). Os pessoais ficam em data/config.json → "credito".
OMISSAO = {
    "idade": None,
    "rendimento_mensal": None,  # None = detetado dos movimentos
    "outras_prestacoes": 0.0,
    "taxa_anual": 0.035,
    "prazo_anos": None,
    "primeira_habitacao": True,
    "usar_beneficios_jovem": True,
    "usar_garantia_publica": True,
    "meses_reserva": 6,  # fundo de emergência que não entra na entrada
    "fracao_investimentos": 0.0,  # parte dos investimentos que aceito vender para a entrada
    "preco_alvo": None,
    "tipo_taxa": "variavel",  # variavel, mista ou fixa
}

CAMPOS_NUMERICOS = {"idade", "rendimento_mensal", "outras_prestacoes", "taxa_anual", "prazo_anos", "meses_reserva", "fracao_investimentos", "preco_alvo"}
CAMPOS_BOOL = {"primeira_habitacao", "usar_beneficios_jovem", "usar_garantia_publica"}


def _api():
    from financas.web import api

    return api


def perfil_guardado() -> dict:
    guardado = config.section("credito")
    return {chave: guardado.get(chave, valor) for chave, valor in OMISSAO.items()}


def _detetado(db, hoje: date) -> dict:
    """Médias dos meses completos: rendimento, gastos e poupança."""
    meses = [m for m in mensal.resumo_mensal(db, hoje) if not m.parcial and (m.receitas or m.gastos)]
    if not meses:
        return {"meses": 0, "rendimento_mensal": None, "gastos_mensais": None, "poupanca_mensal": None, "desde": None}
    n = Decimal(len(meses))
    receitas = sum((m.receitas for m in meses), start=Decimal(0)) / n
    gastos = sum((m.gastos for m in meses), start=Decimal(0)) / n
    return {
        "meses": len(meses),
        "desde": meses[0].mes,
        "rendimento_mensal": float(receitas),
        "gastos_mensais": float(gastos),
        "poupanca_mensal": float(receitas - gastos),
    }


def _patrimonio_liquido(db) -> tuple[float, float]:
    """(dinheiro em contas e cash de corretoras, investimentos) a partir da alocação atual."""
    from financas.analise import alocacao

    cash = 0.0
    investido = 0.0
    for nome, valor in alocacao(db).items():
        if nome.casefold() == "cash":
            cash += float(valor)
        else:
            investido += float(valor)
    return cash, investido


def _numero(valor):
    if valor is None or valor == "":
        return None
    return float(valor)


def _capacidade_json(cap: credito.Capacidade, esconder: bool) -> dict:
    euros = ("prestacao_max", "emprestimo_max_dsti", "preco_max", "emprestimo", "entrada_necessaria", "prestacao_real")
    dados = asdict(cap)
    for chave in euros:
        if esconder:
            dados[chave] = None
    dados["custos"] = None if esconder else cap.custos
    return dados


def casa(db, params: dict, hoje: date | None = None) -> dict:
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    regras = credito.carregar_regras()
    p = perfil_guardado()
    detetado = _detetado(db, hoje)
    cash, investido = _patrimonio_liquido(db)

    idade = _numero(p["idade"])
    rendimento = _numero(p["rendimento_mensal"]) or detetado["rendimento_mensal"]
    reserva = float(p["meses_reserva"] or 0) * float(detetado["gastos_mensais"] or 0)
    usados = investido * float(p["fracao_investimentos"] or 0)
    entrada = max(0.0, cash - reserva) + usados

    base = {
        "esconder": esconder,
        "regras": {
            "validade": regras.validade,
            "dsti_max": regras.dsti_max,
            "choque_pp": regras.choque_pp,
            "ltv_max": regras.ltv_max,
            "prazo_max_anos": regras.prazo_max_anos,
            "jovem_idade_max": regras.jovem_idade_max,
            "jovem_isencao_total_ate": regras.jovem_isencao_total_ate,
            "jovem_garantia_preco_max": regras.jovem_garantia_preco_max,
            "fontes": regras.fontes,
        },
        "perfil": dict(p, rendimento_origem="config" if _numero(p["rendimento_mensal"]) else "detetado"),
        "detetado": {k: (None if esconder and k not in ("meses", "desde") else v) for k, v in detetado.items()},
        "entrada": {
            "cash": None if esconder else cash,
            "reserva": None if esconder else reserva,
            "investimentos": None if esconder else investido,
            "investimentos_usados": None if esconder else usados,
            "total": None if esconder else entrada,
        },
    }
    if esconder:
        base["perfil"]["rendimento_mensal"] = None
        base["perfil"]["outras_prestacoes"] = None
        base["perfil"]["preco_alvo"] = None
    if idade is None or not rendimento:
        base["falta"] = "idade" if idade is None else "rendimento"
        return base

    perfil = credito.Perfil(
        idade=int(idade),
        rendimento_mensal=float(rendimento),
        outras_prestacoes=float(p["outras_prestacoes"] or 0),
        taxa_anual=float(p["taxa_anual"]),
        prazo_anos=int(p["prazo_anos"]) if p["prazo_anos"] else None,
        primeira_habitacao=bool(p["primeira_habitacao"]),
        usar_beneficios_jovem=bool(p["usar_beneficios_jovem"]),
        usar_garantia_publica=bool(p["usar_garantia_publica"]),
        entrada_disponivel=entrada,
        tipo_taxa=str(p["tipo_taxa"] or "variavel"),
    )
    cap = credito.capacidade(perfil, regras)
    sem_jovem = credito.capacidade(replace(perfil, usar_beneficios_jovem=False, usar_garantia_publica=False), regras)
    sem_garantia = credito.capacidade(replace(perfil, usar_garantia_publica=False), regras)
    taxa = perfil.taxa_anual
    prazo_max = credito.prazo_maximo(perfil.idade, regras)
    prazos = sorted({min(prazo_max, anos) for anos in (25, 30, 35, 40)})
    taxas = [round(max(0.0, taxa + delta), 4) for delta in (-0.01, -0.005, 0.0, 0.01, 0.02)]

    preco = _numero(params.get("preco")) or cap.preco_max
    entrada_sim = _numero(params.get("entrada"))
    if entrada_sim is None:
        entrada_sim = max(0.0, preco - cap.emprestimo) if preco == cap.preco_max else max(0.0, preco * (1 - credito.ltv_efetivo(preco, perfil, regras)))
    prazo_sim = int(_numero(params.get("prazo")) or cap.prazo_anos or prazo_max)
    taxa_sim = _numero(params.get("taxa"))
    taxa_sim = taxa if taxa_sim is None else taxa_sim
    sim = credito.simular(preco, entrada_sim, prazo_sim, taxa_sim, perfil, regras)

    alvo = _numero(params.get("alvo")) or _numero(p["preco_alvo"])
    meses_alvo = None
    if alvo:
        meses_alvo = credito.meses_ate(alvo, perfil, regras, float(detetado["poupanca_mensal"] or 0))

    def eur(valor):
        return None if esconder else valor

    sim_json = asdict(sim)
    if esconder:
        for chave in ("preco", "emprestimo", "entrada", "prestacao", "juros_totais", "mtic"):
            sim_json[chave] = None
        sim_json["custos"] = None
        sim_json["divida_por_ano"] = [d / sim.emprestimo * 100 if sim.emprestimo else 0 for d in sim.divida_por_ano]
        sim_json["stress"] = [dict(s, prestacao=None) for s in sim.stress]

    base.update(
        {
            "jovem": credito.e_jovem(perfil, regras),
            "prazo_max": prazo_max,
            "capacidade": _capacidade_json(cap, esconder),
            "comparar": {
                "sem_beneficios_jovem": eur(sem_jovem.preco_max),
                "sem_garantia_publica": eur(sem_garantia.preco_max),
                "com_tudo": eur(cap.preco_max),
            },
            "sensibilidade": {
                "prazos": prazos,
                "linhas": [
                    {"taxa": linha["taxa"], "precos": [eur(v) for v in linha["precos"]]}
                    for linha in credito.sensibilidade(perfil, regras, taxas, prazos)
                ],
            },
            "simulacao": sim_json,
            "alvo": {"preco": eur(alvo), "meses": meses_alvo} if alvo else None,
        }
    )
    return base


def gravar_credito(db, params: dict) -> dict:
    """Grava o perfil de crédito em data/config.json → credito. Só aceita os campos conhecidos."""
    valores = {}
    for chave, valor in params.items():
        if chave in CAMPOS_NUMERICOS:
            if valor in (None, ""):
                valores[chave] = None
                continue
            numero = float(valor)
            if numero < 0 or numero > 10_000_000:
                raise ValueError(f"valor fora do intervalo: {chave}")
            valores[chave] = int(numero) if chave in {"idade", "prazo_anos", "meses_reserva"} else numero
        elif chave == "tipo_taxa":
            if valor not in ("variavel", "mista", "fixa"):
                raise ValueError("tipo de taxa inválido")
            valores[chave] = valor
        elif chave in CAMPOS_BOOL:
            valores[chave] = bool(valor)
    if not valores:
        raise ValueError("nada para gravar")
    config.update_section("credito", valores)
    return {"ok": True, "gravado": sorted(valores)}
