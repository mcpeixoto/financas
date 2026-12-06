"""Visão geral: junta património, último mês fechado, categorias e subscrições."""
from __future__ import annotations

import json
from datetime import date

from test_web_esconder import GASTO, RECEITA, SUBSCRICAO, _numeros, _proibidos, _semear

from financas.web import api
from financas.web.geral import geral

HOJE = date(2026, 12, 6)


def test_geral_resume_o_ultimo_mes_fechado(tmp_path, monkeypatch):
    db = _semear(tmp_path, monkeypatch)
    dados = json.loads(json.dumps(geral(db, {}, hoje=HOJE)))

    assert dados["esconder"] is False
    assert dados["patrimonio"] is not None
    mes = dados["mes"]
    assert mes["mes"] == "2026-11"
    assert mes["receitas"] == float(RECEITA)
    gastos = float(abs(GASTO) + abs(SUBSCRICAO))
    assert mes["gastos"] == gastos
    assert mes["poupado"] == round(float(RECEITA) - gastos, 2)
    assert 0 < mes["taxa_poupanca"] < 1
    assert [linha["mes"] for linha in mes["serie"]][-1] == "2026-11"

    pesos = [item["peso"] for item in dados["categorias"]]
    assert abs(sum(pesos) - 1) < 1e-9
    assert all(item["cor"].startswith("#") for item in dados["categorias"])
    assert dados["subscricoes"]["n"] >= 1
    assert dados["curva"]["datas"] == ["2026-10-01", "2026-11-01"]


def test_geral_escondido_nao_tem_euros(tmp_path, monkeypatch):
    db = _semear(tmp_path, monkeypatch)
    dados = json.loads(json.dumps(geral(db, {"esconder": "1"}, hoje=HOJE)))

    assert dados["esconder"] is True
    assert dados["patrimonio"] is None
    assert dados["mes"]["receitas"] is None
    assert dados["mes"]["taxa_poupanca"] is not None
    vistos = {round(abs(numero), 2) for numero in _numeros(dados)}
    assert not (vistos & _proibidos()), sorted(vistos & _proibidos())


def test_geral_sem_movimentos_nao_rebenta(tmp_path, monkeypatch):
    db = _semear(tmp_path, monkeypatch)
    db.execute("DELETE FROM transactions")
    dados = geral(db, {}, hoje=HOJE)
    assert dados["mes"] == {"mes": None, "serie": []}
    assert dados["categorias"] == []


def test_geral_esta_nas_rotas_da_api():
    assert api.GET["geral"] is api.geral
