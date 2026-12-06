"""Grupos de categorias, orçamentos e subscrições."""
from __future__ import annotations

import json
from datetime import date
from decimal import Decimal

import pytest

from financas import config, planeamento, store
from financas.categorias import carregar_grupos, grupo_de
from financas.web.planeamento import gravar_orcamento
from financas.web.planeamento import orcamentos as orcamentos_api
from financas.web.planeamento import subscricoes as subscricoes_api

HOJE = date(2026, 12, 10)


def _db(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(config, "CONFIG_FILE", tmp_path / "config.json")
    return store.connect(tmp_path / "financas.db")


def _tx(db, dia, montante, descricao, n=[0]):
    n[0] += 1
    db.execute(
        "INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)",
        ("santander", "conta", dia, str(montante), "EUR", descricao, f"p{n[0]}", 1),
    )


def test_grupos_genericos_e_pessoais(tmp_path, monkeypatch):
    _db(tmp_path, monkeypatch)
    assert grupo_de("Supermercado", carregar_grupos()) == "Essenciais"
    assert grupo_de("Categoria Nova", carregar_grupos()) == "Categoria Nova"
    (tmp_path / "categorias.toml").write_text('[grupos]\n"Casa e família" = ["Supermercado", "Minha"]\n', encoding="utf-8")
    grupos = carregar_grupos()
    assert grupo_de("supermercado", grupos) == "Casa e família"
    assert grupo_de("Minha", grupos) == "Casa e família"
    assert grupo_de("Restauração", grupos) == "Estilo de vida"


def test_orcamento_por_categoria_e_por_grupo(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    for mes in (9, 10, 11):
        _tx(db, f"2026-{mes:02d}-05", "-90", "CONTINENTE")
        _tx(db, f"2026-{mes:02d}-06", "-30", "RESTAURANTE A")
    _tx(db, "2026-12-03", "-120", "CONTINENTE")
    _tx(db, "2026-12-04", "-20", "RESTAURANTE A")
    db.commit()

    por_nome = {o.nome: o for o in planeamento.orcamentos(db, HOJE, {"Supermercado": 100, "Essenciais": 500, "Restauração": 30})}
    supermercado = por_nome["Supermercado"]
    assert supermercado.e_grupo is False
    assert supermercado.gasto == Decimal("120")
    assert supermercado.estado == "excedido"
    assert [g for _m, g in supermercado.historico[-3:]] == [Decimal("90")] * 3
    assert supermercado.meses_cumpridos == 6
    assert por_nome["Essenciais"].e_grupo is True
    assert por_nome["Essenciais"].gasto == Decimal("120")
    restauracao = por_nome["Restauração"]
    assert restauracao.gasto == Decimal("20")
    # 20 gastos + (30+30+20)/90 por dia × 21 dias que faltam.
    assert restauracao.projecao == pytest.approx(Decimal("20") + Decimal("80") / 90 * 21)
    assert restauracao.estado == "em risco"


def test_gravar_e_apagar_orcamento(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    gravar_orcamento(db, {"nome": "Lazer", "limite": "150"})
    assert json.loads((tmp_path / "config.json").read_text())["orcamentos"] == {"Lazer": 150.0}
    gravar_orcamento(db, {"nome": "Lazer", "limite": None})
    assert json.loads((tmp_path / "config.json").read_text())["orcamentos"] == {}
    with pytest.raises(ValueError):
        gravar_orcamento(db, {"nome": "", "limite": 10})
    with pytest.raises(ValueError):
        gravar_orcamento(db, {"nome": "X", "limite": -5})


def test_subscricoes_com_proxima_cobranca_subida_e_paradas(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    for mes, valor in ((8, "-9.99"), (9, "-9.99"), (10, "-10.49"), (11, "-10.49")):
        _tx(db, f"2026-{mes:02d}-15", valor, "NETFLIX.COM")
    for mes in (5, 6, 7):
        _tx(db, f"2026-{mes:02d}-02", "-30", "GINASIO XPTO")
    db.commit()

    lista = {s.nome.casefold(): s for s in planeamento.subscricoes_detalhe(db, HOJE)}
    netflix = next(s for nome, s in lista.items() if "netflix" in nome)
    assert netflix.ativa and netflix.periodicidade == "mensal"
    assert netflix.ultima == date(2026, 11, 15) and netflix.proxima == date(2026, 12, 15)
    assert netflix.valor_atual == Decimal("10.49")
    assert netflix.variacao == pytest.approx((Decimal("10.49") - Decimal("9.99")) / Decimal("9.99"))
    ginasio = next(s for nome, s in lista.items() if "ginasio" in nome)
    assert ginasio.ativa is False


def test_paginas_escondidas_sem_euros(tmp_path, monkeypatch):
    db = _db(tmp_path, monkeypatch)
    for mes in (8, 9, 10, 11):
        _tx(db, f"2026-{mes:02d}-15", "-12.34", "NETFLIX.COM")
    _tx(db, "2026-12-03", "-56.78", "CONTINENTE")
    db.commit()
    gravar_orcamento(db, {"nome": "Supermercado", "limite": 98.76})
    proibidos = ("12.34", "56.78", "98.76", "148.08")
    for funcao in (orcamentos_api, subscricoes_api):
        aberto = json.dumps(funcao(db, {}, hoje=HOJE))
        assert any(p in aberto for p in proibidos)
        escondido = json.dumps(funcao(db, {"esconder": "1"}, hoje=HOJE))
        assert not [p for p in proibidos if p in escondido], funcao.__name__
