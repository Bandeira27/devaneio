"""Orquestração do jogo: partida em disco, interpretador de comandos, texto livre e saída.

Nada aqui é terminal nem HTTP: ``cli`` e um servidor são clientes deste pacote.
"""

from devaneio.llm import (
    ChatClient,
    CopilotContextTooLarge,
    LlmConfig,
    LlmError,
    ask_copilot,
    clean_text,
)

from .authoring import (
    CampaignCheck,
    Finding,
    check_campaign_data,
    check_content,
    explain_validation_error,
)
from .campaign_draft import Draft, DraftInvalidError, draft_campaign
from .character_edit import edit_character_inventory, edit_character_sheet
from .commands import (
    COMMANDS,
    READ_ONLY,
    CommandError,
    GameOverError,
    execute,
    is_command,
    parse_line,
    split_actor,
)
from .content import (
    load_campaign_content,
    load_pack_for,
    load_rules_by_id,
    load_rules_for,
    rules_ids,
)
from .errors import GameError
from .freeform import FreeformResult, LlmUnavailableError, run_freeform
from .lifecycle import Action, LifecycleError, change_phase, finish_if_over
from .output import format_output, narrate_batch, status_banner
from .preview import PreviewContexts, preview_contexts
from .rule_trial import (
    CheckedCondition,
    Knob,
    KnobOption,
    OtherRule,
    RuleTrial,
    TrialOutcome,
    UnknownRuleError,
    try_rule,
)
from .session import (
    ContentHashes,
    SaveFile,
    Session,
    build_save,
    connect_llm,
    load_game,
    new_game,
    open_save,
    save_game,
    start_game,
)
from .solo import ACTION_COMMANDS, close_turn_if_all_acted, spent_action, talk_costs_action
from .table import Ending, Phase, Player, Role, TableMeta, seated
from .talk_llm import TalkProposal, ensure_talk, propose_talk, run_talk

__all__ = [
    "ACTION_COMMANDS",
    "COMMANDS",
    "READ_ONLY",
    "Action",
    "CampaignCheck",
    "ChatClient",
    "CheckedCondition",
    "CommandError",
    "ContentHashes",
    "CopilotContextTooLarge",
    "Draft",
    "DraftInvalidError",
    "Ending",
    "Finding",
    "FreeformResult",
    "GameError",
    "GameOverError",
    "Knob",
    "KnobOption",
    "LifecycleError",
    "LlmConfig",
    "LlmError",
    "LlmUnavailableError",
    "OtherRule",
    "Phase",
    "Player",
    "PreviewContexts",
    "Role",
    "RuleTrial",
    "SaveFile",
    "Session",
    "TableMeta",
    "TalkProposal",
    "TrialOutcome",
    "UnknownRuleError",
    "ask_copilot",
    "build_save",
    "change_phase",
    "check_campaign_data",
    "check_content",
    "clean_text",
    "close_turn_if_all_acted",
    "connect_llm",
    "draft_campaign",
    "edit_character_inventory",
    "edit_character_sheet",
    "ensure_talk",
    "execute",
    "explain_validation_error",
    "finish_if_over",
    "format_output",
    "is_command",
    "load_campaign_content",
    "load_game",
    "load_pack_for",
    "load_rules_by_id",
    "load_rules_for",
    "narrate_batch",
    "new_game",
    "open_save",
    "parse_line",
    "preview_contexts",
    "propose_talk",
    "rules_ids",
    "run_freeform",
    "run_talk",
    "save_game",
    "seated",
    "spent_action",
    "split_actor",
    "start_game",
    "status_banner",
    "talk_costs_action",
    "try_rule",
]
