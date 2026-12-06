"""Objetivos (enchidos por ordem) e os blocos novos do Património."""
from __future__ import annotations

import json
from datetime import date, datetime

import pytest

from financas import config, store
from financas.web.objetivos import gravar_objetivo, objetivos, patrimonio

HOJE = date(2026, 12, 6)


def _db(tmp_path, monkeypatch, saldo="5000"):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(config, "CONFIG_FILE", tmp_path / "config.json")
    db = store.connect(tmp_path / "financas.db")
    for dia, total in (("2026-10-31", "4000"), ("2026-11-30", saldo)):
        run = store.new_run(db, at=datetime.fromisoformat(dia + "T09:00"))
        db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "santander", "c", "EUR", total, "cash", total))
    for mes in (9, 10, 11):
        db.execute("INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)", ("santander", "c", f"2026-{mes:02d}-01", "1500", "EUR", "VENCIMENTO", f"r{mes}", 1))
        db.execute("INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)", ("santander", "c", f"2026-{mes:02d}-05", "-1000", "EUR", "CONTINENTE", f"g{mes}", 1))
    db.commit()
    return db


def test_reserva_primeiro_depois_objetivos_livres(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    gravar_objetivo(db, {"reserva_meses": 3})
    gravar_objetivo(db, {"nome": "Carro", "valor": 4000, "data": "2027-12-31"})
    dados = objetivos(db, {}, hoje=HOJE)

    reserva, carro = dados["objetivos"]
    assert reserva["alvo"] == pytest.approx(3000) and reserva["progresso"] == 1.0 and reserva["meses"] == 0
    assert carro["atribuido"] == pytest.approx(2000)
    assert carro["falta"] == pytest.approx(2000)
    assert carro["meses"] == 4  # 2000 em falta a 500 €/mês
    assert carro["precisa_por_mes"] == pytest.approx(2000 / 12)
    assert carro["chega_a_tempo"] is True
    assert dados["sobra"] == 0


def test_gravar_objetivo_substitui_e_apaga(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    gravar_objetivo(db, {"nome": "Viagem", "valor": 1000})
    gravar_objetivo(db, {"nome": "Viagem", "valor": 1500})
    assert json.loads((tmp_path / "config.json").read_text())["objetivos"]["lista"] == [{"nome": "Viagem", "valor": 1500.0, "data": None}]
    gravar_objetivo(db, {"nome": "Viagem", "valor": None})
    assert json.loads((tmp_path / "config.json").read_text())["objetivos"]["lista"] == []
    for errado in ({"nome": "", "valor": 5}, {"nome": "X", "valor": -1}, {"nome": "X", "valor": 5, "data": "amanhã"}, {"reserva_meses": 99}):
        with pytest.raises(ValueError):
            gravar_objetivo(db, errado)


def test_patrimonio_liquidez_e_variacao(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    dados = patrimonio(db, {}, hoje=HOJE)
    assert dados["liquidez"][0]["nome"] == "Já"
    assert dados["liquidez"][0]["peso"] == pytest.approx(1.0)
    novembro = next(v for v in dados["variacoes"] if v["mes"] == "2026-11")
    assert novembro["delta"] == pytest.approx(1000)
    assert novembro["poupanca"] == pytest.approx(500)
    assert novembro["valorizacao"] == pytest.approx(500)


def test_escondido_sem_euros(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch, saldo="5432.1")
    gravar_objetivo(db, {"nome": "Carro", "valor": 7654.3})
    for funcao in (objetivos, patrimonio):
        texto = json.dumps(funcao(db, {"esconder": "1"}, hoje=HOJE))
        for proibido in ("5432.1", "7654.3", "1432.1"):
            assert proibido not in texto, (funcao.__name__, proibido)
