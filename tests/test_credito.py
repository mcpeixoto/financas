"""Simulador de crédito habitação: contas conferidas à mão com regras sintéticas."""
from __future__ import annotations

import json
from dataclasses import replace
from datetime import date, datetime

import pytest

from financas import config, credito, store

R = credito.Regras(
    validade="teste",
    dsti_max=0.5,
    choque_pp=3.0,
    ltv_max=0.9,
    prazo_max_anos=40,
    prazo_por_idade=((30, 40), (35, 37), (200, 35)),
    idade_fim_max=75,
    imt=(
        credito.Escalao(100_000, 0.0, 0.0),
        credito.Escalao(200_000, 0.05, 5_000.0),
        credito.Escalao(500_000, 0.08, 11_000.0),
        credito.Escalao(None, 0.06, 0.0, taxa_unica=True),
    ),
    selo_compra=0.008,
    selo_credito=0.006,
    jovem_idade_max=35,
    jovem_isencao_total_ate=200_000,
    jovem_isencao_parcial_ate=500_000,
    jovem_garantia_pct=0.15,
    jovem_garantia_preco_max=450_000,
    custos_fixos=1_000,
)

JOVEM = credito.Perfil(idade=25, rendimento_mensal=2_000, taxa_anual=0.03, entrada_disponivel=30_000)


def test_prestacao_conferida_a_mao():
    # 100 000 € a 3% em 30 anos: 421,60 € (fórmula do método francês).
    assert credito.prestacao(100_000, 0.03, 30) == pytest.approx(421.60, abs=0.01)
    assert credito.prestacao(120_000, 0.0, 10) == pytest.approx(1_000)
    assert credito.capital_para_prestacao(421.60, 0.03, 30) == pytest.approx(100_000, abs=2)


def test_prazo_por_idade_e_idade_final():
    assert credito.prazo_maximo(25, R) == 40
    assert credito.prazo_maximo(33, R) == 37
    assert credito.prazo_maximo(45, R) == 30  # acaba aos 75
    assert credito.prazo_maximo(80, R) == 0


def test_imt_por_escaloes():
    assert credito.imt(80_000, R) == 0
    assert credito.imt(150_000, R) == pytest.approx(150_000 * 0.05 - 5_000)
    assert credito.imt(600_000, R) == pytest.approx(600_000 * 0.06)


def test_isencao_jovem_total_parcial_e_sem():
    jovem = credito.impostos_compra(180_000, JOVEM, R)
    assert jovem["imt"] == 0 and jovem["selo"] == 0
    assert jovem["isencao"] == pytest.approx(credito.imt(180_000, R) + 180_000 * 0.008)

    parcial = credito.impostos_compra(250_000, JOVEM, R)
    assert parcial["imt"] == pytest.approx(50_000 * 0.08)
    assert parcial["selo"] == pytest.approx(50_000 * 0.008)

    acima = credito.impostos_compra(600_000, JOVEM, R)
    assert acima["isencao"] == 0

    velho = credito.impostos_compra(180_000, replace(JOVEM, idade=40), R)
    assert velho["imt"] == pytest.approx(credito.imt(180_000, R))

    segunda = credito.impostos_compra(180_000, replace(JOVEM, primeira_habitacao=False), R)
    assert segunda["selo"] == pytest.approx(180_000 * 0.008)


def test_garantia_publica_permite_100_por_cento():
    assert credito.ltv_efetivo(300_000, JOVEM, R) == 1.0
    assert credito.ltv_efetivo(460_000, JOVEM, R) == 0.9
    assert credito.ltv_efetivo(300_000, replace(JOVEM, usar_garantia_publica=False), R) == 0.9


def test_capacidade_limitada_pela_taxa_de_esforco():
    cap = credito.capacidade(JOVEM, R)
    assert cap.prazo_anos == 40
    assert cap.prestacao_max == pytest.approx(1_000)
    assert cap.emprestimo_max_dsti == pytest.approx(credito.capital_para_prestacao(1_000, 0.06, 40))
    assert cap.limitante == "taxa de esforço"
    assert cap.emprestimo == pytest.approx(cap.emprestimo_max_dsti)
    # A entrada chega para o resto do preço e para os custos.
    assert cap.entrada_necessaria <= JOVEM.entrada_disponivel + 1
    # Mais 500 € de preço já não cabia.
    mais = cap.preco_max + 500
    emprestimo = min(cap.emprestimo_max_dsti, credito.ltv_efetivo(mais, JOVEM, R) * mais)
    assert mais - emprestimo + credito.custos_compra(mais, emprestimo, JOVEM, R)["total"] > JOVEM.entrada_disponivel


def test_capacidade_limitada_pela_entrada():
    rico = replace(JOVEM, rendimento_mensal=20_000, entrada_disponivel=10_000, usar_garantia_publica=False)
    cap = credito.capacidade(rico, R)
    assert cap.limitante == "entrada"
    assert cap.ltv == pytest.approx(0.9, abs=0.01)


def test_beneficios_jovem_aumentam_o_preco():
    com = credito.capacidade(JOVEM, R).preco_max
    sem = credito.capacidade(replace(JOVEM, usar_beneficios_jovem=False, usar_garantia_publica=False), R).preco_max
    assert com > sem


def test_simular_e_stress():
    sim = credito.simular(200_000, 20_000, 30, 0.03, JOVEM, R)
    assert sim.emprestimo == 180_000
    assert sim.prestacao == pytest.approx(credito.prestacao(180_000, 0.03, 30))
    assert sim.taxa_esforco == pytest.approx(sim.prestacao / 2_000)
    assert sim.juros_totais == pytest.approx(sim.prestacao * 360 - 180_000)
    assert len(sim.divida_por_ano) == 30 and sim.divida_por_ano[-1] == pytest.approx(0, abs=1)
    assert [s["pp"] for s in sim.stress] == [0, 1, 2, 3]
    assert sim.stress[3]["prestacao"] > sim.stress[0]["prestacao"]
    assert sim.dentro_dsti is False  # a 6% a prestação passa metade do rendimento


def test_meses_ate_preco_alvo():
    cap = credito.capacidade(replace(JOVEM, rendimento_mensal=10_000), R)
    rico = replace(JOVEM, rendimento_mensal=10_000)
    assert credito.meses_ate(cap.preco_max - 1_000, rico, R, 500) == 0
    meses = credito.meses_ate(cap.preco_max + 20_000, rico, R, 1_000)
    assert meses is not None and meses > 0
    assert credito.meses_ate(cap.preco_max + 20_000, rico, R, 0) is None


def test_regras_oficiais_carregam_e_tem_fontes():
    regras = credito.carregar_regras()
    assert 0 < regras.dsti_max <= 1 and 0 < regras.ltv_max <= 1
    assert regras.imt and regras.imt[-1].limite is None
    assert regras.fontes, "cada valor legal tem de ter fonte"
    assert regras.validade


# ---------- página ----------


def _db(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "DATA", tmp_path)
    monkeypatch.setattr(config, "CONFIG_FILE", tmp_path / "config.json")
    db = store.connect(tmp_path / "financas.db")
    run = store.new_run(db, at=datetime(2026, 11, 30, 9, 0))
    db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "santander", "conta", "EUR", "43210.98", "cash", "43210.98"))
    for mes in (9, 10, 11):
        db.execute("INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)", ("santander", "c", f"2026-{mes:02d}-01", "2345.67", "EUR", "VENCIMENTO", f"r{mes}", 1))
        db.execute("INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)", ("santander", "c", f"2026-{mes:02d}-05", "-987.65", "EUR", "CONTINENTE", f"g{mes}", 1))
    db.commit()
    return db


def test_pagina_pede_idade_quando_falta(tmp_path, monkeypatch):
    from financas.web.casa import casa

    db = _db(tmp_path, monkeypatch)
    dados = casa(db, {}, hoje=date(2026, 12, 6))
    assert dados["falta"] == "idade"
    assert dados["detetado"]["rendimento_mensal"] == pytest.approx(2345.67)


def test_pagina_com_perfil_e_escondida(tmp_path, monkeypatch):
    from financas.web.casa import casa, gravar_credito

    db = _db(tmp_path, monkeypatch)
    gravar_credito(db, {"idade": 25, "meses_reserva": 3, "nao_existe": 1})
    assert json.loads((tmp_path / "config.json").read_text())["credito"] == {"idade": 25, "meses_reserva": 3}

    aberto = casa(db, {}, hoje=date(2026, 12, 6))
    assert aberto["capacidade"]["preco_max"] > 0
    assert aberto["entrada"]["reserva"] == pytest.approx(3 * 987.65)
    assert aberto["simulacao"]["preco"] == aberto["capacidade"]["preco_max"]

    escondido = json.dumps(casa(db, {"esconder": "1"}, hoje=date(2026, 12, 6)))
    for proibido in ("43210.98", "2345.67", "987.65", str(aberto["capacidade"]["preco_max"])):
        assert proibido not in escondido


def test_gravar_credito_recusa_valores_invalidos(tmp_path, monkeypatch):
    from financas.web.casa import gravar_credito

    db = _db(tmp_path, monkeypatch)
    with pytest.raises(ValueError):
        gravar_credito(db, {"idade": -3})
    with pytest.raises(ValueError):
        gravar_credito(db, {"so_isto": 1})


def test_choque_depende_do_prazo_e_do_tipo_de_taxa():
    regras = replace(R, choque_pp=1.5, choque_ate_5a=0.5, choque_5a_10a=1.0)
    assert credito.choque(regras, 5) == 0.5
    assert credito.choque(regras, 8) == 1.0
    assert credito.choque(regras, 40) == 1.5
    assert credito.choque(regras, 40, "fixa") == 0.0
    fixa = credito.capacidade(replace(JOVEM, tipo_taxa="fixa"), regras)
    variavel = credito.capacidade(JOVEM, regras)
    assert fixa.taxa_stress == JOVEM.taxa_anual
    assert fixa.emprestimo_max_dsti > variavel.emprestimo_max_dsti
