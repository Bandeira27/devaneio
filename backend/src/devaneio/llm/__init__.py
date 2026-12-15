"""LLM opcional: só PROPÕE. Toda mudança de estado passa pelo motor."""

from .actions import (
    EXAMPLE_PROPOSAL,
    MAX_ACTIONS,
    Action,
    AttackAction,
    CheckAction,
    MoveAction,
    Proposal,
    ProposalError,
    RestAction,
    UseAction,
    parse_proposal,
    to_command,
)
from .client import ChatClient, OpenAiCompatClient
from .config import LlmConfig
from .copilot import (
    CopilotContextTooLarge,
    ask_copilot,
    build_copilot_context,
    build_copilot_messages,
)
from .errors import LlmError
from .narration import narrate_with_llm
from .prompts import build_context, build_messages, feedback_message
from .talk import (
    MAX_REPLY,
    MAX_SAID,
    build_reply_messages,
    clean_said,
    pick_topic,
    speak_as_npc,
)
from .text import clean_text

__all__ = [
    "EXAMPLE_PROPOSAL",
    "MAX_ACTIONS",
    "MAX_REPLY",
    "MAX_SAID",
    "Action",
    "AttackAction",
    "ChatClient",
    "CheckAction",
    "CopilotContextTooLarge",
    "LlmConfig",
    "LlmError",
    "MoveAction",
    "OpenAiCompatClient",
    "Proposal",
    "ProposalError",
    "RestAction",
    "UseAction",
    "ask_copilot",
    "build_context",
    "build_copilot_context",
    "build_copilot_messages",
    "build_messages",
    "build_reply_messages",
    "clean_said",
    "clean_text",
    "feedback_message",
    "narrate_with_llm",
    "parse_proposal",
    "pick_topic",
    "speak_as_npc",
    "to_command",
]
