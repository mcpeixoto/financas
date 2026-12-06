"""Quanto crédito habitação consigo? Simulação pelas regras públicas (Banco de Portugal, IMT, Selo).

Tudo aqui são funções puras. Os parâmetros legais vêm de ``regras/credito.toml`` (datado e com
fontes) e os pessoais de ``data/config.json`` → ``credito``. Não é uma decisão de crédito:
quem decide é o banco.
"""
from __future__ import annotations

import tomllib
from dataclasses import dataclass, field, replace
from pathlib import Path

REGRAS = Path(__file__).resolve().parent / "regras" / "credito.toml"


@dataclass(frozen=True)
class Escalao:
    limite: float | None  # None = sem limite superior
    taxa: float
    parcela_abater: float = 0.0
    taxa_unica: bool = False  # escalões de topo: a taxa aplica-se ao valor todo


@dataclass(frozen=True)
class Regras:
    validade: str
    dsti_max: float
    choque_pp: float
    ltv_max: float
    prazo_max_anos: int
    prazo_por_idade: tuple[tuple[int, int], ...]  # (idade até, anos máximos)
    idade_fim_max: int
    imt: tuple[Escalao, ...]
    selo_compra: float
    selo_credito: float
    jovem_idade_max: int
    jovem_isencao_total_ate: float
    jovem_isencao_parcial_ate: float
    jovem_garantia_pct: float
    jovem_garantia_preco_max: float
    custos_fixos: float
    fontes: dict = field(default_factory=dict)
    choque_ate_5a: float = 0.5
    choque_5a_10a: float = 1.0
    selo_juros: float = 0.0


@dataclass(frozen=True)
class Perfil:
    idade: int
    rendimento_mensal: float  # líquido, média mensal (14 meses / 12, se for o caso)
    outras_prestacoes: float = 0.0
    taxa_anual: float = 0.035  # Euribor + spread assumidos
    prazo_anos: int | None = None  # None = o máximo permitido
    primeira_habitacao: bool = True
    usar_beneficios_jovem: bool = True
    usar_garantia_publica: bool = True
    entrada_disponivel: float = 0.0
    tipo_taxa: str = "variavel"  # "variavel", "mista" ou "fixa"


def carregar_regras(caminho: Path = REGRAS) -> Regras:
    dados = tomllib.loads(caminho.read_text(encoding="utf-8"))
    bdp, imt, selo, jovem, custos = (dados[k] for k in ("bdp", "imt_hpp", "imposto_selo", "jovem", "custos_indicativos"))
    return Regras(
        validade=str(dados.get("validade", "")),
        dsti_max=float(bdp["dsti_max"]),
        choque_pp=float(bdp["choque_mais_10a_pp"]),
        choque_ate_5a=float(bdp.get("choque_ate_5a_pp", 0.5)),
        choque_5a_10a=float(bdp.get("choque_5a_10a_pp", 1.0)),
        selo_juros=float(selo.get("juros", 0.0)),
        ltv_max=float(bdp["ltv_max"]),
        prazo_max_anos=int(bdp["prazo_max_anos"]),
        prazo_por_idade=tuple((int(item["idade_ate"]), int(item["anos"])) for item in bdp.get("prazo_por_idade", [])),
        idade_fim_max=int(bdp.get("idade_fim_max", 75)),
        imt=tuple(
            Escalao(
                limite=None if item.get("limite") is None else float(item["limite"]),
                taxa=float(item["taxa"]),
                parcela_abater=float(item.get("parcela_abater", 0)),
                taxa_unica=bool(item.get("taxa_unica", False)),
            )
            for item in imt["escaloes"]
        ),
        selo_compra=float(selo["compra"]),
        selo_credito=float(selo["credito"]),
        jovem_idade_max=int(jovem["idade_max"]),
        jovem_isencao_total_ate=float(jovem["isencao_total_ate"]),
        jovem_isencao_parcial_ate=float(jovem["isencao_parcial_ate"]),
        jovem_garantia_pct=float(jovem["garantia_pct"]),
        jovem_garantia_preco_max=float(jovem["garantia_preco_max"]),
        custos_fixos=float(sum(float(v) for v in custos.values() if isinstance(v, (int, float)))),
        fontes=dict(dados.get("fontes", {})),
    )


# ---------- contas de base ----------


def prestacao(capital: float, taxa_anual: float, anos: int) -> float:
    """Prestação mensal constante (método francês)."""
    if capital <= 0 or anos <= 0:
        return 0.0
    n = anos * 12
    i = taxa_anual / 12
    if i == 0:
        return capital / n
    return capital * i / (1 - (1 + i) ** -n)


def capital_para_prestacao(prest: float, taxa_anual: float, anos: int) -> float:
    """Inverso de ``prestacao``: o capital que essa prestação paga."""
    if prest <= 0 or anos <= 0:
        return 0.0
    n = anos * 12
    i = taxa_anual / 12
    if i == 0:
        return prest * n
    return prest * (1 - (1 + i) ** -n) / i


def prazo_maximo(idade: int, regras: Regras) -> int:
    prazo = regras.prazo_max_anos
    for ate, anos in sorted(regras.prazo_por_idade):
        if idade <= ate:
            prazo = min(prazo, anos)
            break
    else:
        if regras.prazo_por_idade:
            prazo = min(prazo, sorted(regras.prazo_por_idade)[-1][1])
    return max(0, min(prazo, regras.idade_fim_max - idade))


def e_jovem(perfil: Perfil, regras: Regras) -> bool:
    return perfil.usar_beneficios_jovem and perfil.primeira_habitacao and perfil.idade <= regras.jovem_idade_max


def imt(preco: float, regras: Regras) -> float:
    """IMT de habitação própria e permanente, pela tabela de escalões."""
    if preco <= 0:
        return 0.0
    for escalao in regras.imt:
        if escalao.limite is None or preco <= escalao.limite:
            if escalao.taxa_unica:
                return preco * escalao.taxa
            return max(0.0, preco * escalao.taxa - escalao.parcela_abater)
    ultimo = regras.imt[-1]
    return preco * ultimo.taxa


def impostos_compra(preco: float, perfil: Perfil, regras: Regras) -> dict[str, float]:
    """IMT e Selo da compra. Jovem: isento até ao limite total; entre o total e o parcial,
    paga só sobre o excedente (IMT à taxa do escalão seguinte, Selo à taxa normal);
    acima do parcial, sem isenção."""
    imt_normal = imt(preco, regras)
    selo_normal = preco * regras.selo_compra
    if not e_jovem(perfil, regras) or preco > regras.jovem_isencao_parcial_ate:
        return {"imt": imt_normal, "selo": selo_normal, "isencao": 0.0}
    if preco <= regras.jovem_isencao_total_ate:
        return {"imt": 0.0, "selo": 0.0, "isencao": imt_normal + selo_normal}
    excedente = preco - regras.jovem_isencao_total_ate
    taxa_seguinte = next(
        (e.taxa for e in regras.imt if e.limite is not None and e.limite > regras.jovem_isencao_total_ate),
        regras.imt[-1].taxa,
    )
    imt_j = excedente * taxa_seguinte
    selo_j = excedente * regras.selo_compra
    return {"imt": imt_j, "selo": selo_j, "isencao": imt_normal + selo_normal - imt_j - selo_j}


def ltv_efetivo(preco: float, perfil: Perfil, regras: Regras) -> float:
    """LTV máximo. Com a garantia pública jovem pode chegar a 100% (até ao preço máximo)."""
    if perfil.usar_garantia_publica and e_jovem(perfil, regras) and preco <= regras.jovem_garantia_preco_max:
        return min(1.0, regras.ltv_max + regras.jovem_garantia_pct)
    return regras.ltv_max


def custos_compra(preco: float, emprestimo: float, perfil: Perfil, regras: Regras) -> dict[str, float]:
    impostos = impostos_compra(preco, perfil, regras)
    selo_credito = emprestimo * regras.selo_credito
    total = impostos["imt"] + impostos["selo"] + selo_credito + regras.custos_fixos
    return {
        "imt": impostos["imt"],
        "selo_compra": impostos["selo"],
        "selo_credito": selo_credito,
        "outros": regras.custos_fixos,
        "isencao_jovem": impostos["isencao"],
        "total": total,
    }


# ---------- capacidade ----------


@dataclass(frozen=True)
class Capacidade:
    prazo_anos: int
    taxa_anual: float
    taxa_stress: float
    prestacao_max: float  # à taxa com choque, pela taxa de esforço
    emprestimo_max_dsti: float
    preco_max: float
    emprestimo: float
    entrada_necessaria: float
    custos: dict
    prestacao_real: float  # à taxa assumida, sem choque
    taxa_esforco_real: float | None
    limitante: str  # "taxa de esforço", "entrada" ou "prazo"
    ltv: float


def _emprestimo_para(preco: float, emprestimo_dsti: float, perfil: Perfil, regras: Regras) -> float:
    return max(0.0, min(emprestimo_dsti, ltv_efetivo(preco, perfil, regras) * preco))


def _cabe(preco: float, emprestimo_dsti: float, perfil: Perfil, regras: Regras) -> bool:
    emprestimo = _emprestimo_para(preco, emprestimo_dsti, perfil, regras)
    custos = custos_compra(preco, emprestimo, perfil, regras)["total"]
    return preco - emprestimo + custos <= perfil.entrada_disponivel + 1e-6


def capacidade(perfil: Perfil, regras: Regras) -> Capacidade:
    prazo = perfil.prazo_anos or prazo_maximo(perfil.idade, regras)
    prazo = min(prazo, prazo_maximo(perfil.idade, regras))
    taxa_stress = perfil.taxa_anual + choque(regras, prazo, perfil.tipo_taxa) / 100
    prest_max = max(0.0, regras.dsti_max * perfil.rendimento_mensal - perfil.outras_prestacoes)
    emprestimo_dsti = capital_para_prestacao(prest_max, taxa_stress, prazo)
    baixo, alto = 0.0, 5_000_000.0
    if not _cabe(baixo, emprestimo_dsti, perfil, regras):
        preco = 0.0
    else:
        for _ in range(80):
            meio = (baixo + alto) / 2
            if _cabe(meio, emprestimo_dsti, perfil, regras):
                baixo = meio
            else:
                alto = meio
        preco = baixo
    preco = float(int(preco // 500 * 500))
    emprestimo = _emprestimo_para(preco, emprestimo_dsti, perfil, regras)
    custos = custos_compra(preco, emprestimo, perfil, regras)
    prest_real = prestacao(emprestimo, perfil.taxa_anual, prazo)
    if prazo <= 0:
        limitante = "prazo"
    elif emprestimo_dsti + 1 < ltv_efetivo(preco, perfil, regras) * preco:
        limitante = "taxa de esforço"
    else:
        limitante = "entrada"
    return Capacidade(
        prazo_anos=prazo,
        taxa_anual=perfil.taxa_anual,
        taxa_stress=taxa_stress,
        prestacao_max=prest_max,
        emprestimo_max_dsti=emprestimo_dsti,
        preco_max=preco,
        emprestimo=emprestimo,
        entrada_necessaria=preco - emprestimo + custos["total"],
        custos=custos,
        prestacao_real=prest_real,
        taxa_esforco_real=(prest_real + perfil.outras_prestacoes) / perfil.rendimento_mensal if perfil.rendimento_mensal else None,
        limitante=limitante,
        ltv=emprestimo / preco if preco else 0.0,
    )


def sensibilidade(perfil: Perfil, regras: Regras, taxas: list[float], prazos: list[int]) -> list[dict]:
    """Preço máximo para cada par (taxa, prazo)."""
    linhas = []
    for taxa in taxas:
        linha = {"taxa": taxa, "precos": []}
        for anos in prazos:
            cap = capacidade(replace(perfil, taxa_anual=taxa, prazo_anos=anos), regras)
            linha["precos"].append(cap.preco_max if anos <= prazo_maximo(perfil.idade, regras) else None)
        linhas.append(linha)
    return linhas


@dataclass(frozen=True)
class Simulacao:
    preco: float
    emprestimo: float
    entrada: float
    prazo_anos: int
    taxa_anual: float
    prestacao: float
    taxa_esforco: float | None
    taxa_esforco_stress: float | None
    juros_totais: float
    custos: dict
    mtic: float  # montante total imputado ao consumidor (aproximado)
    ltv: float
    dentro_ltv: bool
    dentro_dsti: bool
    divida_por_ano: list[float]
    stress: list[dict]


def simular(preco: float, entrada: float, prazo: int, taxa: float, perfil: Perfil, regras: Regras) -> Simulacao:
    emprestimo = max(0.0, preco - entrada)
    prest = prestacao(emprestimo, taxa, prazo)
    prest_stress = prestacao(emprestimo, taxa + choque(regras, prazo, perfil.tipo_taxa) / 100, prazo)
    rendimento = perfil.rendimento_mensal or None
    custos = custos_compra(preco, emprestimo, perfil, regras)
    juros = prest * prazo * 12 - emprestimo
    divida = []
    saldo = emprestimo
    i = taxa / 12
    for _ano in range(prazo):
        for _mes in range(12):
            saldo = max(0.0, saldo - (prest - saldo * i))
        divida.append(saldo)
    stress = [
        {"pp": pp, "prestacao": prestacao(emprestimo, taxa + pp / 100, prazo),
         "taxa_esforco": (prestacao(emprestimo, taxa + pp / 100, prazo) + perfil.outras_prestacoes) / rendimento if rendimento else None}
        for pp in (0, 1, 2, 3)
    ]
    ltv = emprestimo / preco if preco else 0.0
    esforco_stress = (prest_stress + perfil.outras_prestacoes) / rendimento if rendimento else None
    return Simulacao(
        preco=preco,
        emprestimo=emprestimo,
        entrada=entrada,
        prazo_anos=prazo,
        taxa_anual=taxa,
        prestacao=prest,
        taxa_esforco=(prest + perfil.outras_prestacoes) / rendimento if rendimento else None,
        taxa_esforco_stress=esforco_stress,
        juros_totais=juros,
        custos=custos,
        mtic=emprestimo + juros * (1 + regras.selo_juros) + custos["selo_credito"] + regras.custos_fixos,
        ltv=ltv,
        dentro_ltv=ltv <= ltv_efetivo(preco, perfil, regras) + 1e-9,
        dentro_dsti=esforco_stress is not None and esforco_stress <= regras.dsti_max + 1e-9,
        divida_por_ano=divida,
        stress=stress,
    )


def meses_ate(preco_alvo: float, perfil: Perfil, regras: Regras, poupanca_mensal: float, maximo: int = 600) -> int | None:
    """Meses a poupar ao ritmo atual até o preço-alvo caber. None se nunca couber em ``maximo`` meses."""
    if capacidade(perfil, regras).preco_max >= preco_alvo:
        return 0
    if poupanca_mensal <= 0:
        return None
    baixo, alto = 0, maximo
    if capacidade(replace(perfil, entrada_disponivel=perfil.entrada_disponivel + poupanca_mensal * alto), regras).preco_max < preco_alvo:
        return None
    while baixo < alto:
        meio = (baixo + alto) // 2
        cap = capacidade(replace(perfil, entrada_disponivel=perfil.entrada_disponivel + poupanca_mensal * meio), regras)
        if cap.preco_max >= preco_alvo:
            alto = meio
        else:
            baixo = meio + 1
    return baixo


def choque(regras: Regras, prazo_anos: int, tipo_taxa: str = "variavel") -> float:
    """Choque de taxa (p.p.) que o banco soma à taxa para testar a taxa de esforço.

    Taxa variável ou mista: depende do prazo. Taxa fixa: sem choque.
    """
    if tipo_taxa == "fixa":
        return 0.0
    if prazo_anos <= 5:
        return regras.choque_ate_5a
    if prazo_anos <= 10:
        return regras.choque_5a_10a
    return regras.choque_pp
