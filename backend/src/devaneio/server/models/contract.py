"""Envelope do contrato: erro e os modelos que só existem para gerar o JSON Schema."""

from __future__ import annotations

from devaneio.schema import (
    Campaign,
    StrictModel,
)

from .accounts import (
    AcceptInviteRequest,
    AccountStarted,
    AccountView,
    Done,
    FriendRequest,
    FriendsList,
    InviteRequest,
    InviteView,
    LoginRequest,
    MyTable,
    PasswordChange,
    PasswordConfirm,
    RecoverRequest,
    RecoveryCode,
    RenameRequest,
    SessionView,
    SignupPolicy,
    SignupRequest,
    TableInviteView,
)
from .book import BookView
from .campaign import CampaignSummary, CampaignView
from .conversation import ConversationView
from .editor import (
    ArchivedLog,
    ArchivedTable,
    CampaignDraft,
    DraftCreate,
    DraftDeleted,
    DraftSave,
    DraftSummary,
    EditorCampaign,
    EditorTable,
    EditorTableClosed,
    GenerateRequest,
    HostAccess,
    NpcLifeRequest,
    PreviewView,
    RuleTrialRequest,
    RuleTrialView,
    SavedDraft,
    SaveRequest,
    SystemInfo,
    ValidateRequest,
    ValidationReport,
)
from .health import HealthView
from .library import FitRequest, LibraryCharacterView, LibraryEdit, LibraryFit, SaveCharacterRequest
from .requests import (
    CharacterPreviewRequest,
    ChatRequest,
    CommandRequest,
    CopilotRequest,
    CreateTableRequest,
    InventoryEdit,
    InvitePreviewRequest,
    JoinRequest,
    LifecycleRequest,
    SayRequest,
    SheetEdit,
    TalkRequest,
)
from .responses import (
    CharacterPreview,
    ChatMessageView,
    ChatView,
    CommandResult,
    CopilotAnswer,
    EventsView,
    InvitePreview,
    SayResult,
    TableCreated,
    TableJoined,
    TalkResult,
)
from .rules_view import RulesView
from .settings import LlmSettingsUpdate, LlmSettingsView, LlmTestResult
from .state import TableView


class ApiError(StrictModel):
    """Um erro da API: um código estável e a mensagem em português."""

    code: str
    message: str


class ErrorResponse(StrictModel):
    """O corpo de toda resposta de erro."""

    error: ApiError


class ApiRequests(StrictModel):
    """Todos os corpos de requisição, reunidos só para gerar o contrato."""

    create_table: CreateTableRequest
    join_table: JoinRequest
    invite_preview: InvitePreviewRequest
    command: CommandRequest
    lifecycle: LifecycleRequest
    say: SayRequest
    talk: TalkRequest
    chat: ChatRequest
    character_preview: CharacterPreviewRequest
    copilot: CopilotRequest
    sheet_edit: SheetEdit
    inventory_edit: InventoryEdit
    editor_validate: ValidateRequest
    editor_npc_life: NpcLifeRequest
    editor_rule_trial: RuleTrialRequest
    editor_generate: GenerateRequest
    editor_save: SaveRequest
    editor_draft_create: DraftCreate
    editor_draft_save: DraftSave
    editor_llm_settings: LlmSettingsUpdate
    signup: SignupRequest
    login: LoginRequest
    recover: RecoverRequest
    password_change: PasswordChange
    password_confirm: PasswordConfirm
    rename: RenameRequest
    friend_request: FriendRequest
    invite_request: InviteRequest
    accept_invite_request: AcceptInviteRequest
    save_character_request: SaveCharacterRequest
    library_edit: LibraryEdit
    fit_request: FitRequest


class ApiResponses(StrictModel):
    """Todas as respostas, reunidas só para gerar o contrato."""

    health: HealthView
    campaigns: list[CampaignSummary]
    table: TableView
    table_created: TableCreated
    table_joined: TableJoined
    invite_preview: InvitePreview
    command_result: CommandResult
    character_preview: CharacterPreview
    say_result: SayResult
    talk_result: TalkResult
    copilot_answer: CopilotAnswer
    events: EventsView
    chat_message: ChatMessageView
    chat_view: ChatView
    campaign: Campaign
    campaign_view: CampaignView
    book: BookView
    conversation: ConversationView
    rules: RulesView
    editor_campaigns: list[EditorCampaign]
    editor_campaign: EditorCampaign
    editor_tables: list[EditorTable]
    editor_archived_tables: list[ArchivedTable]
    editor_archived_log: ArchivedLog
    editor_table_closed: EditorTableClosed
    editor_host_access: HostAccess
    editor_report: ValidationReport
    editor_draft: CampaignDraft
    editor_systems: list[SystemInfo]
    editor_preview: PreviewView
    editor_drafts: list[DraftSummary]
    editor_saved_draft: SavedDraft
    editor_draft_deleted: DraftDeleted
    editor_rule_trial: RuleTrialView
    editor_llm_settings: LlmSettingsView
    editor_llm_test: LlmTestResult
    account_started: AccountStarted
    signup_policy: SignupPolicy
    account: AccountView
    account_sessions: list[SessionView]
    my_tables: list[MyTable]
    friends_list: FriendsList
    my_invites: list[InviteView]
    table_invites: list[TableInviteView]
    my_characters: list[LibraryCharacterView]
    library_fit: LibraryFit
    recovery_code: RecoveryCode
    done: Done
    error: ErrorResponse
