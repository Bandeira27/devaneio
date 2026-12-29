"""O editor de campanhas: o que entra e o que sai das rotas `/editor/*`."""

from __future__ import annotations

from typing import Annotated, Any, Literal

from pydantic import Field, StringConstraints, model_validator

from devaneio.game import Ending, Phase
from devaneio.llm.campaign_draft import MAX_IDEA_CHARS
from devaneio.schema import AttrId, Campaign, Id, StrictModel

from .campaign import CampaignView
from .requests import MAX_ATTRIBUTES, MAX_SEED

MAX_ADJUSTMENTS = 256


class EditorCampaign(StrictModel):
    """Uma campanha da pasta, como o editor a lista.

    ``writable`` é falso quando alguma mesa já usa o arquivo: o editor não o sobrescreve, só copia.
    ``version`` identifica a versão finalizada: muda a cada vez que ela é finalizada de novo. Leia a lista **antes** da campanha:
    se ela mudar no meio, a versão fica velha e a tela só avisa a mais, em vez de substituir sem avisar.
    """

    id: Id
    title: str
    writable: bool
    version: str


class ValidateRequest(StrictModel):
    """A campanha como o editor a tem agora, ainda sem passar pela validação (JSON cru)."""

    campaign: dict[str, Any]


class NpcLifeRequest(StrictModel):
    """Os atributos e os recursos de partida de um NPC, com a campanha como o editor a tem agora (JSON cru).

    A resposta é a vida que o sistema de regras da campanha daria a ele (``CharacterPreview``).
    """

    campaign: dict[str, Any]
    attributes: Annotated[dict[AttrId, int], Field(max_length=MAX_ATTRIBUTES)]
    resources: Annotated[dict[str, int], Field(max_length=MAX_ATTRIBUTES)]


class GenerateRequest(StrictModel):
    """A ideia do mestre para o rascunho de campanha: texto livre, que vai para o servidor do LLM."""

    idea: Annotated[
        str, StringConstraints(strip_whitespace=True, min_length=1, max_length=MAX_IDEA_CHARS)
    ]


class DraftRef(StrictModel):
    """Um rascunho e a última ``revision`` que a tela conhece."""

    id: Id
    revision: int = Field(ge=1)


class SaveRequest(StrictModel):
    """A campanha a finalizar: o servidor a valida de novo e só grava sem erro.

    ``base_version`` é a ``version`` de que a tela partiu: se a campanha foi finalizada de novo depois dela, é preciso confirmar
    com ``replace_newer``. ``draft`` é o rascunho de que ela veio, que deixa de existir.
    """

    campaign: dict[str, Any]
    base_version: Annotated[str, StringConstraints(max_length=64)] | None = None
    draft: DraftRef | None = None
    replace_newer: bool = False


class DraftCreate(StrictModel):
    """Um rascunho que começa: a campanha como está na tela, com ou sem erros (JSON cru).

    Sem ``campaign_id``, é o de uma campanha nova. Com ele, ``base_version`` é a ``version`` que a tela tinha ao abri-la. ``id`` é
    escolhido pela tela (32 hexadecimais), para repetir um pedido cuja resposta se perdeu não criar dois rascunhos.
    """

    campaign: dict[str, Any]
    id: Annotated[str, StringConstraints(pattern=r"^[a-f0-9]{32}$")] | None = None
    campaign_id: Id | None = None
    base_version: Annotated[str, StringConstraints(max_length=64)] | None = None

    @model_validator(mode="after")
    def _version_goes_with_the_campaign(self) -> DraftCreate:
        if (self.campaign_id is None) != (self.base_version is None):
            raise ValueError("base_version vai junto com campaign_id, e só com ele")
        return self


class DraftSave(StrictModel):
    """O rascunho de novo; ``revision`` é a última que a tela conhece, para uma aba não apagar o que outra salvou."""

    campaign: dict[str, Any]
    revision: int = Field(ge=1)


DraftState = Literal["ready", "overtaken", "locked", "missing"]


class DraftSummary(StrictModel):
    """Um rascunho na lista. ``errors`` conta o que impede de finalizar; ``updated_at`` vem em segundos de época.

    ``state`` diz o que houve com a campanha dele: ``ready`` (nada), ``overtaken`` (foi finalizada de novo depois), ``locked``
    (ganhou uma mesa: só dá para finalizar uma cópia) ou ``missing`` (saiu da pasta).
    """

    id: Id
    campaign_id: Id | None
    base_version: str | None
    title: str
    errors: int
    state: DraftState
    revision: int
    updated_at: float


class SavedDraft(StrictModel):
    """Um rascunho para continuar: a campanha volta como foi salva, sem passar pela validação."""

    draft: DraftSummary
    campaign: dict[str, Any]


class DraftDeleted(StrictModel):
    """A confirmação de que o rascunho foi apagado."""

    id: Id


class AboutItem(StrictModel):
    """Um item da campanha de que um erro ou aviso fala: o tipo e o id (o de um recurso é `ESTRESSE`, não um slug)."""

    kind: Literal["beat", "fact", "npc", "resource", "rule"]
    id: str


class ValidationIssue(StrictModel):
    """Um erro que impede de salvar.

    ``path`` é o do campo (``locations.2.name``), ``rules.N`` ou o do efeito nela (``rules.N.do.M``) num erro de regra, ou vazio se é
    geral. ``message`` é a frase inteira e ``detail`` a mesma sem o começo que diz onde (a regra e o efeito).
    ``kind`` diz o tipo: ``rule_cycle`` (``rules`` são as regras da roda), ``rule_ack_stale`` (``rules`` é a que
    guarda a confirmação velha) ou ``general``. ``about`` são os itens de que o erro fala, para o editor mostrá-lo
    junto de cada um.
    """

    path: str
    message: str
    kind: Literal["general", "rule_cycle", "rule_ack_stale"]
    rules: list[Id]
    detail: str
    about: list[AboutItem]


class AuthoringFinding(StrictModel):
    """Um achado de autoria: `erro` impede a campanha de funcionar como esperado; `aviso` é um risco aceitável."""

    level: Literal["erro", "aviso"]
    text: str
    about: list[AboutItem]


class SystemInfo(StrictModel):
    """Um sistema de regras que a campanha pode citar."""

    id: Id
    name: str


class RulePhrase(StrictModel):
    """Uma regra como o editor a mostra (na conferência e na prévia): o nome, de onde vem e a frase."""

    id: Id
    name: str
    origin: Literal["system", "campaign"]
    phrase: str


class ActionPhrase(StrictModel):
    """Uma ação própria como o editor a mostra: o nome, de onde vem e a frase."""

    id: Id
    name: str
    origin: Literal["system", "campaign"]
    phrase: str


class RuleCycle(StrictModel):
    """Um ciclo que envolve alguma regra da campanha, e se o autor já confirmou que ele termina.

    ``rules`` vem na ordem em que a análise o achou e pode incluir regras do sistema; a confirmação é o ``cycle_ack``.
    """

    rules: list[Id]
    confirmed: bool


class ValidationReport(StrictModel):
    """O resultado da validação: `ok` quando não há erro (os achados de autoria podem existir mesmo assim).

    ``rules`` são as regras do sistema e da campanha em frases, na ordem do motor, e ``cycles`` os ciclos que
    envolvem regras da campanha: vêm sempre que a estrutura e o sistema valem, mesmo com erros de integridade,
    para o editor mostrar a regra enquanto o autor a acerta. Quando a estrutura não se lê, vêm ``None`` ("não
    sei"), e não vazias ("não há").
    """

    ok: bool
    errors: list[ValidationIssue]
    findings: list[AuthoringFinding]
    rules: list[RulePhrase] | None
    cycles: list[RuleCycle] | None
    # As ações do sistema e da campanha em frases; ``None`` quando a estrutura não se lê (como ``rules``).
    actions: list[ActionPhrase] | None = None


class CampaignDraft(StrictModel):
    """O rascunho que o LLM montou: a campanha completa, a conferência dela e se precisou de um reparo.

    Nada foi gravado: o editor abre o rascunho e o mestre o grava, se quiser. ``report`` é o mesmo da validação.
    """

    campaign: Campaign
    report: ValidationReport
    repaired: bool


class PreviewView(StrictModel):
    """O que cada um enxerga da campanha: o jogador, o LLM sem e com segredos, e o contexto do copiloto.

    ``llm`` é o contexto público; ``llm_secrets`` o que o LLM recebe com ``--segredos-no-llm``. O contexto do
    copiloto (a campanha inteira) tem ``copilot_chars`` caracteres para um teto de ``copilot_limit``. ``rules`` são
    as regras do sistema e da campanha em frases, na ordem em que o motor as avalia.
    """

    player: CampaignView
    llm: str
    llm_secrets: str
    copilot_chars: int
    copilot_limit: int
    rules: list[RulePhrase]


class RuleTrialRequest(StrictModel):
    """A regra a testar, com a campanha como o editor a tem agora (JSON cru).

    ``adjust`` são os ajustes que a pessoa mudou, pelo ``id`` de cada ``TrialKnob``: o que a regra já não consulta é
    ignorado e o que passa do limite para nele. ``seed`` é a semente dos dados: a mesma dá o mesmo resultado.
    """

    campaign: dict[str, Any]
    rule_id: Id
    adjust: dict[str, int | str] = Field(default_factory=dict, max_length=MAX_ADJUSTMENTS)
    seed: int = Field(default=0, ge=0, lt=MAX_SEED)


class TrialOption(StrictModel):
    """Uma opção de um ajuste de escolha."""

    value: str
    label: str


class TrialKnob(StrictModel):
    """Um ajuste da situação, com o valor em uso: um número de ``min`` a ``max`` ou, com ``options``, uma escolha."""

    id: str
    label: str
    value: int | str
    min: int | None
    max: int | None
    options: list[TrialOption]


class TrialCondition(StrictModel):
    """Uma condição conferida: a frase, como a mesa estava e se vale.

    Num grupo, ``found`` vem vazio e ``inner`` traz as condições de dentro; ``holds`` já conta o "não" da condição.
    """

    text: str
    found: str
    holds: bool
    inner: list[TrialCondition]


class TrialOtherRule(StrictModel):
    """Uma regra que rodou na mesma ação, com o que ela mudou: outra, ou a própria de novo (com outra pessoa)."""

    id: Id
    name: str
    changes: list[str]


class TrialOutcome(StrictModel):
    """O que a regra fez: rodou o "então", o "senão" ou nada, com cada condição conferida e o que mudou.

    ``others`` são as outras regras que rodaram junto, ``story`` os marcos e fatos que vieram depois e ``rolled`` diz que
    houve dado (outra semente pode dar outro resultado).
    """

    ran: Literal["then", "otherwise", "none"]
    conditions: list[TrialCondition]
    changes: list[str]
    others: list[TrialOtherRule]
    story: list[str]
    rolled: bool


class RuleTrialView(StrictModel):
    """O teste de uma regra: o gatilho em frase, os ajustes, o evento que aconteceu e o resultado.

    Quando o evento não pode acontecer, ``problem`` diz por quê e ``event`` e ``outcome`` são ``null``.
    """

    trigger: str
    knobs: list[TrialKnob]
    event: str | None
    problem: str | None
    outcome: TrialOutcome | None


class EditorTable(StrictModel):
    """Uma mesa que usa uma campanha, como o editor a lista (sem nenhum segredo: nem token, nem convite).

    ``updated_at`` é a última gravação da mesa, em segundos de época. ``ending`` é o desfecho (vitória ou derrota) de
    uma mesa encerrada; vazio enquanto ela está aberta, se o anfitrião encerrou com a história em curso e nas mesas
    encerradas antes de o servidor guardá-lo.
    """

    table_id: Id
    phase: Phase
    ending: Ending | None
    host_name: str
    players: int
    updated_at: float


class EditorTableClosed(StrictModel):
    """A confirmação de que a mesa saiu: arquivada (dá para restaurá-la) ou, nas arquivadas, apagada de vez."""

    table_id: Id


class ArchivedTable(StrictModel):
    """Uma mesa arquivada de uma campanha: some do jogo e da lista, mas o estado e o log ficam e dá para restaurá-la.

    ``archived_at`` é quando foi arquivada e ``updated_at`` a última gravação antes disso, ambos em segundos de época.
    """

    table_id: Id
    phase: Phase
    ending: Ending | None
    host_name: str
    players: int
    updated_at: float
    archived_at: float


class LogEvent(StrictModel):
    """Uma linha do log de uma mesa arquivada: a linha mecânica do evento (``data`` não sai)."""

    index: int
    turn: int
    kind: str
    text: str


class ArchivedLog(StrictModel):
    """O histórico de uma mesa arquivada, na ordem em que aconteceu: o log inteiro, como o anfitrião o vê."""

    table_id: Id
    turn: int
    events: list[LogEvent]


class HostAccess(StrictModel):
    """O acesso novo do anfitrião, entregue uma única vez: o token e o convite novos (os antigos deixam de valer)."""

    table_id: Id
    player_id: Id
    token: str
    invite_code: str
