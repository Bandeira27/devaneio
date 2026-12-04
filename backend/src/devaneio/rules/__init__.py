"""Regras como dados: expressões de dados, esquema do sistema de regras e validação."""

from .expression import DiceRoll, EvalResult, ExpressionError, evaluate, identifiers, parse, roll
from .extends import (
    RulesExtendsError,
    RuleSystemExtension,
    builtin_rules_dict,
    load_rules_extending,
    merge_rules,
)
from .issue import Issue, IssueKind, ItemKind, ItemRef
from .phrases import Phrases
from .resources import all_rules, declared_resources
from .rule_graph import Cycle
from .schema import (
    Attribute,
    CheckOutcome,
    Combat,
    Difficulty,
    Dispositions,
    Modifier,
    Outcomes,
    Rest,
    RuleSystem,
    Skill,
    Weapon,
)
from .validation import (
    RulesIntegrityError,
    builtin_rules_json,
    campaign_cycles,
    campaign_issues,
    iter_formulas,
    load_builtin_rules,
    load_rules,
    validate_campaign_against_rules,
    validate_rules,
    validate_state_against_rules,
)

__all__ = [
    "Attribute",
    "CheckOutcome",
    "Combat",
    "Cycle",
    "DiceRoll",
    "Difficulty",
    "Dispositions",
    "EvalResult",
    "ExpressionError",
    "Issue",
    "IssueKind",
    "ItemKind",
    "ItemRef",
    "Modifier",
    "Outcomes",
    "Phrases",
    "Rest",
    "RuleSystem",
    "RuleSystemExtension",
    "RulesExtendsError",
    "RulesIntegrityError",
    "Skill",
    "Weapon",
    "all_rules",
    "builtin_rules_dict",
    "builtin_rules_json",
    "campaign_cycles",
    "campaign_issues",
    "declared_resources",
    "evaluate",
    "identifiers",
    "iter_formulas",
    "load_builtin_rules",
    "load_rules",
    "load_rules_extending",
    "merge_rules",
    "parse",
    "roll",
    "validate_campaign_against_rules",
    "validate_rules",
    "validate_state_against_rules",
]
