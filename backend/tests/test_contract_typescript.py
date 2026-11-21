"""Geração de tipos TypeScript para condições recursivas (fatia 0 do épico do editor).

As condições combináveis (``any``/``all``/``not``, fatia 3 do desenho da linguagem) viram ``$ref``
recursivo no contrato. Estes testes provam, com modelos de exemplo no formato do desenho, que o
caminho do contrato real (``render`` → json2ts → tsc) aguenta a recursão e mantém separadas as duas
uniões (``Condition`` sem ``who: "actor"`` e ``RuleCondition`` com ele). Guardam o gerador até a
fatia 3 pôr o caso real no contrato. Dali em diante o tsc do ``scripts/check`` prova que a recursão
real compila, mas não que ``who: "actor"`` fora de regra é erro de tipo: quem apagar este arquivo
leva junto um teste equivalente dessa separação para os tipos reais.
"""

import json
import subprocess
from pathlib import Path
from typing import Annotated, Literal

import pytest
from pydantic import Field, ValidationError

from devaneio.export_schema import render
from devaneio.schema.common import Id, StrictModel

FRONTEND = Path(__file__).resolve().parents[2] / "frontend"
BIN = FRONTEND / "node_modules" / ".bin"
TIMEOUT = 120  # segundos; um tsc travado falha o teste em vez de pendurar a suíte

pytestmark = pytest.mark.skipif(
    not (BIN / "json2ts").exists() or not (BIN / "tsc").exists(),
    reason="frontend/node_modules ausente (rode: cd frontend && npm install)",
)


# Folhas: ``AtLocation`` vale nas duas uniões; ``ResourceAtLeast`` (cita o ator) só em regra.
class AtLocation(StrictModel):
    kind: Literal["at_location"]
    location_id: Id


class ResourceAtLeast(StrictModel):
    kind: Literal["resource_at_least"]
    who: Literal["actor"]
    resource: str
    value: int


# Combinadores de marcos e fatos: não citam o evento de origem.
class AnyOf(StrictModel):
    kind: Literal["any"]
    of: "list[Condition]"


class AllOf(StrictModel):
    kind: Literal["all"]
    of: "list[Condition]"


class Not(StrictModel):
    kind: Literal["not"]
    condition: "Condition"


# Combinadores de regra: classes próprias, porque o ``of`` aceita a outra união.
class RuleAnyOf(StrictModel):
    kind: Literal["any"]
    of: "list[RuleCondition]"


class RuleNot(StrictModel):
    kind: Literal["not"]
    condition: "RuleCondition"


Condition = Annotated[AtLocation | AnyOf | AllOf | Not, Field(discriminator="kind")]
RuleCondition = Annotated[
    AtLocation | ResourceAtLeast | RuleAnyOf | RuleNot, Field(discriminator="kind")
]
for _model in (AnyOf, AllOf, Not, RuleAnyOf, RuleNot):
    _model.model_rebuild()


class Beat(StrictModel):
    activate_when: list[Condition]


class Rule(StrictModel):
    when: list[RuleCondition]


class Sample(StrictModel):
    beats: list[Beat]
    rules: list[Rule]


USAGE_OK = """\
import type { Beat, Rule } from "./sample";

export const beat: Beat = {
  activate_when: [
    { kind: "any", of: [{ kind: "not", condition: { kind: "at_location", location_id: "caverna" } }] },
  ],
};

export const deepBeat: Beat = {
  activate_when: [
    {
      kind: "all",
      of: [
        { kind: "any", of: [{ kind: "not", condition: { kind: "all", of: [{ kind: "at_location", location_id: "a" }] } }] },
      ],
    },
  ],
};

export const rule: Rule = {
  when: [{ kind: "any", of: [{ kind: "resource_at_least", who: "actor", resource: "STRESS", value: 10 }] }],
};

export const deepRule: Rule = {
  when: [
    {
      kind: "not",
      condition: {
        kind: "any",
        of: [{ kind: "not", condition: { kind: "resource_at_least", who: "actor", resource: "STRESS", value: 1 } }],
      },
    },
  ],
};
"""

# Cada uso tem um único erro: o ator dentro de um marco, raso ou fundo.
ACTOR_IN_BEAT = """\
import type { Beat } from "./sample";

export const beat: Beat = {
  activate_when: [{ kind: "any", of: [{ kind: "resource_at_least", who: "actor", resource: "S", value: 1 }] }],
};
"""

ACTOR_DEEP_IN_BEAT = """\
import type { Beat } from "./sample";

export const beat: Beat = {
  activate_when: [
    {
      kind: "all",
      of: [{ kind: "not", condition: { kind: "resource_at_least", who: "actor", resource: "S", value: 1 } }],
    },
  ],
};
"""

USAGE_BROKEN = """\
import type { Beat } from "./sample";

export const beat: Beat = {
  activate_when: [{ kind: "not", condition: { kind: "at_location", location_id: 3 } }],
};
"""


def _generate(tmp_path: Path) -> Path:
    schema = tmp_path / "sample.schema.json"
    schema.write_text(render(Sample, "validation"), encoding="utf-8")
    out = tmp_path / "sample.ts"
    subprocess.run(
        [str(BIN / "json2ts"), "-i", str(schema), "-o", str(out)],
        cwd=FRONTEND,
        check=True,
        capture_output=True,
        text=True,
        timeout=TIMEOUT,
    )
    return out


def _tsc(tmp_path: Path, usage: str) -> subprocess.CompletedProcess[str]:
    generated = _generate(tmp_path)
    usage_file = tmp_path / "usage.ts"
    usage_file.write_text(usage, encoding="utf-8")
    return subprocess.run(
        [
            str(BIN / "tsc"),
            "--noEmit",
            "--strict",
            "--target",
            "ES2022",
            "--module",
            "ESNext",
            "--moduleResolution",
            "Bundler",
            "--verbatimModuleSyntax",
            str(generated),
            str(usage_file),
        ],
        check=False,  # o código de saída é o que o teste confere
        cwd=tmp_path,  # longe do tsconfig do frontend, que o tsc recusaria junto com arquivos avulsos
        capture_output=True,
        text=True,
        timeout=TIMEOUT,
    )


def test_combinator_schema_refers_to_its_own_union():
    defs = json.loads(render(Sample, "validation"))["$defs"]
    any_of = defs["AnyOf"]["properties"]["of"]["items"]["oneOf"]
    rule_any_of = defs["RuleAnyOf"]["properties"]["of"]["items"]["oneOf"]
    assert {"$ref": "#/$defs/AnyOf"} in any_of
    assert {"$ref": "#/$defs/RuleAnyOf"} in rule_any_of
    assert {"$ref": "#/$defs/ResourceAtLeast"} not in any_of


def test_generated_types_are_recursive_and_keep_the_unions_apart(tmp_path):
    generated = _generate(tmp_path).read_text(encoding="utf-8")
    assert "of: (AtLocation | AnyOf | AllOf | Not)[];" in generated
    assert "condition: AtLocation | AnyOf | AllOf | Not;" in generated
    assert "of: (AtLocation | ResourceAtLeast | RuleAnyOf | RuleNot)[];" in generated
    assert "activate_when: (AtLocation | AnyOf | AllOf | Not)[];" in generated


def test_typescript_accepts_nesting_in_both_unions(tmp_path):
    result = _tsc(tmp_path, USAGE_OK)
    assert result.returncode == 0, result.stdout + result.stderr


@pytest.mark.parametrize("usage", [ACTOR_IN_BEAT, ACTOR_DEEP_IN_BEAT], ids=["raso", "fundo"])
def test_typescript_refuses_actor_inside_a_beat_combinator(tmp_path, usage):
    result = _tsc(tmp_path, usage)
    assert result.returncode != 0
    assert "usage.ts" in result.stdout
    assert "TS2322" in result.stdout
    assert "Type '\"resource_at_least\"' is not assignable" in result.stdout


def test_typescript_check_is_not_vacuous(tmp_path):
    result = _tsc(tmp_path, USAGE_BROKEN)
    assert result.returncode != 0
    assert "usage.ts" in result.stdout
    assert "TS2322" in result.stdout


def test_pydantic_refuses_actor_inside_a_beat_combinator():
    data = {
        "activate_when": [
            {
                "kind": "any",
                "of": [
                    {"kind": "resource_at_least", "who": "actor", "resource": "STRESS", "value": 1}
                ],
            }
        ]
    }
    with pytest.raises(
        ValidationError, match=r"Input tag 'resource_at_least' found using 'kind' does not match"
    ):
        Beat.model_validate(data)


def test_pydantic_accepts_actor_deep_inside_a_rule_combinator():
    data = {
        "when": [
            {
                "kind": "not",
                "condition": {
                    "kind": "any",
                    "of": [
                        {"kind": "resource_at_least", "who": "actor", "resource": "S", "value": 1}
                    ],
                },
            }
        ]
    }
    rule = Rule.model_validate(data)
    assert isinstance(rule.when[0], RuleNot)
