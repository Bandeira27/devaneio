import pytest

from devaneio.rng import Rng
from devaneio.rules.expression import (
    MAX_DEPTH,
    MAX_TOKENS,
    Attr,
    BinOp,
    Call,
    Compare,
    Dice,
    ExpressionError,
    If,
    Neg,
    Num,
    evaluate,
    has_dice,
    identifiers,
    parse,
    roll,
)

SEED = 99
ATTRS = {"FOR": 2, "AGI": 1}


@pytest.mark.parametrize(
    ("text", "total"),
    [
        ("3", 3),
        ("3 + 4", 7),
        ("10 - 4 - 3", 3),  # associativo à esquerda
        ("2 + 3 * 4", 14),  # precedência
        ("(2 + 3) * 4", 20),
        ("-3 + 5", 2),
        ("-(2 + 1) * 2", -6),
        ("FOR", 2),
        ("FOR * 2 + AGI", 5),
        ("  FOR+1 ", 3),
    ],
)
def test_arithmetic_without_dice(text, total):
    result = roll(text, ATTRS, Rng(0))
    assert result.total == total
    assert result.rolls == ()


def test_parse_builds_expected_ast():
    assert parse("2d6 + FOR") == BinOp("+", Dice(2, 6), Attr("FOR"))
    assert parse("d20") == Dice(1, 20)
    assert parse("-FOR") == Neg(Attr("FOR"))
    assert parse("1 + 2 * 3") == BinOp("+", Num(1), BinOp("*", Num(2), Num(3)))


def test_dice_consume_rng_in_order_and_report_values():
    rng = Rng(42)
    expected = [Rng(42).roll(6), Rng(42, draws=1).roll(6), Rng(42, draws=2).roll(4)]
    result = roll("2d6 + 1d4 + FOR", ATTRS, rng)
    assert [v for r in result.rolls for v in r.values] == expected
    assert result.total == sum(expected) + 2
    assert result.rolls[0].dice == "2d6"
    assert result.rolls[1].dice == "1d4"
    assert rng.draws == 3


def test_same_rng_state_gives_same_roll():
    assert roll("3d6 + FOR", ATTRS, Rng(9)) == roll("3d6 + FOR", ATTRS, Rng(9))


def test_identifiers():
    assert identifiers(parse("2d6 + FOR - (AGI * 2)")) == {"FOR", "AGI"}
    assert identifiers(parse("2d6 + 1")) == set()


def test_missing_attribute_is_an_error():
    with pytest.raises(ExpressionError, match="atributo 'MEN' não existe"):
        evaluate(parse("2d6 + MEN"), ATTRS, Rng(0))


@pytest.mark.parametrize(
    "text",
    [
        "",
        "   ",
        "2 +",
        "+ 2",
        "(2 + 3",
        "2 + 3)",
        "2 3",
        "for",  # identificadores são maiúsculos; palavra minúscula só as do projeto
        "2d",
        "d1",  # mínimo 2 lados
        "0d6",
        "101d6",
        "1d1001",
        "2.5",
        "FOR AGI",
    ],
)
def test_syntax_errors(text):
    with pytest.raises(ExpressionError):
        parse(text)


# --- fatia 2: divisão, funções e if ------------------------------------------------------


@pytest.mark.parametrize(
    ("text", "total"),
    [
        ("7 / 2", 3),
        ("-7 / 2", -4),  # inteira, para baixo
        ("2 + 6 / 3 * 2", 6),  # / tem a precedência de *
        ("FOR / 2", 1),
        ("min(5, FOR, 9)", 2),
        ("max(1, AGI - 4)", 1),
        ("clamp(10, 0, 3)", 3),
        ("clamp(-2, 0, 3)", 0),
        ("clamp(FOR, 5, 3)", 3),  # mínimo acima do máximo: vale o máximo
        ("if FOR >= 2 then 10 else 20", 10),
        ("if FOR < 2 then 10 else 20", 20),
        ("if AGI == 1 then 1 else 0", 1),
        ("if FOR > AGI then FOR else AGI", 2),
        ("if FOR <= 1 then 1 else if AGI <= 1 then 2 else 3", 2),
        ("1 + if FOR > 5 then 10 else 0", 1),
        ("if FOR > 5 then 10 else 2 + 3", 5),  # o else vai até o fim da expressão
    ],
)
def test_bigger_expressions(text, total):
    assert roll(text, ATTRS, Rng(0)).total == total


def test_a_divisor_that_becomes_zero_during_the_game_gives_zero():
    assert roll("10 / STRESS", {"STRESS": 0}, Rng(0)).total == 0
    assert roll("10 / (FOR - 2)", ATTRS, Rng(0)).total == 0


def test_only_the_chosen_branch_rolls():
    rng = Rng(5)
    result = roll("if FOR > 1 then 1d6 else 3d6", ATTRS, rng)
    assert [r.dice for r in result.rolls] == ["1d6"]
    assert rng.draws == 1


def test_parse_builds_the_new_nodes():
    assert parse("FOR / 2") == BinOp("/", Attr("FOR"), Num(2))
    assert parse("min(1, FOR)") == Call("min", (Num(1), Attr("FOR")))
    assert parse("if FOR > 1 then 2 else 3") == If(
        Compare(">", Attr("FOR"), Num(1)), Num(2), Num(3)
    )


def test_identifiers_and_dice_reach_every_new_node():
    node = parse("max(FOR, if AGI > MEN then 1d4 else clamp(SOR, 0, 2d6)) / VIG")
    assert identifiers(node) == {"FOR", "AGI", "MEN", "SOR", "VIG"}
    assert has_dice(node)
    assert not has_dice(parse("if FOR > 1 then min(1, 2) else -AGI"))


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("6 / 0", r"divisão por zero na posição 2"),
        ("6 / (2 - 2)", r"divisão por zero"),
        ("6 / min(0, 0)", r"divisão por zero"),
        ("if d6 > 3 then 1 else 0", r"condição do if na posição 6 não pode rolar dado"),
        ("if FOR > 1d4 then 1 else 0", r"condição do if na posição 7 não pode rolar dado"),
        (
            "if FOR then 1 else 0",
            r"o if precisa de uma comparação \(<, <=, >, >=, ==\) na posição 7",
        ),
        ("if FOR > 1 then 1", r"esperava 'else', veio o fim"),
        ("if FOR > 1 else 1", r"esperava 'then'"),
        ("if FOR > 1 > 0 then 1 else 0", r"esperava 'then'"),  # sem comparação encadeada
        ("min(1)", r"min recebe ao menos 2 valores, não 1"),
        ("clamp(1, 2)", r"clamp recebe 3 valores, não 2"),
        ("clamp(1, 2, 3, 4)", r"clamp recebe 3 valores, não 4"),
        ("min 1, 2", r"esperava '\('"),
        ("max(1, 2", r"esperava '\)'"),
        ("raiz(4)", r"palavra desconhecida 'raiz'"),
        ("FOR > 1", r"sobrou '>'"),  # comparação só dentro do if
        ("then", r"palavra desconhecida 'then'"),
    ],
)
def test_bigger_expression_errors_say_what_is_wrong(text, message):
    with pytest.raises(ExpressionError, match=message):
        parse(text)


def test_nesting_has_a_ceiling():
    assert roll("(" * MAX_DEPTH + "1" + ")" * MAX_DEPTH, ATTRS, Rng(0)).total == 1
    with pytest.raises(ExpressionError, match=rf"aninhamento demais \(até {MAX_DEPTH} níveis\)"):
        parse("(" * (MAX_DEPTH + 1) + "1" + ")" * (MAX_DEPTH + 1))
    with pytest.raises(ExpressionError, match="aninhamento demais"):
        parse("-" * (MAX_DEPTH + 1) + "1")
    with pytest.raises(ExpressionError, match="aninhamento demais"):
        parse("min(1, " * (MAX_DEPTH + 1) + "1" + ")" * (MAX_DEPTH + 1))


@pytest.mark.parametrize(
    ("text", "total"),
    [
        ("7 / -2", -4),
        ("-7 / -2", 3),
        ("-6 / 3", -2),
        ("FOR / -AGI", -2),
    ],
)
def test_division_rounds_down_whatever_the_signs(text, total):
    assert roll(text, ATTRS, Rng(0)).total == total


@pytest.mark.parametrize(
    ("op", "below", "equal", "above"),
    [
        ("<", 1, 0, 0),
        ("<=", 1, 1, 0),
        (">", 0, 0, 1),
        (">=", 0, 1, 1),
        ("==", 0, 1, 0),
    ],
)
def test_each_comparison_on_both_sides_of_the_boundary(op, below, equal, above):
    def check(left):
        return roll(f"if {left} {op} 2 then 1 else 0", {}, Rng(0)).total

    assert check(1) == below
    assert check(2) == equal
    assert check(3) == above


def test_equality_with_negatives():
    assert roll("if -FOR == -2 then 1 else 0", ATTRS, Rng(0)).total == 1
    assert roll("if -FOR == 2 then 1 else 0", ATTRS, Rng(0)).total == 0


def test_only_the_chosen_else_branch_rolls():
    rng = Rng(5)
    result = roll("if FOR > 5 then 3d6 else 1d4", ATTRS, rng)
    assert [r.dice for r in result.rolls] == ["1d4"]
    assert result.total == Rng(5).roll(4)
    assert rng.draws == 1


def test_an_if_without_dice_in_the_chosen_branch_does_not_draw():
    rng = Rng(5)
    result = roll("if FOR > 1 then FOR else 3d6", ATTRS, rng)
    assert result.rolls == ()
    assert rng.draws == 0


@pytest.mark.parametrize(
    ("attrs", "total"),
    [
        ({"FOR": 2, "AGI": 2}, 1),
        ({"FOR": 2, "AGI": 1}, 2),
        ({"FOR": 1, "AGI": 1}, 3),
    ],
)
def test_an_if_nested_in_the_then_branch(attrs, total):
    text = "if FOR > 1 then if AGI > 1 then 1 else 2 else 3"
    assert roll(text, attrs, Rng(0)).total == total


@pytest.mark.parametrize(
    ("attrs", "total"),
    [
        ({"FOR": 2, "AGI": 2}, 1),
        ({"FOR": 1, "AGI": 2}, 2),
        ({"FOR": 1, "AGI": 1}, 3),
    ],
)
def test_an_if_nested_in_the_else_branch(attrs, total):
    text = "if FOR > 1 then 1 else (if AGI > 1 then 2 else 3)"
    assert roll(text, attrs, Rng(0)).total == total


def test_clamp_with_dice_rolls_in_order_and_bounds_the_value():
    rng = Rng(SEED)
    first = [Rng(SEED).roll(6), Rng(SEED, draws=1).roll(6)]
    low = Rng(SEED, draws=2).roll(4)
    result = roll("clamp(2d6 + FOR, 1d4, 6)", ATTRS, rng)
    assert [r.dice for r in result.rolls] == ["2d6", "1d4"]
    assert result.total == min(max(sum(first) + 2, low), 6)
    assert rng.draws == 3


def test_min_and_max_with_dice_roll_every_argument():
    rng = Rng(SEED)
    result = roll("max(1d6, 1d8) - min(1d4, 1d10)", ATTRS, rng)
    assert [r.dice for r in result.rolls] == ["1d6", "1d8", "1d4", "1d10"]
    assert rng.draws == 4


@pytest.mark.parametrize(
    ("opening", "closing"),
    [
        ("(", ")"),
        ("min(1, ", ")"),
        ("clamp(", ", 0, 9)"),
        ("-", ""),
        ("if FOR > 1 then ", " else 0"),
        ("if FOR > 1 then 0 else ", ""),
    ],
)
def test_nesting_exactly_at_the_ceiling_loads_and_one_more_does_not(opening, closing):
    at_ceiling = opening * MAX_DEPTH + "1" + closing * MAX_DEPTH
    one_more = opening * (MAX_DEPTH + 1) + "1" + closing * (MAX_DEPTH + 1)
    parse(at_ceiling)
    with pytest.raises(ExpressionError, match="aninhamento demais"):
        parse(one_more)


def test_nesting_levels_add_up_across_constructions():
    half = MAX_DEPTH // 2
    text = "(" * half + "min(1, " * half + "-1" + ")" * (2 * half)
    with pytest.raises(ExpressionError, match="aninhamento demais"):
        parse(text)


def test_sibling_nestings_do_not_add_up():
    deep = "(" * MAX_DEPTH + "1" + ")" * MAX_DEPTH
    assert roll(f"{deep} + {deep} + max({deep[1:-1]}, 0)", ATTRS, Rng(0)).total == 3


@pytest.mark.parametrize(
    ("text", "message"),
    [
        ("dano", r"palavra desconhecida 'dano' na posição 0"),
        ("d6x", r"sobrou 'x' na posição 2"),
        ("2 + IF", r"atributo 'IF' não existe"),
        ("if FOR", r"fim inesperado"),
        ("if FOR > 1 then 1 else 2 then", r"sobrou 'then' na posição 25"),
        (
            "if FOR = 1 then 1 else 0",
            r"caractere inesperado '=' na posição 7; para comparar, use ==",
        ),
        ("if FOR > = 1 then 1 else 0", r"caractere inesperado '=' na posição 9"),
        ("2 # 3", r"caractere inesperado '#' na posição 2$"),
        ("if max(d6, 1) > 1 then 1 else 0", r"condição do if na posição 14 não pode"),
        ("if FOR > 1 then (if d6 > 1 then 1 else 0) else 0", r"condição do if na posição 23"),
        ("6 / -0", r"divisão por zero na posição 2"),
        ("6 / (1 / 2)", r"divisão por zero"),  # 1 / 2 já é 0
        ("1 + 6 / 0", r"divisão por zero na posição 6"),
        ("max(1, 2", r"esperava '\)', veio o fim"),
        ("min(1 2)", r"esperava '\)', veio '2' na posição 6"),
    ],
)
def test_more_errors_say_what_and_where(text, message):
    with pytest.raises(ExpressionError, match=message):
        evaluate(parse(text), ATTRS, Rng(0))


def test_a_divisor_that_depends_on_a_name_is_not_a_load_error():
    node = parse("6 / (0 * FOR)")
    assert roll("6 / (0 * FOR)", ATTRS, Rng(0)).total == 0
    assert node == BinOp("/", Num(6), BinOp("*", Num(0), Attr("FOR")))


@pytest.mark.parametrize(
    "sibling",
    ["(1)", "min(1, 1)", "-1", "(if FOR > 1 then 1 else 0)"],
)
def test_a_closed_nesting_gives_its_level_back(sibling):
    text = " + ".join([sibling] * (MAX_DEPTH + 1))
    assert abs(roll(text, ATTRS, Rng(0)).total) == MAX_DEPTH + 1


def test_a_divisor_with_dice_is_not_a_load_error():
    rng = Rng(SEED)
    result = roll("6 / (0 * 1d6)", ATTRS, rng)
    assert result.total == 0
    assert rng.draws == 1


def test_a_formula_has_a_ceiling_of_pieces():
    ones = MAX_TOKENS // 2
    at_ceiling = "-" + " + ".join(["1"] * ones)  # o sinal e 2 * ones - 1 pedaços da soma
    assert roll(at_ceiling, ATTRS, Rng(0)).total == ones - 2
    with pytest.raises(ExpressionError, match=rf"comprida demais \(até {MAX_TOKENS} pedaços\)"):
        parse("-" + at_ceiling)


def test_a_very_long_sum_is_an_expression_error_not_a_crash():
    with pytest.raises(ExpressionError, match="comprida demais"):
        parse(" + ".join(["FOR"] * 2000))


def test_identifiers_and_dice_reach_every_argument_of_a_function():
    assert identifiers(parse("min(1, 2, FOR)")) == {"FOR"}
    assert has_dice(parse("clamp(1, 2, d6)"))
