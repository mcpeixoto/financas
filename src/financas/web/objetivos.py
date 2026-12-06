"""Páginas Objetivos e Património (blocos novos)."""
from __future__ import annotations

from datetime import date
from decimal import Decimal

from financas import config, credito, mensal
from financas.web.casa import _detetado, _patrimonio_liquido, perfil_guardado

# Classe de ativo → quanto tempo leva a ter o dinheiro na conta.
LIQUIDEZ = {"cash": "Já", "ações/etfs": "Em dias", "bitcoin": "Em dias", "dívida pública": "Resgatável"}
ORDEM_LIQUIDEZ = ["Já", "Em dias", "Resgatável", "Outros"]


def _api():
    from financas.web import api

    return api


def _eur(valor, esconder: bool):
    return None if valor is None or esconder else float(valor)


def _meses_ate(data_texto: str | None, hoje: date) -> int | None:
    if not data_texto:
        return None
    try:
        alvo = date.fromisoformat(str(data_texto)[:10])
    except ValueError:
        return None
    return max(0, (alvo.year - hoje.year) * 12 + alvo.month - hoje.month)


def _entrada_para(preco: float, detetado: dict) -> float | None:
    """Entrada e custos que o banco pede para uma casa deste preço, com o perfil guardado."""
    p = perfil_guardado()
    rendimento = p["rendimento_mensal"] or detetado["rendimento_mensal"]
    if not p["idade"] or not rendimento:
        return None
    regras = credito.carregar_regras()
    perfil = credito.Perfil(
        idade=int(p["idade"]),
        rendimento_mensal=float(rendimento),
        outras_prestacoes=float(p["outras_prestacoes"] or 0),
        taxa_anual=float(p["taxa_anual"]),
        prazo_anos=int(p["prazo_anos"]) if p["prazo_anos"] else None,
        primeira_habitacao=bool(p["primeira_habitacao"]),
        usar_beneficios_jovem=bool(p["usar_beneficios_jovem"]),
        usar_garantia_publica=bool(p["usar_garantia_publica"]),
        tipo_taxa=str(p.get("tipo_taxa") or "variavel"),
    )
    prazo = credito.prazo_maximo(perfil.idade, regras) if not perfil.prazo_anos else perfil.prazo_anos
    taxa_stress = perfil.taxa_anual + credito.choque(regras, prazo, perfil.tipo_taxa) / 100
    prest_max = max(0.0, regras.dsti_max * perfil.rendimento_mensal - perfil.outras_prestacoes)
    emprestimo = min(credito.capital_para_prestacao(prest_max, taxa_stress, prazo), credito.ltv_efetivo(preco, perfil, regras) * preco)
    return preco - emprestimo + credito.custos_compra(preco, emprestimo, perfil, regras)["total"]


def objetivos(db, params: dict, hoje: date | None = None) -> dict:
    """O dinheiro disponível enche os objetivos por ordem: reserva de emergência, casa, os teus."""
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    cfg = config.section("objetivos")
    detetado = _detetado(db, hoje)
    cash, _investido = _patrimonio_liquido(db)
    poupanca = float(detetado["poupanca_mensal"] or 0)
    gastos = float(detetado["gastos_mensais"] or 0)

    reserva_meses = float(cfg.get("reserva_meses", perfil_guardado()["meses_reserva"] or 6))
    lista = [{"nome": "Reserva de emergência", "tipo": "reserva", "alvo": reserva_meses * gastos, "data": None,
              "nota": f"{reserva_meses:g} meses de gastos"}]
    preco_alvo = perfil_guardado().get("preco_alvo")
    if preco_alvo:
        entrada = _entrada_para(float(preco_alvo), detetado)
        if entrada is not None:
            lista.append({"nome": "Entrada da casa", "tipo": "casa", "alvo": max(0.0, entrada), "data": cfg.get("data_casa"),
                          "nota": "entrada e custos para uma casa de " + ("•••" if esconder else f"{float(preco_alvo):,.0f} €".replace(",", " "))})
    for item in cfg.get("lista") or []:
        if item.get("nome") and item.get("valor"):
            lista.append({"nome": str(item["nome"]), "tipo": "livre", "alvo": float(item["valor"]), "data": item.get("data"), "nota": ""})

    resto = cash
    saida = []
    acumulado_falta = 0.0
    for objetivo in lista:
        alvo = objetivo["alvo"]
        atribuido = min(resto, alvo)
        resto -= atribuido
        falta = alvo - atribuido
        acumulado_falta += falta
        meses_ritmo = None if falta <= 0 else (int(-(-acumulado_falta // poupanca)) if poupanca > 0 else None)
        meses_data = _meses_ate(objetivo["data"], hoje)
        precisa_mes = None if meses_data is None or falta <= 0 else falta / max(meses_data, 1)
        saida.append(
            {
                "nome": objetivo["nome"],
                "tipo": objetivo["tipo"],
                "nota": objetivo["nota"],
                "alvo": _eur(alvo, esconder),
                "atribuido": _eur(atribuido, esconder),
                "falta": _eur(falta, esconder),
                "progresso": atribuido / alvo if alvo else 1.0,
                "meses": 0 if falta <= 0 else meses_ritmo,
                "data": objetivo["data"],
                "precisa_por_mes": _eur(precisa_mes, esconder),
                "chega_a_tempo": None if precisa_mes is None else precisa_mes <= poupanca,
            }
        )
    return {
        "esconder": esconder,
        "disponivel": _eur(cash, esconder),
        "sobra": _eur(resto, esconder),
        "poupanca_mensal": _eur(poupanca, esconder),
        "meses_dados": detetado["meses"],
        "objetivos": saida,
    }


def gravar_objetivo(db, params: dict) -> dict:
    """Acrescenta, altera ou apaga (valor vazio) um objetivo livre; ou muda os meses de reserva."""
    cfg = config.load()
    atual = dict(cfg.get("objetivos") or {})
    if "reserva_meses" in params:
        meses = float(params["reserva_meses"])
        if not 0 <= meses <= 36:
            raise ValueError("meses de reserva fora do intervalo")
        atual["reserva_meses"] = meses
    if "nome" in params:
        nome = str(params.get("nome") or "").strip()
        if not nome or len(nome) > 60:
            raise ValueError("nome inválido")
        lista = [item for item in atual.get("lista") or [] if item.get("nome") != nome]
        valor = params.get("valor")
        if valor not in (None, "", 0, "0"):
            numero = float(valor)
            if not 0 < numero <= 10_000_000:
                raise ValueError("valor fora do intervalo")
            data = params.get("data") or None
            if data:
                date.fromisoformat(str(data)[:10])
            lista.append({"nome": nome, "valor": round(numero, 2), "data": data})
        atual["lista"] = lista
    cfg["objetivos"] = atual
    config.save(cfg)
    return {"ok": True}


def patrimonio(db, params: dict, hoje: date | None = None) -> dict:
    """O resumo de património mais liquidez, variação mensal decomposta e concentração."""
    api = _api()
    hoje = hoje or date.today()
    esconder = api._esconder(params)
    dados = api.resumo(db, params)
    from financas.analise import alocacao

    por_tempo: dict[str, Decimal] = {}
    for nome, valor in alocacao(db).items():
        chave = LIQUIDEZ.get(nome.casefold(), "Outros")
        por_tempo[chave] = por_tempo.get(chave, Decimal(0)) + Decimal(valor)
    total = sum(por_tempo.values(), start=Decimal(0))
    dados["liquidez"] = [
        {"nome": nome, "valor": _eur(por_tempo[nome], esconder), "peso": api._razao(por_tempo[nome], total)}
        for nome in ORDEM_LIQUIDEZ
        if por_tempo.get(nome)
    ]

    meses = [m for m in mensal.resumo_mensal(db, hoje) if m.patrimonio is not None]
    variacoes = []
    for anterior, atual in zip(meses, meses[1:]):
        delta = atual.patrimonio - anterior.patrimonio
        variacoes.append(
            {
                "mes": atual.mes,
                "parcial": atual.parcial,
                "delta": _eur(delta, esconder),
                "poupanca": _eur(atual.poupado, esconder),
                "valorizacao": _eur(delta - atual.poupado, esconder),
                "delta_pct": float(delta / anterior.patrimonio) if anterior.patrimonio else None,
            }
        )
    dados["variacoes"] = variacoes

    try:
        posicoes = sorted(api._posicoes().posicoes_atuais(db), key=lambda p: -p.valor_eur)
    except Exception:
        posicoes = []
    dados["concentracao"] = [
        {"nome": p.nome or p.simbolo, "fonte": p.fonte, "valor": _eur(p.valor_eur, esconder), "peso": api._razao(p.valor_eur, total)}
        for p in posicoes[:8]
    ]
    return dados


def definicoes(db, params: dict) -> dict:
    """O que a página Definições mostra: grupos, regras de crédito e onde estão os dados."""
    from importlib.metadata import PackageNotFoundError, version

    from financas.categorias import carregar_grupos

    por_grupo: dict[str, list[str]] = {}
    for categoria, grupo in carregar_grupos().items():
        por_grupo.setdefault(grupo, []).append(categoria)
    regras = credito.carregar_regras()
    try:
        versao = version("financas")
    except PackageNotFoundError:
        versao = "?"
    return {
        "pasta": str(config.DATA),
        "demo": config.DATA.name.startswith("financas-demo-"),
        "versao": versao,
        "grupos": [{"grupo": g, "categorias": sorted(c)} for g, c in sorted(por_grupo.items())],
        "credito": {"validade": regras.validade, "fontes": regras.fontes, "dsti_max": regras.dsti_max, "ltv_max": regras.ltv_max},
    }
