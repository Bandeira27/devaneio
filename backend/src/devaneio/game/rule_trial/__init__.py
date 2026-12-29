"""Testar uma regra numa situação de exemplo, sem mesa e sem gravar: o que o editor mostra em "Testar esta regra".

``dials`` diz o que dá para ajustar, ``situation`` monta o estado, ``trigger_event`` faz acontecer o evento do gatilho e ``trial``
roda o mesmo ``settle_state`` da mesa e conta o que houve.
"""

from .dials import Knob, KnobOption
from .trial import (
    CheckedCondition,
    OtherRule,
    RuleTrial,
    TrialOutcome,
    UnknownRuleError,
    try_rule,
)

__all__ = [
    "CheckedCondition",
    "Knob",
    "KnobOption",
    "OtherRule",
    "RuleTrial",
    "TrialOutcome",
    "UnknownRuleError",
    "try_rule",
]
