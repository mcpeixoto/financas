"""Orçamentos e subscrições. Funções puras sobre a base de dados."""
from __future__ import annotations

import calendar
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from financas.analise import _gastos, _melhor_cadeia
from financas.categorias import carregar_grupos, grupo_de

ZERO = Decimal(0)


def _inicio_mes(dia: date, recuar: int = 0) -> date:
    ano, mes = dia.year, dia.month - recuar
    while mes <= 0:
        mes += 12
        ano -= 1
    return date(ano, mes, 1)


def _fim_mes(inicio: date) -> date:
    return date(inicio.year, inicio.month, calendar.monthrange(inicio.year, inicio.month)[1])


# ---------- orçamentos ----------


@dataclass(frozen=True)
class Orcamento:
    nome: str  # categoria ou grupo
    e_grupo: bool
    limite: Decimal
    gasto: Decimal
    projecao: Decimal
    historico: tuple[tuple[str, Decimal], ...]  # (AAAA-MM, gasto) dos meses completos anteriores

    @property
    def usado(self) -> Decimal:
        return self.gasto / self.limite if self.limite else ZERO

    @property
    def estado(self) -> str:
        if self.gasto > self.limite:
            return "excedido"
        if self.projecao > self.limite:
            return "em risco"
        return "dentro"

    @property
    def meses_cumpridos(self) -> int:
        return sum(1 for _m, gasto in self.historico if gasto <= self.limite)


def _gastos_por_chave(movimentos, grupos: dict[str, str]) -> tuple[dict[str, Decimal], dict[str, Decimal]]:
    por_categoria: dict[str, Decimal] = {}
    por_grupo: dict[str, Decimal] = {}
    for m in movimentos:
        valor = abs(m.eur)
        por_categoria[m.categoria] = por_categoria.get(m.categoria, ZERO) + valor
        grupo = grupo_de(m.categoria, grupos)
        por_grupo[grupo] = por_grupo.get(grupo, ZERO) + valor
    return por_categoria, por_grupo


def orcamentos(db, hoje: date, limites: dict[str, float], meses_historico: int = 6) -> list[Orcamento]:
    """Estado de cada orçamento no mês de ``hoje``.

    A projeção soma ao gasto do mês o ritmo diário dos últimos 90 dias vezes os dias que faltam.
    Uma chave que seja nome de grupo conta o grupo todo; senão conta a categoria.
    """
    if not limites:
        return []
    grupos = carregar_grupos()
    nomes_grupos = {g.casefold() for g in grupos.values()}
    inicio = _inicio_mes(hoje)
    desde = _inicio_mes(hoje, meses_historico)
    movimentos = _gastos(db, None, desde, hoje)

    def chave_de(m, nome: str, e_grupo: bool) -> bool:
        alvo = grupo_de(m.categoria, grupos) if e_grupo else m.categoria
        return alvo.casefold() == nome.casefold()

    dias_mes = calendar.monthrange(hoje.year, hoje.month)[1]
    restantes = dias_mes - hoje.day
    resultado = []
    for nome, limite in limites.items():
        e_grupo = nome.casefold() in nomes_grupos
        deles = [m for m in movimentos if chave_de(m, nome, e_grupo)]
        gasto = sum((abs(m.eur) for m in deles if m.booked >= inicio), start=ZERO)
        recentes = sum((abs(m.eur) for m in deles if hoje - timedelta(days=90) < m.booked <= hoje), start=ZERO)
        projecao = gasto + recentes / Decimal(90) * Decimal(restantes)
        historico = []
        for recuo in range(meses_historico, 0, -1):
            mes = _inicio_mes(hoje, recuo)
            total = sum((abs(m.eur) for m in deles if mes <= m.booked <= _fim_mes(mes)), start=ZERO)
            historico.append((f"{mes.year:04d}-{mes.month:02d}", total))
        resultado.append(Orcamento(nome, e_grupo, Decimal(str(limite)), gasto, projecao, tuple(historico)))
    return resultado


def sugestoes(db, hoje: date, meses: int = 3) -> dict[str, dict[str, Decimal]]:
    """Média mensal dos últimos ``meses`` completos, por categoria e por grupo, para sugerir limites."""
    grupos = carregar_grupos()
    inicio = _inicio_mes(hoje, meses)
    fim = _inicio_mes(hoje) - timedelta(days=1)
    por_categoria, por_grupo = _gastos_por_chave(_gastos(db, None, inicio, fim), grupos)
    n = Decimal(meses)
    return {
        "categorias": {k: v / n for k, v in sorted(por_categoria.items(), key=lambda p: -p[1])},
        "grupos": {k: v / n for k, v in sorted(por_grupo.items(), key=lambda p: -p[1])},
    }


def por_grupo(db, inicio: date, fim: date) -> dict[str, dict]:
    """Gastos por grupo com as categorias de cada um."""
    grupos = carregar_grupos()
    resultado: dict[str, dict] = {}
    for m in _gastos(db, None, inicio, fim):
        grupo = grupo_de(m.categoria, grupos)
        bloco = resultado.setdefault(grupo, {"total": ZERO, "categorias": {}})
        bloco["total"] += abs(m.eur)
        bloco["categorias"][m.categoria] = bloco["categorias"].get(m.categoria, ZERO) + abs(m.eur)
    return dict(sorted(resultado.items(), key=lambda par: -par[1]["total"]))


# ---------- subscrições ----------


@dataclass(frozen=True)
class SubscricaoDetalhe:
    nome: str
    categoria: str
    periodicidade: str
    valor_atual: Decimal
    valor_inicial: Decimal
    ultima: date
    proxima: date
    n_cobrancas: int
    ativa: bool

    @property
    def custo_anual(self) -> Decimal:
        return self.valor_atual * (12 if self.periodicidade == "mensal" else 1)

    @property
    def variacao(self) -> Decimal | None:
        if not self.valor_inicial:
            return None
        return (self.valor_atual - self.valor_inicial) / self.valor_inicial


def _somar_periodo(dia: date, periodicidade: str) -> date:
    if periodicidade == "anual":
        try:
            return dia.replace(year=dia.year + 1)
        except ValueError:
            return dia.replace(year=dia.year + 1, day=28)
    mes = dia.month % 12 + 1
    ano = dia.year + (dia.month == 12)
    return date(ano, mes, min(dia.day, calendar.monthrange(ano, mes)[1]))


def subscricoes_detalhe(db, hoje: date) -> list[SubscricaoDetalhe]:
    """Subscrições com a última e a próxima cobrança, o preço atual e quanto subiu.

    Uma subscrição deixa de estar ativa se a cobrança esperada passou há mais de 15 dias.
    """
    por_comerciante: dict[str, list] = {}
    categorias: dict[str, str] = {}
    for m in _gastos(db, None, None, hoje):
        if m.eur >= 0 or not m.comerciante:
            continue
        chave = m.comerciante.casefold()
        por_comerciante.setdefault(chave, []).append((m.booked, abs(m.eur), m.comerciante))
        categorias[chave] = m.categoria
    lista = []
    for chave, itens in por_comerciante.items():
        itens.sort()
        cadeia, periodicidade = _melhor_cadeia(itens)
        if periodicidade is None:
            continue
        ultima = cadeia[-1][0]
        proxima = _somar_periodo(ultima, periodicidade)
        lista.append(
            SubscricaoDetalhe(
                nome=cadeia[0][2],
                categoria=categorias.get(chave, "Outros"),
                periodicidade=periodicidade,
                valor_atual=cadeia[-1][1],
                valor_inicial=cadeia[0][1],
                ultima=ultima,
                proxima=proxima,
                n_cobrancas=len(cadeia),
                ativa=proxima >= hoje - timedelta(days=15),
            )
        )
    lista.sort(key=lambda s: (not s.ativa, -s.custo_anual, s.nome))
    return lista
