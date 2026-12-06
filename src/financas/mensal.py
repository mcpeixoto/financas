"""Contas mês a mês e fluxo do dinheiro. Funções puras sobre a base de dados."""
from __future__ import annotations

import statistics
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from financas.analise import (
    _movimentos,
    fontes_bancarias,
    patrimonio_serie,
    preencher_patrimonio,
)

ZERO = Decimal(0)


@dataclass(frozen=True)
class Mes:
    mes: str
    receitas: Decimal
    gastos: Decimal
    investido: Decimal
    saldo_bancos: Decimal | None
    saldo_estimado: bool
    patrimonio: Decimal | None
    parcial: bool
    n_movimentos: int

    @property
    def poupado(self) -> Decimal:
        return self.receitas - self.gastos

    @property
    def taxa(self) -> Decimal | None:
        return self.poupado / self.receitas if self.receitas else None


def chave_mes(dia: date) -> str:
    return f"{dia.year:04d}-{dia.month:02d}"


def inicio_mes(chave: str) -> date:
    return date(int(chave[:4]), int(chave[5:7]), 1)


def fim_mes(chave: str) -> date:
    inicio = inicio_mes(chave)
    seguinte = date(inicio.year + (inicio.month == 12), inicio.month % 12 + 1, 1)
    return seguinte - timedelta(days=1)


def _meses_entre(inicio: date, fim: date) -> list[str]:
    chaves = []
    cursor = date(inicio.year, inicio.month, 1)
    while cursor <= fim:
        chaves.append(chave_mes(cursor))
        cursor = date(cursor.year + (cursor.month == 12), cursor.month % 12 + 1, 1)
    return chaves


def _depositos(db, inicio: date, fim: date) -> dict[str, Decimal]:
    por_mes: dict[str, Decimal] = {}
    for booked, montante in db.execute(
        "SELECT booked, amount_eur FROM cashflows WHERE kind = 'deposito' AND booked BETWEEN ? AND ?",
        (inicio.isoformat(), fim.isoformat()),
    ):
        chave = str(booked)[:7]
        por_mes[chave] = por_mes.get(chave, ZERO) + Decimal(str(montante or 0))
    return por_mes


def _saldos_fim_de_mes(db, chaves: list[str], movimentos) -> dict[str, tuple[Decimal | None, bool, Decimal | None]]:
    """Saldo das contas bancárias e património no último dia de cada mês.

    Depois do primeiro snapshot usa o snapshot mais recente até ao fim do mês.
    Antes, reconstrói para trás: saldo do primeiro snapshot menos os movimentos
    bancários entre o fim do mês e esse snapshot. Esses ficam marcados como estimados.
    """
    serie, _preenchida = preencher_patrimonio(patrimonio_serie(db))
    bancos = set(fontes_bancarias())
    pontos = [
        (dia, sum((valor for fonte, valor in por_fonte.items() if fonte in bancos), start=ZERO), total)
        for dia, por_fonte, total in serie
    ]
    resultado: dict[str, tuple[Decimal | None, bool, Decimal | None]] = {}
    if not pontos:
        return {chave: (None, False, None) for chave in chaves}
    primeiro_dia, primeiro_saldo, _ = pontos[0]
    for chave in chaves:
        fim = fim_mes(chave)
        anteriores = [ponto for ponto in pontos if ponto[0] <= fim]
        if anteriores:
            dia, saldo, total = anteriores[-1]
            resultado[chave] = (saldo, False, total)
            continue
        depois = sum((m.eur for m in movimentos if fim < m.booked <= primeiro_dia), start=ZERO)
        resultado[chave] = (primeiro_saldo - depois, True, None)
    return resultado


def resumo_mensal(db, hoje: date) -> list[Mes]:
    """Um registo por mês, do primeiro movimento bancário até ao mês de ``hoje``."""
    movimentos, _avisos = _movimentos(db, None, None, hoje)
    if not movimentos:
        return []
    primeiro = min(m.booked for m in movimentos)
    chaves = _meses_entre(primeiro, hoje)
    receitas = dict.fromkeys(chaves, ZERO)
    gastos = dict.fromkeys(chaves, ZERO)
    contagem = dict.fromkeys(chaves, 0)
    for m in movimentos:
        chave = chave_mes(m.booked)
        if chave not in receitas:
            continue
        contagem[chave] += 1
        if m.tipo == "receita":
            receitas[chave] += abs(m.eur)
        elif m.tipo == "gasto":
            gastos[chave] += abs(m.eur)
    depositos = _depositos(db, inicio_mes(chaves[0]), hoje)
    saldos = _saldos_fim_de_mes(db, chaves, movimentos)
    atual = chave_mes(hoje)
    return [
        Mes(
            mes=chave,
            receitas=receitas[chave],
            gastos=gastos[chave],
            investido=depositos.get(chave, ZERO),
            saldo_bancos=saldos[chave][0],
            saldo_estimado=saldos[chave][1],
            patrimonio=saldos[chave][2],
            parcial=chave == atual,
            n_movimentos=contagem[chave],
        )
        for chave in chaves
    ]


def gastos_por_categoria_mes(db, chave: str) -> dict[str, Decimal]:
    movimentos, _ = _movimentos(db, None, inicio_mes(chave), fim_mes(chave))
    totais: dict[str, Decimal] = {}
    for m in movimentos:
        if m.tipo == "gasto":
            totais[m.categoria] = totais.get(m.categoria, ZERO) + abs(m.eur)
    return dict(sorted(totais.items(), key=lambda par: -par[1]))


@dataclass(frozen=True)
class Fluxo:
    receitas: dict[str, Decimal]
    gastos: dict[str, Decimal]
    por_dia: dict[date, Decimal]
    maiores: list[tuple[date, str, str, Decimal]]
    fora_do_habitual: list[tuple[date, str, str, Decimal, Decimal]]

    @property
    def total_receitas(self) -> Decimal:
        return sum(self.receitas.values(), start=ZERO)

    @property
    def total_gastos(self) -> Decimal:
        return sum(self.gastos.values(), start=ZERO)


def fluxo(db, inicio: date, fim: date, n_maiores: int = 10, fator: Decimal = Decimal(3)) -> Fluxo:
    """Receitas e gastos por categoria, gasto por dia, maiores gastos e gastos fora do habitual.

    Fora do habitual: gasto acima de ``fator`` vezes a mediana da sua categoria nos
    12 meses anteriores ao período, com pelo menos 5 exemplos e mais de 50 €.
    """
    movimentos, _ = _movimentos(db, None, inicio - timedelta(days=365), fim)
    no_periodo = [m for m in movimentos if inicio <= m.booked <= fim]
    historico: dict[str, list[Decimal]] = {}
    for m in movimentos:
        if m.tipo == "gasto" and m.booked < inicio:
            historico.setdefault(m.categoria, []).append(abs(m.eur))
    receitas: dict[str, Decimal] = {}
    gastos: dict[str, Decimal] = {}
    por_dia: dict[date, Decimal] = {}
    lista_gastos = []
    fora = []
    for m in no_periodo:
        if m.tipo == "receita":
            receitas[m.categoria] = receitas.get(m.categoria, ZERO) + abs(m.eur)
        elif m.tipo == "gasto":
            valor = abs(m.eur)
            gastos[m.categoria] = gastos.get(m.categoria, ZERO) + valor
            por_dia[m.booked] = por_dia.get(m.booked, ZERO) + valor
            lista_gastos.append((m.booked, m.comerciante, m.categoria, valor))
            amostra = historico.get(m.categoria, [])
            if len(amostra) >= 5 and valor > Decimal(50):
                mediana = Decimal(statistics.median(amostra))
                if mediana > 0 and valor > fator * mediana:
                    fora.append((m.booked, m.comerciante, m.categoria, valor, valor / mediana))
    lista_gastos.sort(key=lambda item: -item[3])
    fora.sort(key=lambda item: -item[4])
    return Fluxo(
        receitas=dict(sorted(receitas.items(), key=lambda par: -par[1])),
        gastos=dict(sorted(gastos.items(), key=lambda par: -par[1])),
        por_dia=dict(sorted(por_dia.items())),
        maiores=lista_gastos[:n_maiores],
        fora_do_habitual=fora[:n_maiores],
    )
