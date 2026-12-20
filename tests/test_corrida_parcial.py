"""Uma corrida que só consulta parte das fontes não pode parecer uma perda."""
from __future__ import annotations

from datetime import date, datetime
from decimal import Decimal

import pytest

from financas import config, store
from financas.dashboard.dados import estados_por_fonte, levar_para_a_frente, variacao_patrimonio
from financas.web import api


@pytest.fixture()
def db(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(config, "CONFIG_FILE", tmp_path / "config.json")
    con = store.connect(tmp_path / "financas.db")
    con.execute("CREATE TABLE IF NOT EXISTS run_status(run_id INT, source TEXT, status TEXT, warnings TEXT)")
    corridas = [
        (datetime(2026, 12, 2, 10), {"santander": "8000", "revolut": "1000", "aforro": "1000"}, {}),
        (datetime(2026, 12, 7, 9), {"revolut": "100"}, {"santander": "erro: sem resposta"}),
    ]
    for quando, saldos, erros in corridas:
        run = store.new_run(con, at=quando)
        for fonte, valor in saldos.items():
            con.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, fonte, "c", "EUR", valor, "cash", valor))
            con.execute("INSERT INTO run_status VALUES(?,?,?,?)", (run, fonte, "ok", ""))
        for fonte, erro in erros.items():
            con.execute("INSERT INTO run_status VALUES(?,?,?,?)", (run, fonte, erro, ""))
    con.commit()
    yield con
    con.close()


def test_variacao_usa_o_ultimo_valor_das_fontes_em_falta(db):
    dados = api.resumo(db, {})
    assert dados["patrimonio"] == pytest.approx(9100)
    assert dados["variacao"]["anterior"] == pytest.approx(10000)
    assert dados["variacao"]["delta_anterior_pct"] == pytest.approx(-0.09)  # e não -90%


def test_fontes_ok_conta_a_ultima_consulta_de_cada_uma(db):
    assert [(f, e) for f, e, _ in estados_por_fonte(db)] == [
        ("aforro", "ok"), ("revolut", "ok"), ("santander", "erro: sem resposta"),
    ]
    dados = api.resumo(db, {})
    assert dados["n_fontes_ok"] == 2
    assert dados["desatualizadas"] == ["santander"]  # o aforro não foi consultado, não falhou


def test_fonte_ligada_a_meio_continua_a_nao_parecer_ganho():
    serie = [
        (date(2026, 1, 1), {"a": Decimal(100)}, Decimal(100)),
        (date(2026, 2, 1), {"b": Decimal(50)}, Decimal(50)),
    ]
    cheia = levar_para_a_frente(serie)
    assert cheia[0][1] == {"a": Decimal(100)}
    assert cheia[1][2] == Decimal(150)
    assert variacao_patrimonio(cheia).delta_anterior == 0
