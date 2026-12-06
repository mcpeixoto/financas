"""Mês a mês e Fluxo: totais por mês, saldos reconstruídos e gastos fora do habitual."""
from __future__ import annotations

import json
from datetime import date, datetime
from decimal import Decimal

from financas import config, mensal, store
from financas.web.mensal import fluxo as fluxo_api
from financas.web.mensal import mes as mes_api

HOJE = date(2026, 12, 6)


def _db(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(config, "CONFIG_FILE", tmp_path / "config.json")
    db = store.connect(tmp_path / "financas.db")
    db.execute("CREATE TABLE IF NOT EXISTS run_status(run_id INT, source TEXT, status TEXT, warnings TEXT)")
    return db


def _tx(db, dia, montante, descricao, n=[0]):
    n[0] += 1
    db.execute(
        "INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)",
        ("santander", "conta", dia, str(montante), "EUR", descricao, f"m{n[0]}", 1),
    )


def _saldo(db, quando, valor):
    run = store.new_run(db, at=quando)
    db.execute(
        "INSERT INTO balances VALUES(?,?,?,?,?,?,?)",
        (run, "santander", "conta", "EUR", str(valor), "cash", str(valor)),
    )


def _semear(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    # Setembro e outubro: sem snapshots. Novembro: snapshot a 15/11 com 2000 €.
    _tx(db, "2026-09-01", "1000", "VENCIMENTO")
    _tx(db, "2026-09-10", "-200", "CONTINENTE")
    _tx(db, "2026-10-01", "1000", "VENCIMENTO")
    _tx(db, "2026-10-12", "-300", "CONTINENTE")
    _tx(db, "2026-11-01", "1000", "VENCIMENTO")
    _tx(db, "2026-11-05", "-110", "CONTINENTE")
    _saldo(db, datetime(2026, 11, 15, 9, 0), Decimal("2000"))
    _tx(db, "2026-11-20", "-50", "CONTINENTE")
    _saldo(db, datetime(2026, 11, 30, 9, 0), Decimal("1950"))
    db.execute("INSERT INTO cashflows VALUES(?,?,?,?,?,?)", ("ibkr", "2026-10-03", "400", "deposito", "", "d1"))
    db.commit()
    return db


def test_resumo_mensal_totais_e_saldos(tmp_path, monkeypatch):
    db = _semear(tmp_path, monkeypatch)
    meses = {m.mes: m for m in mensal.resumo_mensal(db, HOJE)}

    assert list(meses) == ["2026-09", "2026-10", "2026-11", "2026-12"]
    assert meses["2026-09"].receitas == Decimal("1000")
    assert meses["2026-09"].gastos == Decimal("200")
    assert meses["2026-09"].poupado == Decimal("800")
    assert meses["2026-09"].taxa == Decimal("0.8")
    assert meses["2026-10"].investido == Decimal("400")
    assert meses["2026-11"].gastos == Decimal("160")
    assert meses["2026-12"].parcial and meses["2026-12"].taxa is None

    # Novembro usa o último snapshot do mês.
    assert meses["2026-11"].saldo_bancos == Decimal("1950")
    assert meses["2026-11"].saldo_estimado is False
    # Outubro é reconstruído: 2000 no dia 15/11 menos o que entrou e saiu de 1/11 a 15/11.
    assert meses["2026-10"].saldo_bancos == Decimal("2000") - Decimal("890")
    assert meses["2026-10"].saldo_estimado is True
    assert meses["2026-09"].saldo_bancos == Decimal("1110") - Decimal("700")


def test_resumo_mensal_vazio(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    assert mensal.resumo_mensal(db, HOJE) == []


def test_fluxo_deteta_gasto_fora_do_habitual(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    for mes in range(4, 10):
        _tx(db, f"2026-{mes:02d}-10", "-40", "CONTINENTE")
    _tx(db, "2026-11-03", "1500", "VENCIMENTO")
    _tx(db, "2026-11-08", "-45", "CONTINENTE")
    _tx(db, "2026-11-09", "-400", "CONTINENTE")
    db.commit()

    f = mensal.fluxo(db, date(2026, 11, 1), date(2026, 11, 30))
    assert f.total_receitas == Decimal("1500")
    assert f.total_gastos == Decimal("445")
    assert f.por_dia[date(2026, 11, 9)] == Decimal("400")
    assert [item[3] for item in f.maiores][:2] == [Decimal("400"), Decimal("45")]
    assert len(f.fora_do_habitual) == 1
    dia, _descricao, _categoria, valor, vezes = f.fora_do_habitual[0]
    assert (dia, valor, vezes) == (date(2026, 11, 9), Decimal("400"), Decimal("10"))


def _numeros(dados):
    if isinstance(dados, bool) or dados is None:
        return []
    if isinstance(dados, (int, float)):
        return [float(dados)]
    if isinstance(dados, dict):
        return [n for v in dados.values() for n in _numeros(v)]
    if isinstance(dados, list):
        return [n for v in dados for n in _numeros(v)]
    return []


def test_paginas_escondidas_nao_levam_euros(tmp_path, monkeypatch):
    db = _semear(tmp_path, monkeypatch)
    # 100 fica de fora: é o topo dos índices, não um montante.
    proibidos = {1000.0, 200.0, 300.0, 110.0, 50.0, 800.0, 700.0, 840.0, 1950.0, 1110.0, 410.0, 400.0, 2000.0, 160.0, 3000.0}

    aberto = json.loads(json.dumps(mes_api(db, {}, hoje=HOJE)))
    assert {round(n, 2) for n in _numeros(aberto)} & proibidos
    assert aberto["escolhido"] == "2026-11"
    assert aberto["melhor"]["mes"] == "2026-11"

    for funcao, params in ((mes_api, {}), (fluxo_api, {"periodo": "últimos 3 meses"})):
        escondido = json.loads(json.dumps(funcao(db, dict(params, esconder="1"), hoje=HOJE)))
        assert escondido["esconder"] is True
        vistos = {round(abs(n), 2) for n in _numeros(escondido)}
        assert not (vistos & proibidos), (funcao.__name__, sorted(vistos & proibidos))


def test_fluxo_api_partes_somam_um(tmp_path, monkeypatch):
    db = _semear(tmp_path, monkeypatch)
    dados = fluxo_api(db, {"periodo": "mês passado"}, hoje=HOJE)
    assert dados["inicio"] == "2026-11-01" and dados["fim"] == "2026-11-30"
    assert dados["total_receitas"] == 1000.0
    assert abs(sum(item["peso"] for item in dados["receitas"]) - 1) < 1e-9
    assert dados["taxa"] == 0.84
