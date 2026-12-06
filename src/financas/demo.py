"""Dados de exemplo para experimentar a página sem contas ligadas (``financas web --demo``).

Tudo é inventado e gerado com uma semente fixa: os mesmos números em todas as máquinas.
"""
from __future__ import annotations

import json
import random
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

from financas import config, store

# (descrição, valor médio, desvio, vezes por mês)
GASTOS = [
    ("CONTINENTE LISBOA", 38, 15, 6),
    ("PINGO DOCE", 22, 8, 4),
    ("RESTAURANTE O PATEO", 24, 9, 3),
    ("PASTELARIA CENTRAL", 4, 1.5, 8),
    ("UBER TRIP", 9, 4, 3),
    ("GALP COMBUSTIVEL", 55, 10, 1),
    ("FARMACIA SAUDE", 18, 9, 1),
    ("WORTEN", 60, 40, 0.3),
    ("ZARA", 45, 20, 0.5),
    ("CINEMA NOS", 14, 3, 1),
]
SUBSCRICOES = [("NETFLIX.COM", Decimal("13.99"), 3), ("SPOTIFY", Decimal("10.99"), 9), ("GINASIO FIT", Decimal("34.90"), 2)]
POSICOES = [("IWDA", "iShares Core MSCI World", 0.55), ("VUSA", "Vanguard S&P 500", 0.25), ("AAPL", "Apple Inc", 0.12), ("NOVO", "Novo Nordisk", 0.08)]


def _d(valor: float) -> str:
    return str(Decimal(str(round(valor, 2))))


def gerar(pasta: Path, hoje: date | None = None, semente: int = 7) -> Path:
    """Cria ``financas.db``, ``config.json`` e ``categorias.toml`` de exemplo em ``pasta``."""
    hoje = hoje or date.today()
    aleatorio = random.Random(semente)
    pasta.mkdir(parents=True, exist_ok=True)
    caminho = pasta / "financas.db"
    if caminho.exists():
        caminho.unlink()
    db = store.connect(caminho)
    db.execute("CREATE TABLE IF NOT EXISTS run_status(run_id INT, source TEXT, status TEXT, warnings TEXT)")
    inicio = date(hoje.year - 1, hoje.month, 1)
    n = 0

    def tx(dia: date, valor: float | Decimal, descricao: str, fonte: str = "santander") -> None:
        nonlocal n
        n += 1
        db.execute(
            "INSERT INTO transactions VALUES(?,?,?,?,?,?,?,?)",
            (fonte, "demo", dia.isoformat(), _d(float(valor)), "EUR", descricao, f"demo{n}", 1),
        )

    saldo_banco = 9000.0
    dia = inicio
    while dia <= hoje:
        if dia.day == 1:
            salario = 2150 + (300 if dia.month in (7, 12) else 0)
            tx(dia, salario, "VENCIMENTO EMPRESA EXEMPLO LDA")
            tx(dia, -750, "RENDA CASA SENHORIO")
            tx(dia + timedelta(days=2), -400, "TRANSFERENCIA PARA INTERACTIVE BROKERS")
            db.execute("INSERT INTO cashflows VALUES(?,?,?,?,?,?)", ("ibkr", (dia + timedelta(days=3)).isoformat(), "400", "deposito", "", f"dep{dia}"))
            saldo_banco += salario - 1150
            for nome, valor, dia_mes in SUBSCRICOES:
                cobranca = dia.replace(day=dia_mes)
                if cobranca <= hoje:
                    tx(cobranca, -valor, nome)
                    saldo_banco -= float(valor)
            if dia.month in (3, 6, 9, 12):
                db.execute("INSERT INTO cashflows VALUES(?,?,?,?,?,?)", ("ibkr", dia.replace(day=15).isoformat(), "18.40", "dividendo", "IWDA dividend", f"div{dia}"))
        for descricao, media, desvio, vezes in GASTOS:
            if aleatorio.random() < vezes / 30:
                valor = max(1.0, aleatorio.gauss(media, desvio))
                tx(dia, -valor, descricao, "revolut" if aleatorio.random() < 0.4 else "santander")
                saldo_banco -= valor
        dia += timedelta(days=1)

    # Snapshots: um por mês no último ano e um por dia nas últimas 3 semanas.
    dias_snap = sorted({date(d.year, d.month, 1) for d in (inicio + timedelta(days=i) for i in range((hoje - inicio).days))} | {hoje - timedelta(days=i) for i in range(21)})
    valor_ibkr = 5200.0
    btc = 1800.0
    for i, snap in enumerate(dias_snap):
        crescimento = 1 + aleatorio.gauss(0.006, 0.02)
        valor_ibkr = valor_ibkr * crescimento + (400 if snap.day == 1 else 0)
        btc *= 1 + aleatorio.gauss(0.004, 0.05)
        run = store.new_run(db, at=datetime(snap.year, snap.month, snap.day, 9, 0))
        restante = len(dias_snap) - i
        banco = saldo_banco - 25 * restante
        db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "santander", "demo", "EUR", _d(banco * 0.8), "cash", _d(banco * 0.8)))
        db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "revolut", "demo", "EUR", _d(banco * 0.2), "cash", _d(banco * 0.2)))
        db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "ibkr", "demo", "EUR", "150", "cash", "150"))
        for simbolo, nome, peso in POSICOES:
            valor = valor_ibkr * peso
            db.execute(
                "INSERT INTO positions VALUES(?,?,?,?,?,?,?,?,?,?)",
                (run, "ibkr", "demo", simbolo, nome, _d(valor / 90), _d(valor), "EUR", _d(valor * 0.85), _d(valor)),
            )
        db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "bitcoin", "demo", "EUR", _d(btc), "crypto", _d(btc)))
        db.execute("INSERT INTO balances VALUES(?,?,?,?,?,?,?)", (run, "aforro", "demo", "EUR", "5000", "bond", "5000"))
        for fonte in ("santander", "revolut", "ibkr", "bitcoin", "aforro"):
            db.execute("INSERT INTO run_status VALUES(?,?,?,?)", (run, fonte, "ok", ""))
    db.execute("INSERT INTO cashflows VALUES(?,?,?,?,?,?)", ("ibkr", inicio.isoformat(), "4500", "deposito", "", "dep-inicial"))
    db.execute("INSERT INTO cashflows VALUES(?,?,?,?,?,?)", ("aforro", (inicio - timedelta(days=400)).isoformat(), "5000", "deposito", "", "aforro"))
    db.execute("INSERT INTO cashflows VALUES(?,?,?,?,?,?)", ("bitcoin", inicio.isoformat(), "1500", "deposito", "", "btc"))
    db.commit()
    db.close()

    (pasta / "config.json").write_text(
        json.dumps(
            {
                "credito": {"idade": 29, "primeira_habitacao": True, "meses_reserva": 4, "preco_alvo": 260000},
                "orcamentos": {"Supermercado": 300, "Estilo de vida": 250},
                "objetivos": {"reserva_meses": 4, "lista": [{"nome": "Viagem", "valor": 2500, "data": None}]},
            },
            indent=2,
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    (pasta / "categorias.toml").write_text(
        '[[regra]]\ncategoria = "Casa"\ntipo = "gasto"\npadrao = "renda casa"\n\n'
        '[[regra]]\ncategoria = "Investimento"\ntipo = "investimento"\npadrao = "interactive brokers"\n',
        encoding="utf-8",
    )
    return caminho


def ativar(pasta: Path) -> None:
    """Aponta a configuração para a pasta de exemplo (só neste processo)."""
    config.DATA = pasta
    config.CONFIG_FILE = pasta / "config.json"
