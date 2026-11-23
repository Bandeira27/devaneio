"""Expressões de dados: ``2d6 + FOR``, ``max(1, FOR / 2)``, ``if STRESS >= 5 then 1d4 else 1d6``.

Tokenizador e parser recursivo próprios; a AST é avaliada com um dicionário de atributos e
recursos e um ``Rng``. Nunca ``eval``: isto é tudo que uma fórmula pode fazer. Sem laço, sem
variável, sem texto: sempre termina e sempre dá um inteiro.

Gramática::

    expr   := term (("+" | "-") term)*
    term   := factor (("*" | "/") factor)*          "/" é divisão inteira, para baixo
    factor := INT | DICE | IDENT | "(" expr ")" | "-" factor
            | FUNC "(" expr ("," expr)* ")"       min, max (2 ou mais), clamp(valor, mínimo, máximo)
            | "if" cond "then" expr "else" expr
    cond   := expr ("<" | "<=" | ">" | ">=" | "==") expr    sem dado: a condição só observa
    DICE   := INT? "d" INT          (2d6, d20)
    IDENT  := [A-Z][A-Z0-9_]*       (ids de atributos e recursos)

Divisor zero escrito na fórmula é erro de carga; o que vem de um valor da partida dá 0.
Aninhamento até ``MAX_DEPTH`` níveis e até ``MAX_TOKENS`` pedaços por fórmula.
"""

from collections.abc import Mapping

from devaneio.rng import Rng

from .errors import ExpressionError
from .evaluate import DiceRoll, EvalResult, evaluate
from .nodes import Attr, BinOp, Call, Compare, Dice, If, Neg, Node, Num, has_dice, identifiers
from .parser import MAX_DEPTH, MAX_DICE_COUNT, MAX_DICE_SIDES, MAX_TOKENS, parse


def roll(text: str, attributes: Mapping[str, int], rng: Rng) -> EvalResult:
    """Atalho: ``evaluate(parse(text), ...)``."""
    return evaluate(parse(text), attributes, rng)


__all__ = [
    "MAX_DEPTH",
    "MAX_DICE_COUNT",
    "MAX_DICE_SIDES",
    "MAX_TOKENS",
    "Attr",
    "BinOp",
    "Call",
    "Compare",
    "Dice",
    "DiceRoll",
    "EvalResult",
    "ExpressionError",
    "If",
    "Neg",
    "Node",
    "Num",
    "evaluate",
    "has_dice",
    "identifiers",
    "parse",
    "roll",
]
