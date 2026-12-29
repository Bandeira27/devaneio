import {
  DestroyRef,
  Injectable,
  InjectionToken,
  computed,
  inject,
  linkedSignal,
  signal,
} from '@angular/core';
import { Subject, firstValueFrom, takeUntil } from 'rxjs';
import type { DraftRef } from '@contract/api_requests';
import type {
  Campaign,
  DraftSummary,
  EditorCampaign,
  PreviewView,
  Resource,
  RuleCycle,
  ActionPhrase,
  RulePhrase,
  RulesView,
  SystemInfo,
  ValidationIssue,
  ValidationReport,
} from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { ApiFailure, messageOf } from '@core/api/api-failure';
import { NEW_CAMPAIGN } from '@core/catalog/created-campaign';
import {
  addBeat,
  addFact,
  addLore,
  addFaction,
  addLocation,
  addNpc,
  addResource,
  addSheetField,
  emptyCampaign,
  FORMULA_NAME,
  freeId,
  idsOf,
  moveAt,
  removeItem,
  renameId,
  replaceAt,
  type ItemKind,
} from '@shared/game/campaign-edit';
import { entriesOf } from '@shared/game/campaign-index';
import { linkItems, unlinkItems, type ItemRef, type LinkGroup } from '@shared/game/links';
import { slugify, uniqueId } from '@shared/game/names';
import { addAction } from '@shared/game/action-edit';
import { addRule, reactingTo, type Choices } from '@shared/game/rule-edit';
import { vocabulary, type RuleVocabulary } from './components/rule-vocabulary';
import type { LoadState } from '@shared/game/load-state';
import { Toasts } from '@shared/ui/toast/toasts';
import { EditorSave, type SaveOutcome } from './editor-save';
import { SECTIONS, type ListName } from './editor-sections';
import { EditorTables } from './editor-tables';
import { RequestSequence } from './request-sequence';

/**
 * Quanto esperar sem mudanças (ms) antes de o servidor conferir a campanha. Cada conferência leva a campanha inteira: com menos
 * que isto, quem digita devagar pede uma por letra. Sair do campo ou clicar confere na hora (`checkNow`).
 */
export const VALIDATE_DELAY = new InjectionToken<number>('VALIDATE_DELAY', {
  providedIn: 'root',
  factory: () => 1500,
});
export { NEW_CAMPAIGN };

/** Um item de uma lista da campanha, pelo tipo e pelo id (os ids são únicos dentro do tipo). */
const key = (kind: ItemKind, id: string): string => `${kind}:${id}`;

/**
 * O estado do editor de uma campanha: o que está sendo editado, a conferência do servidor, e salvar. A campanha é um
 * valor que se troca inteiro a cada edição (as funções de `campaign-edit` são puras); o servidor é quem valida, e
 * cada edição agenda uma conferência depois de uma pausa. Respostas atrasadas de conferências antigas são ignoradas.
 */
@Injectable()
export class EditorStore {
  private readonly api = inject(ApiClient);
  private readonly toasts = inject(Toasts);
  private readonly tables = inject(EditorTables);
  private readonly saver = inject(EditorSave);
  private readonly delay = inject(VALIDATE_DELAY);

  readonly state = signal<LoadState>('loading');
  readonly loadError = signal('');
  readonly campaign = signal<Campaign | null>(null);
  /** O id com que a campanha está gravada, ou `null` se é nova (ou uma cópia que ainda não foi gravada). */
  readonly savedId = signal<string | null>(null);
  /** A campanha pode ser regravada? Falso quando alguma mesa a usa. */
  readonly writable = signal(true);
  /** A versão finalizada de que esta edição partiu: o servidor avisa se outra aba a trocou. Vazia numa campanha nova. */
  readonly baseVersion = signal('');
  /** O rascunho aberto, como estava no servidor ao abrir; quem o salva dali em diante é o `EditorAutosave`. */
  readonly openedDraft = signal<DraftSummary | null>(null);
  readonly systems = signal<SystemInfo[]>([]);
  readonly rules = signal<RulesView | null>(null);
  readonly report = signal<ValidationReport | null>(null);
  readonly validating = signal(false);
  /** A última remoção, para o aviso com "Desfazer" (some na próxima edição). */
  readonly removed = signal<{
    message: string;
    before: Campaign;
    autoBefore: ReadonlySet<string>;
  } | null>(null);
  readonly saving = this.saver.saving;
  readonly saveError = this.saver.error;
  readonly justSaved = signal(false);
  /** A conferência não chegou ao servidor (rede, servidor fora): não é erro da campanha, e dá para tentar de novo. */
  readonly checkError = signal('');
  /** O editor não atende este pedido (servidor com `--sem-editor`, ou o app aberto de fora da máquina do servidor)? */
  readonly unavailable = signal(false);
  /** A prévia do que cada um enxerga (jogador, LLM, copiloto), ou `null` até ser pedida. */
  readonly preview = signal<PreviewView | null>(null);
  readonly previewing = signal(false);
  readonly previewError = signal('');
  private readonly previewOf = signal('');
  private readonly previews = new RequestSequence();
  /** A prévia é de antes das últimas alterações? */
  readonly previewStale = computed(
    () => this.preview() !== null && this.previewOf() !== JSON.stringify(this.campaign()),
  );

  /** Os itens cujo id ainda acompanha o nome (chave `tipo:id`); um sinal, porque a tela mostra a dica dele. */
  private readonly auto = signal<ReadonlySet<string>>(new Set());
  private readonly savedText = signal('');
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Há uma conferência marcada que ainda não saiu: a pessoa pode estar digitando. */
  readonly waiting = signal(false);
  /** Avisa que a conferência em curso é de uma campanha que já mudou. */
  private readonly outdated = new Subject<void>();
  private readonly validations = new RequestSequence();
  /** O id da campanha nova acompanha o título até o autor escrevê-lo à mão. */
  private readonly autoCampaignId = signal(false);

  /** Só para ler: já gravada e com mesa usando-a (a saída é editar uma cópia). */
  readonly locked = computed(() => !this.isNew() && !this.writable());
  readonly isNew = computed(() => this.savedId() === null);
  /** A campanha nova nasceu de "Editar uma cópia": a nota fixa lembra de escolher o título (o toast some sozinho). */
  readonly copying = signal(false);
  readonly dirty = computed(() => {
    const campaign = this.campaign();
    return campaign !== null && JSON.stringify(campaign) !== this.savedText();
  });
  /**
   * Uma campanha nova em branco, ainda sem nenhuma edição: o servidor já aponta o que falta, mas isso não é "erro" do
   * autor, que ainda nem começou. Os erros só aparecem depois da primeira edição.
   */
  readonly pristine = signal(false);
  readonly errors = computed(() => (this.pristine() ? [] : (this.report()?.errors ?? [])));
  readonly findings = computed(() => this.report()?.findings ?? []);
  /** Por que não dá para salvar agora (texto), ou `''` se dá. */
  readonly saveBlock = computed(() => {
    if (this.saving()) {
      return 'Finalizando…';
    }
    if (this.locked()) {
      return 'Edite uma cópia para poder finalizar.';
    }
    if (this.checkError() !== '') {
      return 'Não consegui conferir a campanha agora: tente conferir de novo.';
    }
    if (this.validating() || this.report() === null) {
      return 'Conferindo a campanha…';
    }
    if (this.pristine() && (this.report()?.errors.length ?? 0) > 0) {
      return 'Preencha a campanha para poder finalizá-la.';
    }
    if (this.errors().length > 0) {
      return `Corrija ${this.errors().length === 1 ? 'o erro' : 'os ' + this.errors().length + ' erros'} antes de finalizar.`;
    }
    if (!this.isNew() && !this.dirty()) {
      return this.justSaved() ? 'Campanha finalizada.' : 'Nada mudou desde que ela foi finalizada.';
    }
    return '';
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  /**
   * Abre uma campanha da pasta, uma em branco (`nova`), uma cópia (`nova` com `copyOf`) ou um rascunho (`draftId`). Uma campanha
   * que tem rascunho abre nele, sem perguntar; se ela ganhou mesa, só pela lista de rascunhos, que o abre como cópia.
   */
  async load(campaignId: string, copyOf = '', draftId = ''): Promise<void> {
    this.state.set('loading');
    this.loadError.set('');
    try {
      const [systems, list] = await Promise.all([
        firstValueFrom(this.api.editorSystems()),
        firstValueFrom(this.api.editorCampaigns()),
      ]);
      this.systems.set(systems);
      const draft = draftId || (await this.draftOf(campaignId, list));
      if (draft !== '') {
        await this.openDraft(draft, list);
      } else if (campaignId === NEW_CAMPAIGN) {
        await this.openNew(copyOf, list);
      } else {
        // A lista já veio: se a campanha mudar no meio, a versão fica velha e o servidor só avisa a mais.
        const listed = list.find((c) => c.id === campaignId);
        const campaign = await firstValueFrom(this.api.editorCampaign(campaignId));
        this.start(campaign, campaignId, listed?.writable ?? true);
        this.baseVersion.set(listed?.version ?? '');
      }
      await this.loadRules();
      await this.tables.load(this.savedId(), this.writable());
      this.state.set('ready');
      this.scheduleValidation(0);
    } catch (error) {
      this.unavailable.set(
        error instanceof ApiFailure &&
          error.status === 404 &&
          error.code !== 'draft_not_found' &&
          campaignId === NEW_CAMPAIGN,
      );
      this.loadError.set(messageOf(error));
      this.state.set('failed');
    }
  }

  /** O rascunho de uma campanha que ainda se pode finalizar, ou `''`. */
  private async draftOf(campaignId: string, list: EditorCampaign[]): Promise<string> {
    if (campaignId === NEW_CAMPAIGN || list.find((c) => c.id === campaignId)?.writable === false) {
      return '';
    }
    const drafts = await firstValueFrom(this.api.editorDrafts());
    return drafts.find((draft) => draft.campaign_id === campaignId)?.id ?? '';
  }

  private async openDraft(id: string, list: EditorCampaign[]): Promise<void> {
    const { draft, campaign } = await firstValueFrom(this.api.editorDraft(id));
    // O servidor guarda o rascunho sem conferir: o que faltar (um campo que nasceu depois dele) vale o de uma campanha em branco.
    const whole = { ...emptyCampaign('nova-campanha', ''), ...campaign } as Campaign;
    // Salvo depois de virar cópia, ele já tem outro identificador.
    const copy = draft.state === 'locked' && whole.id === draft.campaign_id;
    const taken = list.map((c) => c.id);
    this.start(
      copy
        ? { ...whole, id: uniqueId(`${whole.id}-copia`, taken), title: copyTitle(whole.title) }
        : whole,
      draft.state === 'ready' || draft.state === 'overtaken' ? draft.campaign_id : null,
      true,
    );
    this.savedText.set(''); // é um rascunho: há o que finalizar, mesmo que seja igual à campanha
    this.baseVersion.set(this.savedId() === null ? '' : (draft.base_version ?? ''));
    this.openedDraft.set(draft);
    this.copying.set(copy);
  }

  /** Abre um rascunho gerado pela IA como campanha nova ainda não gravada: o roteiro o confere e o autor revisa. */
  adoptDraft(campaign: Campaign): void {
    this.start(campaign, null, true);
    this.savedText.set(''); // nada foi finalizado: há o que salvar, como em qualquer campanha nova com edições
    this.scheduleValidation(0);
  }

  /** Volta ao formulário em branco de uma campanha nova (descarta o rascunho gerado). */
  discardDraft(): void {
    this.resetBlank();
    this.scheduleValidation(0);
  }

  private resetBlank(): void {
    this.start(emptyCampaign('nova-campanha', 'Nova campanha'), null, true);
    this.autoCampaignId.set(true);
    this.pristine.set(true);
  }

  private async openNew(copyOf: string, list: EditorCampaign[]): Promise<void> {
    if (copyOf === '') {
      this.resetBlank();
      return;
    }
    const source = await firstValueFrom(this.api.editorCampaign(copyOf));
    const id = uniqueId(
      `${source.id}-copia`,
      list.map((c) => c.id),
    );
    this.start({ ...source, id, title: copyTitle(source.title) }, null, true);
  }

  private start(campaign: Campaign, savedId: string | null, writable: boolean): void {
    this.campaign.set(campaign);
    this.savedId.set(savedId);
    this.writable.set(writable);
    this.report.set(null);
    this.checkError.set('');
    this.saveError.set('');
    this.removed.set(null); // desfazer uma remoção traria de volta a campanha de antes
    this.justSaved.set(false);
    this.pristine.set(false);
    this.preview.set(null);
    this.previewError.set('');
    this.copying.set(false);
    this.baseVersion.set('');
    this.openedDraft.set(null);
    this.previews.invalidate(); // uma prévia pedida para a campanha anterior não vale mais
    this.previewing.set(false);
    this.autoCampaignId.set(false);
    this.auto.set(new Set());
    this.savedText.set(JSON.stringify(campaign));
  }

  private async loadRules(): Promise<void> {
    const id = this.campaign()?.rules_id ?? '';
    try {
      this.rules.set(id === '' ? null : await firstValueFrom(this.api.editorSystem(id)));
    } catch (error) {
      if (!(error instanceof ApiFailure && error.status === 404)) {
        throw error;
      }
      this.rules.set(null); // sistema que não existe: o validador diz, e as armas ficam sem lista
    }
  }

  // --- edição ---------------------------------------------------------------------

  /** Troca a campanha por uma versão nova e agenda a conferência. */
  update(change: (campaign: Campaign) => Campaign): void {
    const current = this.campaign();
    if (current === null) {
      return;
    }
    const next = change(current);
    this.campaign.set(next);
    this.pristine.set(false);
    this.removed.set(null); // qualquer edição encerra o desfazer da remoção anterior (quem remove o põe de volta depois)
    this.justSaved.set(false);
    if (next.rules_id !== current.rules_id) {
      void this.loadRules().catch(() => this.rules.set(null));
    }
    this.scheduleValidation(this.delay);
  }

  /** Muda o título; numa campanha nova em branco, o identificador acompanha o título até ser escrito à mão. */
  setTitle(title: string): void {
    const auto = this.autoCampaignId();
    this.update((c) => ({ ...c, title, id: auto ? slugify(title, 'campanha') : c.id }));
  }

  /** O autor escreveu o identificador da campanha: ele deixa de acompanhar o título. */
  setCampaignId(id: string): void {
    this.autoCampaignId.set(false);
    this.update((c) => ({ ...c, id }));
  }

  /**
   * Acrescenta um item ao fim da lista do tipo (com o nome padrão, se não vier um) e devolve a posição dele, ou `null`
   * sem campanha aberta. O id acompanha o nome até o autor escrevê-lo à mão.
   */
  add(kind: ItemKind, name?: string): number | null {
    return this.create(kind, name, (campaign) => campaign);
  }

  /**
   * Acrescenta um item já ligado a `to`, numa edição só. Com `reversed`, a ligação vai do novo para `to` (o marco novo
   * vem antes dele).
   */
  addLinked(kind: ItemKind, name: string, to: ItemRef, reversed = false): number | null {
    return this.create(kind, name, (campaign, created) =>
      reversed ? linkItems(campaign, created, to) : linkItems(campaign, to, created),
    );
  }

  /** Acrescenta uma regra que reage à mudança de um recurso, numa edição só. */
  addReaction(resource: Resource): number | null {
    return this.create(
      'rule',
      `Quando ${resource.name || resource.id} mudar`,
      (campaign, created) => ({
        ...campaign,
        rules: campaign.rules.map((r) =>
          r.id === created.id ? reactingTo(r, resource.id, { campaign, ...this.ruleChoices() }) : r,
        ),
      }),
    );
  }

  /**
   * Liga dois itens que já existem (o que cada par quer dizer está em `linkItems`). Com `message`, oferece desfazer: é o caso
   * do mapa, onde é fácil errar o cartão.
   */
  link(from: ItemRef, to: ItemRef, message = ''): void {
    const before = this.campaign();
    this.update((c) => linkItems(c, from, to));
    if (message !== '' && before !== null) {
      this.offerUndo(message, before);
    }
  }

  /** Desfaz uma ligação e oferece voltar atrás, como quem remove um item. */
  unlink(ref: ItemRef, group: LinkGroup['id'], other: ItemRef, message: string): void {
    const before = this.campaign();
    if (before !== null) {
      this.update((c) => unlinkItems(c, ref, group, other));
      this.offerUndo(message, before);
    }
  }

  private create(
    kind: ItemKind,
    name: string | undefined,
    connect: (campaign: Campaign, created: ItemRef) => Campaign,
  ): number | null {
    const current = this.campaign();
    if (current === null) {
      return null;
    }
    const next = this.withNew(current, kind, name);
    const created = entriesOf(next, kind).at(-1);
    if (created === undefined) {
      return null;
    }
    this.setAuto(key(kind, created.id), true);
    this.update(() => connect(next, { kind, id: created.id }));
    return created.position;
  }

  private withNew(campaign: Campaign, kind: ItemKind, name?: string): Campaign {
    switch (kind) {
      case 'location':
        return addLocation(campaign, name);
      case 'npc':
        return addNpc(campaign, name);
      case 'faction':
        return addFaction(campaign, name);
      case 'beat':
        return addBeat(campaign, name);
      case 'fact':
        return addFact(campaign, name);
      case 'lore':
        return addLore(campaign, name);
      case 'sheet':
        return addSheetField(campaign, name);
      case 'resource':
        return addResource(campaign, name, this.systemNames());
      case 'rule':
        return addRule(campaign, this.ruleChoices(), this.systemRuleIds(), name);
      case 'action':
        return addAction(campaign, this.ruleChoices(), this.systemActionIds(), name);
    }
  }

  /**
   * Remove um item e guarda a campanha de antes para **desfazer** (em vez de perguntar antes): `message` diz o que foi
   * removido e o que some junto. O desfazer vale até a próxima edição; depois dela, o aviso some.
   */
  remove(kind: ItemKind, id: string, message: string): void {
    const before = this.campaign();
    const autoBefore = this.auto();
    this.setAuto(key(kind, id), false);
    this.update((c) => removeItem(c, kind, id));
    if (before !== null) {
      this.removed.set({ message, before, autoBefore });
    }
  }

  /**
   * Oferece desfazer uma edição que já foi aplicada (desfazer uma ligação, tirar a conversa de um NPC): `before` é a campanha de
   * antes dela. Vale como o desfazer de `remove`, até a próxima edição.
   */
  offerUndo(message: string, before: Campaign): void {
    this.removed.set({ message, before, autoBefore: this.auto() });
  }

  /** Volta a campanha ao que era antes da última remoção. */
  undoRemove(): void {
    const removed = this.removed();
    if (removed === null) {
      return;
    }
    this.update(() => removed.before);
    this.auto.set(removed.autoBefore); // o id volta a acompanhar o nome, como antes
  }

  /** Muda o nome de um item; enquanto o id dele ainda é o gerado, o id acompanha o nome (e as referências também). */
  rename(kind: ItemKind, id: string, name: string, apply: (c: Campaign) => Campaign): void {
    const current = this.campaign();
    if (current === null) {
      return;
    }
    let next = apply(current);
    if (this.auto().has(key(kind, id))) {
      const reserved =
        { resource: this.systemNames(), rule: this.systemRuleIds() }[kind as string] ?? [];
      const fresh = freeId(next, kind, name, id, reserved);
      if (fresh !== id) {
        next = renameId(next, kind, id, fresh);
        this.setAuto(key(kind, id), false);
        this.setAuto(key(kind, fresh), true);
      }
    }
    this.update(() => next);
  }

  /**
   * O autor escreveu o id à mão: ele deixa de acompanhar o nome e as referências seguem o id novo. Devolve a frase do
   * problema (e não muda nada) se o id está vazio ou já é de outro item do mesmo tipo.
   */
  setId(kind: ItemKind, id: string, value: string): string {
    const current = this.campaign();
    if (current === null || value === id) {
      return '';
    }
    if (value === '') {
      return 'O identificador não pode ficar vazio.';
    }
    if (idsOf(current, kind).includes(value)) {
      return 'Já existe outro item com esse identificador.';
    }
    if (kind === 'resource' && !FORMULA_NAME.test(value)) {
      return 'Use letras maiúsculas sem acento, números e _, começando por letra.';
    }
    if (kind === 'resource' && this.systemNames().includes(value)) {
      return 'Esse nome já é de um atributo ou recurso do sistema.';
    }
    this.setAuto(key(kind, id), false);
    this.update((c) => renameId(c, kind, id, value));
    return '';
  }

  /** Os ids de atributos e recursos do sistema escolhido: um recurso da campanha não pode repetir nenhum deles. */
  systemNames(): string[] {
    const rules = this.rules();
    return rules === null
      ? []
      : [...rules.attributes.map((a) => a.id), ...rules.resources.map((r) => r.id)];
  }

  /** Os ids das regras do sistema (vêm nas frases da conferência): uma regra da campanha não pode repetir nenhum. */
  systemRuleIds(): string[] {
    return (this.knownRules() ?? []).filter((r) => r.origin === 'system').map((r) => r.id);
  }

  /**
   * As frases e os ciclos da última conferência que conseguiu ler a estrutura. Quando ela não lê (`null`, "não sei"),
   * fica o que se sabia antes, em vez de a tela dizer que não há regras nem ciclos.
   */
  readonly knownRules = linkedSignal<ValidationReport | null, RulePhrase[] | null>({
    source: this.report,
    computation: (report, previous) => report?.rules ?? previous?.value ?? null,
  });
  readonly knownCycles = linkedSignal<ValidationReport | null, RuleCycle[] | null>({
    source: this.report,
    computation: (report, previous) => report?.cycles ?? previous?.value ?? null,
  });

  /** O que uma regra pode citar: as habilidades, os atributos e os itens do sistema e os recursos que todos veem, do sistema e da campanha. */
  ruleChoices(): Omit<Choices, 'campaign'> {
    const rules = this.rules();
    const all = [...(rules?.resources ?? []), ...(this.campaign()?.resources ?? [])];
    return {
      skills: (rules?.skills ?? []).map((s) => s.id),
      publicResources: all.filter((r) => r.visible_to === 'all').map((r) => r.id),
      attributes: (rules?.attributes ?? []).map((a) => a.id),
      items: (rules?.weapons ?? []).map((w) => w.id),
    };
  }

  /** O que uma regra ou condição pode citar, com a campanha (as lacunas só oferecem o que existe). */
  readonly conditionChoices = computed<Choices | null>(() => {
    const campaign = this.campaign();
    return campaign === null ? null : { campaign, ...this.ruleChoices() };
  });

  /** As palavras das lacunas (lugares, NPCs, recursos...), da campanha e do sistema dela. */
  readonly vocabulary = computed<RuleVocabulary | null>(() => {
    const campaign = this.campaign();
    return campaign === null ? null : vocabulary(campaign, this.rules());
  });

  /** Os eventos que afetam alguém ("essa pessoa"), como o servidor os diz no sistema carregado. */
  eventsWithActor(): readonly string[] {
    return this.rules()?.events_with_actor ?? [];
  }

  /** As frases das ações da última conferência (como `knownRules`: sem leitura nova, fica a de antes). */
  readonly knownActions = linkedSignal<ValidationReport | null, ActionPhrase[] | null>({
    source: this.report,
    computation: (report, previous) => report?.actions ?? previous?.value ?? null,
  });

  /** Os ids das ações do sistema: uma ação da campanha não pode repetir nenhum. */
  systemActionIds(): string[] {
    return (this.knownActions() ?? []).filter((a) => a.origin === 'system').map((a) => a.id);
  }

  /** A frase de uma ação, como o servidor a disse na última conferência, ou `''` (estrutura ainda incompleta). */
  actionPhraseOf(actionId: string): string {
    return this.knownActions()?.find((a) => a.id === actionId)?.phrase ?? '';
  }

  /** A frase de uma regra, como o servidor a disse na última conferência, ou `''` (estrutura ainda incompleta). */
  phraseOf(ruleId: string): string {
    return this.knownRules()?.find((r) => r.id === ruleId)?.phrase ?? '';
  }

  /** O ciclo de que a regra faz parte, segundo a última conferência, ou `null`. */
  cycleOf(ruleId: string): RuleCycle | null {
    return this.knownCycles()?.find((c) => c.rules.includes(ruleId)) ?? null;
  }

  /** O id acompanha o nome? (para a tela dizer que o id é automático.) */
  isAuto(kind: ItemKind, id: string): boolean {
    return this.auto().has(key(kind, id));
  }

  private setAuto(itemKey: string, on: boolean): void {
    this.auto.update((set) => {
      const next = new Set(set);
      if (on) {
        next.add(itemKey);
      } else {
        next.delete(itemKey);
      }
      return next;
    });
  }

  replaceIn<L extends ListName>(list: L, index: number, item: Campaign[L][number]): void {
    this.update((c) => ({ ...c, [list]: replaceAt(c[list] as unknown[], index, item) }));
  }

  moveIn(list: ListName, index: number, delta: -1 | 1): void {
    this.update((c) => ({ ...c, [list]: moveAt(c[list] as unknown[], index, delta) }));
  }

  // --- conferência ----------------------------------------------------------------

  private scheduleValidation(delay: number): void {
    clearTimeout(this.timer);
    this.validations.invalidate(); // qualquer resposta de uma conferência anterior deixa de valer já
    this.outdated.next(); // e o pedido, se ainda corre, é cancelado
    this.validating.set(true);
    this.waiting.set(true);
    this.timer = setTimeout(() => void this.validate(), delay);
  }

  /** Confere já a edição que ainda esperava: quem sai de um campo ou clica não está mais digitando. */
  checkNow(): void {
    if (this.waiting()) {
      this.scheduleValidation(0);
    }
  }

  private async validate(): Promise<void> {
    this.waiting.set(false);
    const campaign = this.campaign();
    if (campaign === null) {
      return;
    }
    const current = this.validations.begin();
    try {
      const report = await firstValueFrom(
        this.api.editorValidate(campaign).pipe(takeUntil(this.outdated)),
      );
      if (current()) {
        this.report.set(report);
        this.checkError.set('');
      }
    } catch (error) {
      if (current()) {
        this.report.set(null);
        this.checkError.set(messageOf(error)); // não é erro da campanha: dá para conferir de novo
      }
    } finally {
      if (current()) {
        this.validating.set(false);
      }
    }
  }

  /**
   * O que o servidor disse de um item (marco, fato, NPC, recurso ou regra): erros de integridade e avisos de autoria,
   * para aparecerem junto dele. O servidor diz de quais itens cada um fala (`about`), e é por isso que se acham; a
   * frase não se lê. Os erros de uma regra se acham também pelo caminho dela (`rules.N`) ou de um efeito
   * (`rules.N.do.M`, `rules.N.otherwise.M`, com o ramo do teste se for de um), e os de recurso aceitam os que moram numa regra, porque uma regra pode citar um recurso.
   */
  problemsOf(
    word: 'marco' | 'fato' | 'npc' | 'recurso' | 'regra',
    id: string,
  ): { errors: string[]; findings: { level: 'erro' | 'aviso'; text: string }[] } {
    const kind = ABOUT_KIND[word];
    const about = (items: { kind: string; id: string }[]): boolean =>
      items.some((item) => item.kind === kind && item.id === id);
    const rule =
      word === 'regra' ? (this.campaign()?.rules.findIndex((r) => r.id === id) ?? -1) : -1;
    const ofRule = (path: string): boolean =>
      rule >= 0 &&
      (path === `rules.${rule}` || new RegExp(`^rules\\.${rule}\\.(do|otherwise)\\.`).test(path));
    return {
      errors: this.errors()
        .filter((e) => (word === 'regra' ? ofRule(e.path) : about(e.about)))
        .map((e) => e.message),
      findings: this.findings().filter((f) => about(f.about)),
    };
  }

  /** Pede a prévia da campanha como está agora (o servidor recusa se ela tem erros). */
  async loadPreview(): Promise<void> {
    const campaign = this.campaign();
    if (campaign === null || this.previewing()) {
      return;
    }
    const current = this.previews.begin();
    this.previewing.set(true);
    this.previewError.set('');
    try {
      const preview = await firstValueFrom(this.api.editorPreview(campaign));
      if (current()) {
        this.preview.set(preview);
        this.previewOf.set(JSON.stringify(campaign)); // a campanha enviada, não a de agora: editar no meio deixa a prévia antiga
      }
    } catch (error) {
      if (current()) {
        this.previewError.set(messageOf(error));
      }
    } finally {
      if (current()) {
        this.previewing.set(false);
      }
    }
  }

  /** Confere de novo, sem esperar (depois de uma falha de conexão). */
  recheck(): void {
    this.scheduleValidation(0);
  }

  /** Onde mora cada erro, em palavras (`Locais › Floresta`), para a lista dizer em que seção e item o autor deve olhar. */
  readonly errorLines = computed(() => {
    const campaign = this.campaign();
    return this.errors().map((e) => {
      const cycle = campaign === null ? null : cycleLine(campaign, e);
      return (
        cycle ?? {
          where: campaign === null ? '' : whereIs(campaign, e.path),
          /** A seção do roteiro onde o erro mora (o caminho depois de `roteiro`), para a linha levar até ela. */
          section: sectionOf(e.path),
          message: e.message,
        }
      );
    });
  });

  /** As frases de erro de um campo (`locations.0.name`) ou de tudo dentro dele (`locations.0`). */
  errorAt(path: string): string {
    const found = this.errors().find((e) => e.path === path || e.path.startsWith(`${path}.`));
    return found?.message ?? '';
  }

  // --- finalizar ---------------------------------------------------------------------

  /** Prepara a campanha para ser finalizada como cópia: id novo, e a campanha passa a ser nova. */
  async startCopy(): Promise<boolean> {
    this.saveError.set('');
    try {
      const taken = (await firstValueFrom(this.api.editorCampaigns())).map((c) => c.id);
      this.savedId.set(null);
      this.baseVersion.set('');
      this.writable.set(true);
      this.update((c) => ({
        ...c,
        id: uniqueId(`${c.id}-copia`, taken),
        title: copyTitle(c.title),
      }));
      this.copying.set(true);
      this.toasts.show({ message: 'Agora é uma cópia.' });
      return true;
    } catch (error) {
      this.saveError.set(messageOf(error));
      return false;
    }
  }

  /**
   * Finaliza a campanha (se nada impede) e põe o estado da edição em dia com o que o servidor devolveu. `draft` é o rascunho que
   * deixa de existir; com `replaceNewer`, substitui o que outra aba finalizou depois.
   */
  async save(draft: DraftRef | null = null, replaceNewer = false): Promise<SaveOutcome> {
    const campaign = this.campaign();
    if (campaign === null || this.saveBlock() !== '') {
      return 'failed';
    }
    const from = {
      draft,
      base_version: this.baseVersion() || null,
      replace_newer: replaceNewer,
    };
    return this.saver.save(campaign, this.savedId(), from, (result) => {
      this.savedId.set(result.id);
      this.writable.set(result.writable);
      this.baseVersion.set(result.version);
      this.copying.set(false);
      this.savedText.set(JSON.stringify(campaign));
      this.justSaved.set(this.campaign() === campaign); // se o autor editou enquanto finalizava, ainda há o que salvar
    });
  }

  /** A navegação em curso é a que acompanha a campanha recém-finalizada para o endereço dela. */
  get navigatingAfterSave(): boolean {
    return this.saver.navigatingAfterSave;
  }
}

/** O título de uma cópia, sem repetir o "(cópia)" ao copiar uma cópia. */
function copyTitle(title: string): string {
  return title.endsWith('(cópia)') ? title : `${title} (cópia)`;
}

/** O tipo de item do servidor (`about`) de cada palavra que as telas usam. */
const ABOUT_KIND = {
  marco: 'beat',
  fato: 'fact',
  npc: 'npc',
  recurso: 'resource',
  regra: 'rule',
} as const;

/**
 * O lugar do roteiro de um erro, depois de `roteiro`: o item, quando ele tem endereço próprio (`npcs.2.name` → `npcs`,
 * `2`), ou a página da seção.
 */
function sectionOf(path: string): string[] {
  const [head, index] = path.split('.');
  if (head === 'starting_kit') {
    return ['ficha'];
  }
  const section = SECTIONS.find((s) => s.list === head);
  if (section === undefined) {
    return [];
  }
  return /^\d+$/.test(index ?? '') ? [section.path, index ?? ''] : [section.path];
}

/** O lugar de um erro: `Locais › Floresta` para `locations.1.name`, `Campanha` para os campos dela, ou `''`. */
function whereIs(campaign: Campaign, path: string): string {
  const [head, index] = path.split('.');
  if (head === undefined || head === '') {
    return '';
  }
  if (head === 'starting_kit') {
    return 'Ficha › Kit inicial';
  }
  const section = SECTIONS.find((s) => s.list === head);
  if (section === undefined) {
    return 'Campanha';
  }
  const list = campaign[section.list] as {
    name?: string;
    title?: string;
    text?: string;
    id: string;
  }[];
  const item = list[Number(index)];
  const label = section.title;
  return item === undefined
    ? label
    : `${label} › ${item.name || item.title || shorten(item.text) || item.id}`;
}

function shorten(text: string | undefined): string | undefined {
  return text === undefined ? undefined : text.length > 30 ? `${text.slice(0, 30)}…` : text;
}

/**
 * Os erros de ciclo do servidor (`rule_cycle`, `rule_ack_stale`) em palavras, levando à tela da regra a que o
 * caminho do erro (`rules.N`) aponta; `null` para os outros. A tela da regra mostra o ciclo e pede a confirmação;
 * aqui só se diz onde ir e quem está na roda.
 */
function cycleLine(
  campaign: Campaign,
  error: ValidationIssue,
): { where: string; section: string[]; message: string } | null {
  if (error.kind === 'general') {
    return null;
  }
  const index = /^rules\.(\d+)$/.test(error.path) ? Number(error.path.slice('rules.'.length)) : -1;
  const name = (id: string): string =>
    `“${campaign.rules.find((r) => r.id === id)?.name || '(sem nome)'}”`;
  const where = index < 0 ? 'Regras' : `Regras › ${name(campaign.rules[index]?.id ?? '')}`;
  const section = index < 0 ? ['regras'] : ['regras', String(index)];
  if (error.kind === 'rule_cycle') {
    const names = error.rules.filter((id) => campaign.rules.some((r) => r.id === id));
    return {
      where,
      section,
      message: `Regras em ciclo (${names.map(name).join(', ')}): confirme na tela da regra que o ciclo termina, ou mude um efeito.`,
    };
  }
  return {
    where,
    section,
    message: 'A regra confirma um ciclo que não existe mais: tire a confirmação na tela dela.',
  };
}
