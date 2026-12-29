"""Motor: ações sobre o GameState. Funções puras: recebem um estado, devolvem outro."""

from .beats import BeatResult, activate_beat, complete_beat, fail_beat
from .character_edit import MAX_INVENTORY, EditResult, edit_inventory, edit_sheet
from .characters import AddCharacterResult, add_character, preview_max_hp
from .checks import OUTCOME_LABELS, CheckResult, classify_outcome, npc_check, resolve_check
from .conditions import HIT, holds, rule_holds
from .conversation import Exchange, conversation
from .custom_action import ActionResult, use_action
from .damage import INCAPACITATED_SUFFIX, DamageResult, TargetKind, apply_damage, deal_damage
from .director import (
    DirectorResult,
    advance_beats,
    advance_story,
    direct,
    hostile_reactions,
    pass_turn,
    tension,
)
from .disposition import DispositionResult, change_disposition
from .errors import EngineError
from .heal import HealResult, RestResult, heal, rest, rest_block
from .inventory import InventoryResult, give_item, take_item
from .known import known_npc_ids, note_known
from .library_fit import Fit, SavedCharacter, fit_saved_character
from .lookup import PARTICIPANT_KEYS, event_npc_ids, npc_ids_at, npc_locations
from .movement import MoveResult, move, starting_location
from .recap import recap
from .resources import ResourceResult, change_resource, set_resource
from .reveal import RevealResult, reveal_fact, reveal_facts
from .rule_runner import MAX_EVENTS, MAX_STEPS, RuleAttempt, RuleBudget, RuleRun, apply_rules
from .setup import initial_state, sync_resources
from .status import GameStatus, game_status
from .talk import TalkResult, open_topics, talk, talk_free
from .turns import end_turn

__all__ = [
    "HIT",
    "INCAPACITATED_SUFFIX",
    "MAX_EVENTS",
    "MAX_INVENTORY",
    "MAX_STEPS",
    "OUTCOME_LABELS",
    "PARTICIPANT_KEYS",
    "ActionResult",
    "AddCharacterResult",
    "BeatResult",
    "CheckResult",
    "DamageResult",
    "DirectorResult",
    "DispositionResult",
    "EditResult",
    "EngineError",
    "Exchange",
    "Fit",
    "GameStatus",
    "HealResult",
    "InventoryResult",
    "MoveResult",
    "ResourceResult",
    "RestResult",
    "RevealResult",
    "RuleAttempt",
    "RuleBudget",
    "RuleRun",
    "SavedCharacter",
    "TalkResult",
    "TargetKind",
    "activate_beat",
    "add_character",
    "advance_beats",
    "advance_story",
    "apply_damage",
    "apply_rules",
    "change_disposition",
    "change_resource",
    "classify_outcome",
    "complete_beat",
    "conversation",
    "deal_damage",
    "direct",
    "edit_inventory",
    "edit_sheet",
    "end_turn",
    "event_npc_ids",
    "fail_beat",
    "fit_saved_character",
    "game_status",
    "give_item",
    "heal",
    "holds",
    "hostile_reactions",
    "initial_state",
    "known_npc_ids",
    "move",
    "note_known",
    "npc_check",
    "npc_ids_at",
    "npc_locations",
    "open_topics",
    "pass_turn",
    "preview_max_hp",
    "recap",
    "resolve_check",
    "rest",
    "rest_block",
    "reveal_fact",
    "reveal_facts",
    "rule_holds",
    "set_resource",
    "starting_location",
    "sync_resources",
    "take_item",
    "talk",
    "talk_free",
    "tension",
    "use_action",
]
