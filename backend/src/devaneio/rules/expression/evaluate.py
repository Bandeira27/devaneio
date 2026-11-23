"""Avaliação da árvore com os atributos e recursos de quem age e um gerador de números."""

from __future__ import annotations

import operator
from collections.abc import Callable, Mapping
from dataclasses import dataclass

from devaneio.rng import Rng

from .errors import ExpressionError
from .nodes import Attr, Call, Compare, Dice, If, Neg, Node, Num


@dataclass(frozen=True)
class DiceRoll:
    """Um grupo de dados rolado, com os valores individuais (para narrar e auditar)."""

    dice: str  # "2d6"
    values: tuple[int, ...]

    @property
    def total(self) -> int:
        """A soma dos dados do grupo."""
        return sum(self.values)


@dataclass(frozen=True)
class EvalResult:
    """O total de uma expressão e os dados que foram rolados para chegar nele."""

    total: int
    rolls: tuple[DiceRoll, ...]


def evaluate(node: Node, attributes: Mapping[str, int], rng: Rng) -> EvalResult:
    """Avalia uma expressão, sorteando os dados.

    Cada ``Dice`` consome ``count`` sorteios do ``rng``, da esquerda para a direita; num ``if`` só
    o ramo escolhido rola. Divisão é inteira, para baixo, e divisor zero dá 0 (a carga já recusa
    o zero escrito; o que vem de um valor da partida não pode travar a mesa). Atributo ausente é
    ``ExpressionError``.
    """
    rolls: list[DiceRoll] = []

    def go(n: Node) -> int:
        if isinstance(n, Num):
            return n.value
        if isinstance(n, Attr):
            if n.name not in attributes:
                raise ExpressionError(f"atributo '{n.name}' não existe")
            return attributes[n.name]
        if isinstance(n, Dice):
            values = tuple(rng.roll(n.sides) for _ in range(n.count))
            rolls.append(DiceRoll(f"{n.count}d{n.sides}", values))
            return sum(values)
        if isinstance(n, Neg):
            return -go(n.operand)
        if isinstance(n, Call):
            return _call(n.func, [go(a) for a in n.args])
        if isinstance(n, If):
            return go(n.then) if holds(n.cond) else go(n.other)
        return _arithmetic(n.op, go(n.left), go(n.right))

    def holds(c: Compare) -> bool:
        return _COMPARE[c.op](go(c.left), go(c.right))

    total = go(node)
    return EvalResult(total, tuple(rolls))


_COMPARE: dict[str, Callable[[int, int], bool]] = {
    "<": operator.lt,
    "<=": operator.le,
    ">": operator.gt,
    ">=": operator.ge,
    "==": operator.eq,
}


def _arithmetic(op: str, left: int, right: int) -> int:
    if op == "+":
        return left + right
    if op == "-":
        return left - right
    if op == "*":
        return left * right
    return left // right if right != 0 else 0


def _call(func: str, args: list[int]) -> int:
    if func == "min":
        return min(args)
    if func == "max":
        return max(args)
    value, low, high = args  # clamp: se o mínimo passar do máximo, vale o máximo
    return min(max(value, low), high)
