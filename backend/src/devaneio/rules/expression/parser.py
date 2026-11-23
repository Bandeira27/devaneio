"""Parser de descida recursiva: transforma os tokens em árvore e confere o que dá para conferir antes de rolar.

Na carga: limites dos dados, número de argumentos das funções, divisor zero escrito como constante,
dado na condição de um ``if`` (condição só observa, nunca rola) e o teto de aninhamento.
"""

from __future__ import annotations

from devaneio.rng import Rng

from .errors import ExpressionError
from .evaluate import evaluate
from .nodes import Attr, BinOp, Call, Compare, Dice, If, Neg, Node, Num, has_dice, identifiers
from .tokens import Token, tokenize

MAX_DICE_COUNT = 100
MAX_DICE_SIDES = 1000
# Parênteses, funções, ``if`` e sinal de menos contam um nível cada. Folga larga para qualquer
# fórmula escrita por gente.
MAX_DEPTH = 16
# Contas em sequência (``1 + 1 + ...``) não contam nível, mas também aprofundam a árvore; o teto
# de pedaços (números, nomes, dados, operadores) limita isso. Com os dois, a recursão do parser,
# da avaliação e das leituras da árvore fica longe do limite do Python.
MAX_TOKENS = 256

# Função -> (mínimo, máximo) de argumentos; ``None`` é sem teto.
FUNCTIONS: dict[str, tuple[int, int | None]] = {"min": (2, None), "max": (2, None), "clamp": (3, 3)}
COMPARISONS = ("<", "<=", ">", ">=", "==")


class Parser:
    """Parser de descida recursiva de uma expressão (veja a gramática no pacote)."""

    def __init__(self, text: str) -> None:
        self.text = text
        self.tokens = tokenize(text)
        if len(self.tokens) > MAX_TOKENS:
            raise ExpressionError(f"fórmula comprida demais (até {MAX_TOKENS} pedaços)")
        self.i = 0
        self.depth = 0

    def parse(self) -> Node:
        """Lê a expressão inteira; sobra de texto é erro."""
        if not self.tokens:
            raise ExpressionError("expressão vazia")
        node = self._expr()
        if self.i < len(self.tokens):
            tok = self.tokens[self.i]
            raise ExpressionError(f"sobrou {tok.text!r} na posição {tok.pos}")
        return node

    def _peek(self) -> Token | None:
        return self.tokens[self.i] if self.i < len(self.tokens) else None

    def _take(self) -> Token:
        tok = self._peek()
        if tok is None:
            raise ExpressionError("fim inesperado da expressão")
        self.i += 1
        return tok

    def _expect(self, text: str) -> None:
        tok = self._peek()
        if tok is None or tok.text != text:
            found = "o fim" if tok is None else f"{tok.text!r} na posição {tok.pos}"
            raise ExpressionError(f"esperava {text!r}, veio {found}")
        self.i += 1

    def _nested(self) -> None:
        self.depth += 1
        if self.depth > MAX_DEPTH:
            raise ExpressionError(f"aninhamento demais (até {MAX_DEPTH} níveis)")

    def _expr(self) -> Node:
        node = self._term()
        while (tok := self._peek()) is not None and tok.text in ("+", "-"):
            self.i += 1
            node = BinOp(tok.text, node, self._term())
        return node

    def _term(self) -> Node:
        node = self._factor()
        while (tok := self._peek()) is not None and tok.text in ("*", "/"):
            self.i += 1
            right = self._factor()
            if tok.text == "/" and _constant(right) == 0:
                raise ExpressionError(f"divisão por zero na posição {tok.pos}")
            node = BinOp(tok.text, node, right)
        return node

    def _factor(self) -> Node:
        tok = self._take()
        if tok.kind == "int":
            return Num(int(tok.text))
        if tok.kind == "ident":
            return Attr(tok.text)
        if tok.kind == "dice":
            return _dice(tok)
        if tok.kind == "word":
            return self._word(tok)
        if tok.text == "-":
            self._nested()
            node: Node = Neg(self._factor())
            self.depth -= 1
            return node
        if tok.text == "(":
            self._nested()
            node = self._expr()
            if (closing := self._peek()) is None or closing.text != ")":
                raise ExpressionError("parêntese sem fechar")
            self.i += 1
            self.depth -= 1
            return node
        raise ExpressionError(f"inesperado {tok.text!r} na posição {tok.pos}")

    def _word(self, tok: Token) -> Node:
        if tok.text == "if":
            return self._if()
        if tok.text in FUNCTIONS:
            return self._call(tok)
        raise ExpressionError(f"palavra desconhecida {tok.text!r} na posição {tok.pos}")

    def _call(self, tok: Token) -> Node:
        self._nested()
        self._expect("(")
        args = [self._expr()]
        while (sep := self._peek()) is not None and sep.text == ",":
            self.i += 1
            args.append(self._expr())
        self._expect(")")
        self.depth -= 1
        least, most = FUNCTIONS[tok.text]
        if len(args) < least or (most is not None and len(args) > most):
            wanted = f"{least}" if least == most else f"ao menos {least}"
            raise ExpressionError(f"{tok.text} recebe {wanted} valores, não {len(args)}")
        return Call(tok.text, tuple(args))

    def _if(self) -> Node:
        self._nested()
        left = self._expr()
        op = self._take()
        if op.text not in COMPARISONS:
            raise ExpressionError(
                f"o if precisa de uma comparação ({', '.join(COMPARISONS)}) na posição {op.pos}"
            )
        cond = Compare(op.text, left, self._expr())
        if has_dice(cond.left) or has_dice(cond.right):
            raise ExpressionError(
                f"a condição do if na posição {op.pos} não pode rolar dado: ela só observa"
            )
        self._expect("then")
        then = self._expr()
        self._expect("else")
        other = self._expr()
        self.depth -= 1
        return If(cond, then, other)


def _dice(tok: Token) -> Dice:
    count_text, sides_text = tok.text.split("d")
    count = int(count_text) if count_text else 1
    sides = int(sides_text)
    if not 1 <= count <= MAX_DICE_COUNT:
        raise ExpressionError(f"{tok.text}: quantidade de dados fora de 1..{MAX_DICE_COUNT}")
    if not 2 <= sides <= MAX_DICE_SIDES:
        raise ExpressionError(f"{tok.text}: lados fora de 2..{MAX_DICE_SIDES}")
    return Dice(count, sides)


def _constant(node: Node) -> int | None:
    """O valor de uma subexpressão que não cita nome nem rola dado; ``None`` se depende de algo."""
    if identifiers(node) or has_dice(node):
        return None
    return evaluate(node, {}, Rng(0)).total


def parse(text: str) -> Node:
    """Converte texto em AST. Levanta ``ExpressionError`` em caso de sintaxe inválida."""
    return Parser(text).parse()
