"""Modo demo (dados inventados) e a página Definições."""
from __future__ import annotations

import json
import sqlite3
from datetime import date

import pytest

from financas import config, demo, store
from financas.web import api

HOJE = date(2026, 12, 6)


@pytest.fixture()
def pasta_demo(tmp_path_factory, monkeypatch):
    pasta = tmp_path_factory.mktemp("financas-demo-x").parent / "financas-demo-teste"
    demo.gerar(pasta, hoje=HOJE)
    monkeypatch.setattr(config, "DATA", config.DATA)
    monkeypatch.setattr(config, "CONFIG_FILE", config.CONFIG_FILE)
    demo.ativar(pasta)
    return pasta


def test_gera_os_tres_ficheiros_e_e_deterministico(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    demo.gerar(a, hoje=HOJE)
    demo.gerar(b, hoje=HOJE)
    assert {p.name for p in a.iterdir()} >= {"financas.db", "config.json", "categorias.toml"}

    def linhas(pasta):
        con = sqlite3.connect(pasta / "financas.db")
        try:
            return con.execute("SELECT booked, amount, description FROM transactions ORDER BY rowid").fetchall()
        finally:
            con.close()

    assert linhas(a) == linhas(b)
    assert len(linhas(a)) > 300
    assert max(d for d, _, _ in linhas(a)) <= HOJE.isoformat()


def test_gerar_duas_vezes_na_mesma_pasta_nao_duplica(tmp_path):
    demo.gerar(tmp_path, hoje=HOJE)
    demo.gerar(tmp_path, hoje=HOJE)
    con = sqlite3.connect(tmp_path / "financas.db")
    try:
        ids = [r[0] for r in con.execute("SELECT ext_id FROM transactions")]
    finally:
        con.close()
    assert len(ids) == len(set(ids))


@pytest.mark.parametrize("nome", sorted(api.GET))
def test_todas_as_rotas_respondem_com_dados_demo(pasta_demo, nome):
    db = store.connect(pasta_demo / "financas.db")
    try:
        dados = api.GET[nome](db, {})
    finally:
        db.close()
    json.dumps(dados, default=str)


def test_atualizar_e_recusado_no_modo_demo(pasta_demo):
    db = store.connect(pasta_demo / "financas.db")
    try:
        with pytest.raises(ValueError, match="demo"):
            api.POST["atualizar"](db, {})
    finally:
        db.close()


def test_demo_nao_tem_dados_pessoais(tmp_path):
    demo.gerar(tmp_path, hoje=HOJE)
    texto = (tmp_path / "config.json").read_text(encoding="utf-8") + (tmp_path / "categorias.toml").read_text(encoding="utf-8")
    con = sqlite3.connect(tmp_path / "financas.db")
    try:
        texto += " ".join(r[0] for r in con.execute("SELECT description FROM transactions"))
        contas = {r[0] for r in con.execute("SELECT account FROM transactions UNION SELECT account FROM balances")}
    finally:
        con.close()
    assert contas == {"demo"}
    assert "@" not in texto and "PT50" not in texto


def test_definicoes_mostra_pasta_grupos_e_regras(pasta_demo):
    db = store.connect(pasta_demo / "financas.db")
    try:
        dados = api.GET["definicoes"](db, {})
    finally:
        db.close()
    assert dados["demo"] is True
    assert dados["pasta"] == str(pasta_demo)
    grupos = {g["grupo"]: g["categorias"] for g in dados["grupos"]}
    assert "Essenciais" in grupos and grupos["Essenciais"] == sorted(grupos["Essenciais"])
    assert dados["credito"]["dsti_max"] == pytest.approx(0.45)
    assert dados["credito"]["fontes"]
    assert "€" not in json.dumps(dados, ensure_ascii=False)
