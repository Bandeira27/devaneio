"""Árvore sintática das expressões e o que se lê dela: os nomes que cita e se rola dado."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class Num:
    """Um número literal."""

    value: int


@dataclass(frozen=True)
class Dice:
    """Um grupo de dados: `count` dados de `sides` lados."""

    count: int
    sides: int


@dataclass(frozen=True)
class Attr:
    """Um atributo ou recurso de quem age, pelo id."""

    name: str


@dataclass(frozen=True)
class Neg:
    """A negação de uma expressão."""

    operand: Node


@dataclass(frozen=True)
class BinOp:
    """Uma conta de dois lados: soma, subtração, multiplicação ou divisão inteira."""

    op: str  # "+", "-", "*", "/"
    left: Node
    right: Node


@dataclass(frozen=True)
class Call:
    """Uma das funções fechadas do projeto: ``min``, ``max`` ou ``clamp``."""

    func: str
    args: tuple[Node, ...]


@dataclass(frozen=True)
class Compare:
    """A comparação de um ``if``: só existe ali, nunca como valor."""

    op: str  # "<", "<=", ">", ">=", "=="
    left: Node
    right: Node


@dataclass(frozen=True)
class If:
    """``if cond then a else b``: vale ``a`` quando a comparação vale, senão ``b``."""

    cond: Compare
    then: Node
    other: Node


Node = Num | Dice | Attr | Neg | BinOp | Call | If


def children(node: Node) -> tuple[Node, ...]:
    """Os nós logo abaixo (a comparação de um ``if`` entra pelos dois lados dela)."""
    if isinstance(node, Neg):
        return (node.operand,)
    if isinstance(node, BinOp):
        return (node.left, node.right)
    if isinstance(node, Call):
        return node.args
    if isinstance(node, If):
        return (node.cond.left, node.cond.right, node.then, node.other)
    return ()


def identifiers(node: Node) -> set[str]:
    """Nomes de atributos e recursos que a expressão cita."""
    if isinstance(node, Attr):
        return {node.name}
    return set().union(*(identifiers(child) for child in children(node)))


def has_dice(node: Node) -> bool:
    """Se a expressão rola algum dado (em qualquer ramo)."""
    return isinstance(node, Dice) or any(has_dice(child) for child in children(node))
