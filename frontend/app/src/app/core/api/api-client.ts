import { HttpClient, HttpContext, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type {
  AccountStarted,
  AccountView,
  ArchivedLog,
  ArchivedTable,
  Campaign,
  CampaignDraft,
  CampaignSummary,
  BookView,
  CampaignView,
  CharacterPreview,
  ChatMessageView,
  CommandResult,
  ConversationView,
  CopilotAnswer,
  EditorCampaign,
  EditorTable,
  EditorTableClosed,
  EventsView,
  Done,
  HostAccess,
  InvitePreview,
  LlmSettingsView,
  FriendsList,
  InviteView,
  LibraryCharacterView,
  LibraryFit,
  LlmTestResult,
  MyTable,
  RecoveryCode,
  RulesView,
  DraftDeleted,
  DraftSummary,
  PreviewView,
  SavedDraft,
  RuleTrialView,
  SessionView,
  SignupPolicy,
  SayResult,
  SystemInfo,
  TableCreated,
  TalkResult,
  TableJoined,
  TableInviteView,
  TableView,
  ValidationReport,
} from '@contract/api_responses';
import type {
  CharacterPreviewRequest,
  LoginRequest,
  PasswordChange,
  AcceptInviteRequest,
  FriendRequest,
  InviteRequest,
  FitRequest,
  LibraryEdit,
  SaveCharacterRequest,
  PasswordConfirm,
  RecoverRequest,
  RenameRequest,
  SignupRequest,
  ChatRequest,
  CommandRequest,
  CopilotRequest,
  CreateTableRequest,
  InventoryEdit,
  InvitePreviewRequest,
  JoinRequest,
  LifecycleRequest,
  GenerateRequest,
  DraftRef,
  RuleTrialRequest,
  SaveRequest,
  LlmSettingsUpdate,
  SayRequest,
  SheetEdit,
  TalkRequest,
} from '@contract/api_requests';
import { TABLE } from './api.interceptor';
import type { EventsQuery } from './api-types';

/** Cliente tipado da API da mesa. Toda falha chega como `ApiFailure` (ver o interceptor). */
@Injectable({ providedIn: 'root' })
export class ApiClient {
  private readonly http = inject(HttpClient);

  campaigns(): Observable<CampaignSummary[]> {
    return this.http.get<CampaignSummary[]>('/campaigns');
  }

  createTable(request: CreateTableRequest): Observable<TableCreated> {
    return this.http.post<TableCreated>('/tables', request);
  }

  /** O nome da mesa para quem tem o convite, antes de entrar (sem `Authorization`: quem entra ainda não tem token). */
  invitePreview(tableId: string, request: InvitePreviewRequest): Observable<InvitePreview> {
    return this.http.post<InvitePreview>(`${this.base(tableId)}/preview`, request);
  }

  joinTable(tableId: string, request: JoinRequest): Observable<TableJoined> {
    return this.http.post<TableJoined>(`${this.base(tableId)}/players`, request);
  }

  // --- a conta (cookie `HttpOnly`: o app nunca vê o token; ver `AccountStore`) ---

  signup(request: SignupRequest): Observable<AccountStarted> {
    return this.http.post<AccountStarted>('/accounts', request);
  }

  login(request: LoginRequest): Observable<AccountStarted> {
    return this.http.post<AccountStarted>('/accounts/login', request);
  }

  recover(request: RecoverRequest): Observable<AccountStarted> {
    return this.http.post<AccountStarted>('/accounts/recover', request);
  }

  logout(): Observable<Done> {
    return this.http.post<Done>('/accounts/logout', null);
  }

  /** Se criar conta, neste acesso, pede um convite de cadastro (de fora da máquina do servidor, sim). */
  signupPolicy(): Observable<SignupPolicy> {
    return this.http.get<SignupPolicy>('/accounts/signup-policy');
  }

  /** A conta de quem está logado; `401` sem sessão, `403 https_required` em conexão insegura, `404` sem contas no servidor. */
  me(): Observable<AccountView> {
    return this.http.get<AccountView>('/accounts/me');
  }

  /** Troca o nome para mostrar da conta. */
  renameAccount(request: RenameRequest): Observable<AccountView> {
    return this.http.put<AccountView>('/accounts/me', request);
  }

  /** As mesas ativas em que a conta tem assento, vindas do servidor (a mais recente primeiro). */
  myTables(): Observable<MyTable[]> {
    return this.http.get<MyTable[]>('/accounts/me/tables');
  }

  /** Os amigos e os pedidos de amizade da conta. */
  friends(): Observable<FriendsList> {
    return this.http.get<FriendsList>('/accounts/me/friends');
  }

  /** Pede amizade pelo usuário exato; responde com a lista atualizada. */
  askFriend(request: FriendRequest): Observable<FriendsList> {
    return this.http.post<FriendsList>('/accounts/me/friends', request);
  }

  acceptFriend(accountId: string): Observable<FriendsList> {
    return this.http.post<FriendsList>(`/accounts/me/friends/${accountId}/accept`, null);
  }

  /** Recusa, cancela ou desfaz, conforme o que existe entre as duas contas. */
  removeFriend(accountId: string): Observable<FriendsList> {
    return this.http.delete<FriendsList>(`/accounts/me/friends/${accountId}`);
  }

  /** A biblioteca de personagens da conta (a cópia mais recente primeiro). */
  myCharacters(): Observable<LibraryCharacterView[]> {
    return this.http.get<LibraryCharacterView[]>('/accounts/me/characters');
  }

  /** Guarda na biblioteca uma cópia de um personagem seu numa mesa. */
  saveCharacter(request: SaveCharacterRequest): Observable<LibraryCharacterView> {
    return this.http.post<LibraryCharacterView>('/accounts/me/characters', request);
  }

  editLibraryCharacter(id: string, request: LibraryEdit): Observable<LibraryCharacterView> {
    return this.http.put<LibraryCharacterView>(`/accounts/me/characters/${id}`, request);
  }

  /** Como o personagem da biblioteca cabe numa mesa: a proposta para o formulário (não cria nada). */
  fitCharacter(id: string, request: FitRequest): Observable<LibraryFit> {
    return this.http.post<LibraryFit>(`/accounts/me/characters/${id}/fit`, request);
  }

  /** Apaga só a cópia; as mesas em que o personagem foi usado não mudam. */
  deleteLibraryCharacter(id: string): Observable<Done> {
    return this.http.delete<Done>(`/accounts/me/characters/${id}`);
  }

  /** Os convites diretos para mesas que a conta recebeu (o mais novo primeiro). */
  myInvites(): Observable<InviteView[]> {
    return this.http.get<InviteView[]>('/accounts/me/invites');
  }

  /** Aceita um convite direto e entra na mesa; sem `name`, com o nome para mostrar da conta. */
  acceptInvite(tableId: string, request: AcceptInviteRequest): Observable<MyTable> {
    return this.http.post<MyTable>(`/accounts/me/invites/${tableId}/accept`, request);
  }

  declineInvite(tableId: string): Observable<Done> {
    return this.http.delete<Done>(`/accounts/me/invites/${tableId}`);
  }

  /** Os convites diretos pendentes da mesa (só o anfitrião com conta). */
  tableInvites(tableId: string): Observable<TableInviteView[]> {
    return this.http.get<TableInviteView[]>(`${this.base(tableId)}/invites`, this.as(tableId));
  }

  /** O anfitrião convida um amigo; responde com os convites pendentes. */
  inviteFriend(tableId: string, request: InviteRequest): Observable<TableInviteView[]> {
    return this.http.post<TableInviteView[]>(
      `${this.base(tableId)}/invites`,
      request,
      this.as(tableId),
    );
  }

  cancelInvite(tableId: string, accountId: string): Observable<TableInviteView[]> {
    return this.http.delete<TableInviteView[]>(
      `${this.base(tableId)}/invites/${accountId}`,
      this.as(tableId),
    );
  }

  mySessions(): Observable<SessionView[]> {
    return this.http.get<SessionView[]>('/accounts/me/sessions');
  }

  revokeSession(sessionId: string): Observable<Done> {
    return this.http.delete<Done>(`/accounts/me/sessions/${sessionId}`);
  }

  logoutOthers(request: PasswordConfirm): Observable<Done> {
    return this.http.post<Done>('/accounts/me/logout-others', request);
  }

  changePassword(request: PasswordChange): Observable<Done> {
    return this.http.post<Done>('/accounts/me/password', request);
  }

  newRecoveryCode(request: PasswordConfirm): Observable<RecoveryCode> {
    return this.http.post<RecoveryCode>('/accounts/me/recovery', request);
  }

  /** Passa o assento de convidado desta mesa para a conta logada (o token de convidado morre no servidor). */
  claimSeat(tableId: string): Observable<TableView> {
    return this.http.post<TableView>(`${this.base(tableId)}/claim`, null, this.as(tableId));
  }

  table(tableId: string): Observable<TableView> {
    return this.http.get<TableView>(this.base(tableId), this.as(tableId));
  }

  rules(tableId: string): Observable<RulesView> {
    return this.http.get<RulesView>(`${this.base(tableId)}/rules`, this.as(tableId));
  }

  /** A campanha inteira para o anfitrião; a visão do que o `olhar` mostra para o jogador. */
  campaign(tableId: string): Observable<Campaign | CampaignView> {
    return this.http.get<Campaign | CampaignView>(
      `${this.base(tableId)}/campaign`,
      this.as(tableId),
    );
  }

  /** O Livro da mesa: o que o grupo já conheceu do mundo, igual para todos os papéis. */
  book(tableId: string): Observable<BookView> {
    return this.http.get<BookView>(`${this.base(tableId)}/book`, this.as(tableId));
  }

  events(tableId: string, query: EventsQuery): Observable<EventsView> {
    const params = new HttpParams()
      .set('since', query.since)
      .set('since_talk', query.sinceTalk)
      .set('since_chat', query.sinceChat)
      .set('since_speaking', query.sinceSpeaking)
      .set('since_draft', query.sinceDraft)
      .set('wait', query.wait);
    return this.http.get<EventsView>(`${this.base(tableId)}/events`, {
      ...this.as(tableId),
      params,
    });
  }

  /** Manda uma mensagem ao chat da mesa (só para o grupo; não passa pelo motor nem pelo mestre de IA). */
  postChat(tableId: string, request: ChatRequest): Observable<ChatMessageView> {
    return this.http.post<ChatMessageView>(`${this.base(tableId)}/chat`, request, this.as(tableId));
  }

  command(tableId: string, request: CommandRequest): Observable<CommandResult> {
    return this.http.post<CommandResult>(
      `${this.base(tableId)}/commands`,
      request,
      this.as(tableId),
    );
  }

  /** A vida que os atributos escolhidos dariam (`max_hp` vazio se a fórmula sorteia); não grava nada. */
  previewCharacter(
    tableId: string,
    request: CharacterPreviewRequest,
  ): Observable<CharacterPreview> {
    return this.http.post<CharacterPreview>(
      `${this.base(tableId)}/character-preview`,
      request,
      this.as(tableId),
    );
  }

  /** Grava campos da ficha do seu personagem; só os enviados mudam (`''` limpa o campo). */
  editSheet(tableId: string, characterId: string, request: SheetEdit): Observable<CommandResult> {
    return this.http.put<CommandResult>(
      `${this.base(tableId)}/characters/${characterId}/sheet`,
      request,
      this.as(tableId),
    );
  }

  /** Troca o inventário do seu personagem pela lista enviada. */
  editInventory(
    tableId: string,
    characterId: string,
    request: InventoryEdit,
  ): Observable<CommandResult> {
    return this.http.put<CommandResult>(
      `${this.base(tableId)}/characters/${characterId}/inventory`,
      request,
      this.as(tableId),
    );
  }

  /** Inicia, pausa, retoma ou encerra a partida (só o anfitrião); devolve a mesa como ele a vê. */
  lifecycle(tableId: string, request: LifecycleRequest): Observable<TableView> {
    return this.http.post<TableView>(`${this.base(tableId)}/lifecycle`, request, this.as(tableId));
  }

  say(tableId: string, request: SayRequest): Observable<SayResult> {
    return this.http.post<SayResult>(`${this.base(tableId)}/say`, request, this.as(tableId));
  }

  /** Fala com um NPC pela conversa livre: o LLM escolhe o tópico e dá a voz, o servidor valida (`POST /talk`). */
  talk(tableId: string, request: TalkRequest): Observable<TalkResult> {
    return this.http.post<TalkResult>(`${this.base(tableId)}/talk`, request, this.as(tableId));
  }

  /** A conversa do grupo com um NPC: os tópicos abertos e o histórico (pública, igual para todos). */
  conversation(tableId: string, npcId: string): Observable<ConversationView> {
    return this.http.get<ConversationView>(
      `${this.base(tableId)}/npcs/${encodeURIComponent(npcId)}/conversation`,
      this.as(tableId),
    );
  }

  /** Pergunta ao copiloto (só o anfitrião): a resposta volta só para quem perguntou. */
  copilot(tableId: string, request: CopilotRequest): Observable<CopilotAnswer> {
    return this.http.post<CopilotAnswer>(
      `${this.base(tableId)}/copilot`,
      request,
      this.as(tableId),
    );
  }

  // --- editor de campanhas (só da máquina do servidor; de fora, ou com `--sem-editor`, o servidor responde 404) ----------------------------------

  /** As campanhas da pasta, com `writable` falso nas que já têm mesa. */
  editorCampaigns(): Observable<EditorCampaign[]> {
    return this.http.get<EditorCampaign[]>('/editor/campaigns');
  }

  /** A campanha inteira, para editar. */
  editorCampaign(id: string): Observable<Campaign> {
    return this.http.get<Campaign>(`/editor/campaigns/${encodeURIComponent(id)}`);
  }

  /** Confere a campanha como ela está agora; nunca grava. */
  editorValidate(campaign: Campaign): Observable<ValidationReport> {
    return this.http.post<ValidationReport>('/editor/validate', { campaign });
  }

  /**
   * Pede ao mestre de IA um rascunho de campanha a partir de uma ideia; nunca grava. Pode levar um minuto ou mais, e
   * desinscrever cancela o pedido deste lado (o servidor termina a geração sozinho).
   */
  editorGenerate(idea: string): Observable<CampaignDraft> {
    const body: GenerateRequest = { idea };
    return this.http.post<CampaignDraft>('/editor/generate', body);
  }

  /** Finaliza uma campanha nova; o servidor a valida de novo e só grava sem erro. O rascunho de que ela veio some. */
  editorCreate(campaign: Campaign, draft: DraftRef | null): Observable<EditorCampaign> {
    return this.http.post<EditorCampaign>('/editor/campaigns', { campaign, draft });
  }

  /** Finaliza de novo uma campanha que nenhuma mesa usa. `from` diz de que versão e de que rascunho ela veio. */
  editorUpdate(
    id: string,
    campaign: Campaign,
    from: Omit<SaveRequest, 'campaign'>,
  ): Observable<EditorCampaign> {
    return this.http.put<EditorCampaign>(`/editor/campaigns/${encodeURIComponent(id)}`, {
      campaign,
      ...from,
    });
  }

  /** Os rascunhos de campanha guardados no servidor, o mais recente primeiro. */
  editorDrafts(): Observable<DraftSummary[]> {
    return this.http.get<DraftSummary[]>('/editor/drafts');
  }

  /** Um rascunho inteiro, para continuar. */
  editorDraft(id: string): Observable<SavedDraft> {
    return this.http.get<SavedDraft>(`/editor/drafts/${encodeURIComponent(id)}`);
  }

  /**
   * Começa um rascunho; `from` é a campanha finalizada que ele muda, ou `null` se é uma nova. O `id` é escolhido aqui: repetir o
   * pedido cuja resposta se perdeu não cria um segundo.
   */
  editorCreateDraft(
    id: string,
    campaign: Campaign,
    from: { campaign_id: string; base_version: string } | null,
  ): Observable<DraftSummary> {
    return this.http.post<DraftSummary>('/editor/drafts', { id, campaign, ...from });
  }

  /** Salva o rascunho por cima da `revision` que esta aba conhece. */
  editorSaveDraft(id: string, campaign: Campaign, revision: number): Observable<DraftSummary> {
    return this.http.put<DraftSummary>(`/editor/drafts/${encodeURIComponent(id)}`, {
      campaign,
      revision,
    });
  }

  /** Apaga um rascunho de vez; com `revision`, só se ninguém o salvou depois dela. */
  editorDeleteDraft(id: string, revision?: number): Observable<DraftDeleted> {
    return this.http.delete<DraftDeleted>(`/editor/drafts/${encodeURIComponent(id)}`, {
      params: revision === undefined ? {} : { revision },
    });
  }

  /** As mesas deste servidor que usam a campanha (a lista de quem manda no servidor, não a do navegador). */
  editorTables(campaignId: string): Observable<EditorTable[]> {
    return this.http.get<EditorTable[]>(
      `/editor/campaigns/${encodeURIComponent(campaignId)}/tables`,
    );
  }

  /** Arquiva a mesa: sai do jogo e da lista, mas o estado e o log ficam e dá para restaurá-la. */
  editorArchiveTable(tableId: string): Observable<EditorTableClosed> {
    return this.http.delete<EditorTableClosed>(`/editor/tables/${encodeURIComponent(tableId)}`);
  }

  /** As mesas arquivadas da campanha, a mais recente primeiro. */
  editorArchivedTables(campaignId: string): Observable<ArchivedTable[]> {
    return this.http.get<ArchivedTable[]>(
      `/editor/campaigns/${encodeURIComponent(campaignId)}/archived-tables`,
    );
  }

  /** Traz de volta uma mesa arquivada (os tokens e o convite de antes voltam a valer). */
  editorRestoreTable(tableId: string): Observable<EditorTable> {
    return this.http.post<EditorTable>(
      `/editor/archived-tables/${encodeURIComponent(tableId)}/restore`,
      null,
    );
  }

  /** Apaga de vez uma mesa arquivada, com o histórico. Não tem volta. */
  editorPurgeTable(tableId: string): Observable<EditorTableClosed> {
    return this.http.delete<EditorTableClosed>(
      `/editor/archived-tables/${encodeURIComponent(tableId)}`,
    );
  }

  /** O histórico (o log inteiro) de uma mesa arquivada. */
  editorTableHistory(tableId: string): Observable<ArchivedLog> {
    return this.http.get<ArchivedLog>(`/editor/archived-tables/${encodeURIComponent(tableId)}/log`);
  }

  /** Reemite o acesso do anfitrião: token e convite novos; os antigos deixam de valer. */
  editorHostAccess(tableId: string): Observable<HostAccess> {
    return this.http.post<HostAccess>(
      `/editor/tables/${encodeURIComponent(tableId)}/host-access`,
      null,
    );
  }

  /** Os sistemas de regras que uma campanha pode citar. */
  editorSystems(): Observable<SystemInfo[]> {
    return this.http.get<SystemInfo[]>('/editor/systems');
  }

  /** As regras de um sistema (armas, habilidades...). */
  editorSystem(id: string): Observable<RulesView> {
    return this.http.get<RulesView>(`/editor/systems/${encodeURIComponent(id)}`);
  }

  /** O que o jogador e o LLM veem da campanha. */
  editorPreview(campaign: Campaign): Observable<PreviewView> {
    return this.http.post<PreviewView>('/editor/preview', { campaign });
  }

  /** Testa uma regra numa situação de exemplo, com o motor de verdade; não grava nada. */
  editorRuleTrial(
    campaign: Campaign,
    trial: Omit<RuleTrialRequest, 'campaign'>,
  ): Observable<RuleTrialView> {
    return this.http.post<RuleTrialView>('/editor/rule-trial', { campaign, ...trial });
  }

  /** A vida que o sistema da campanha daria a um NPC com estes atributos e recursos de partida (não grava nada). */
  editorNpcLife(
    campaign: Campaign,
    attributes: Record<string, number>,
    resources: Record<string, number>,
  ): Observable<CharacterPreview> {
    return this.http.post<CharacterPreview>('/editor/npc-life', {
      campaign,
      attributes,
      resources,
    });
  }

  /** A configuração do LLM desta máquina: de onde ele vem e se há chave. A chave nunca volta. */
  editorLlmSettings(): Observable<LlmSettingsView> {
    return this.http.get<LlmSettingsView>('/editor/settings/llm');
  }

  /** Guarda URL, modelo e tempo; a chave só muda se vier uma (ausente mantém a atual). */
  editorSaveLlmSettings(request: LlmSettingsUpdate): Observable<LlmSettingsView> {
    return this.http.put<LlmSettingsView>('/editor/settings/llm', request);
  }

  /** Apaga o que a tela guardou, chave inclusive: volta ao que vier do ambiente, se houver. */
  editorClearLlmSettings(): Observable<LlmSettingsView> {
    return this.http.delete<LlmSettingsView>('/editor/settings/llm');
  }

  /** Apaga só a chave guardada. */
  editorClearLlmKey(): Observable<LlmSettingsView> {
    return this.http.delete<LlmSettingsView>('/editor/settings/llm/key');
  }

  /** Uma chamada curta ao LLM em uso; a resposta é uma frase fixa. */
  editorTestLlm(): Observable<LlmTestResult> {
    return this.http.post<LlmTestResult>('/editor/settings/llm/test', null);
  }

  private base(tableId: string): string {
    return `/tables/${encodeURIComponent(tableId)}`;
  }

  private as(tableId: string): { context: HttpContext } {
    return { context: new HttpContext().set(TABLE, tableId) };
  }
}
