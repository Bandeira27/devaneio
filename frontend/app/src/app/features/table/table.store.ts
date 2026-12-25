import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import type {
  Character,
  EventView,
  RulesView,
  TalkView,
  WeaponInfo,
} from '@contract/api_responses';
import type { LifecycleRequest } from '@contract/api_requests';
import type { ConversationView, TableView } from '@contract/api_responses';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { isRetryable, messageOf } from '@core/api/api-failure';
import { LiveFeed, LiveStatus } from '@core/live/live-feed';
import { TableLive } from '@core/live/table-live';
import { SessionStore } from '@core/session/session-store';
import {
  buildFeed,
  type FallScene,
  type FeedEvent,
  type FeedItem,
  type RollScene,
} from '@shared/game/feed';
import { revealTextLength } from '@shared/game/reveal';
import { llmNoticeOf } from '@shared/game/llm-notice';
import type { LoadState } from '@shared/game/load-state';
import { groupBookOf, hostBookOf, type Book } from '@shared/game/book';
import { hostViewOf } from '@shared/game/host';
import { plainNote, usableWeapons } from '@shared/game/rules';
import { TableActions } from './table.actions';
import { TableBook } from './table.book';
import { TableChat } from './table.chat';
import { DraftTracker } from './table.draft';
import { masterReading } from './table.master-reading';
import {
  blockedReasonOf,
  characterOf,
  connectionBlockOf,
  sceneFor,
  targetsOf,
  turnStatusOf,
} from './table.derived';
import { REVEAL_CLOCK, RevealQueue, FALL_HOLD_MS } from './table.reveal';

/** A chave da cena da caveira do grupo na derrota (não é de nenhum item do feed). */
const DEFEAT_KEY = 'defeat';
import { TableSnapshot } from './table.snapshot';

/**
 * A mesa em jogo, para as telas: junta a foto da mesa (`TableSnapshot`), o fluxo ao vivo que a mantém atualizada
 * (`LiveFeed`) e as ações do jogador (`TableActions`), e expõe o que a tela mostra como sinais.
 */
@Injectable()
export class TableStore implements OnDestroy {
  private readonly api = inject(ApiClient);
  private readonly session = inject(SessionStore);
  private readonly liveFactory = inject(TableLive);

  readonly tableId = signal('');
  readonly state = signal<LoadState>('loading');
  readonly loadError = signal('');
  /** Vale tentar de novo (rede, tempo, servidor)? Mesa que sumiu ou sessão vencida não melhoram tentando. */
  readonly loadRetryable = signal(true);
  readonly rules = signal<RulesView | null>(null);
  private readonly snapshot = new TableSnapshot(this.api, () => this.tableId());
  private readonly actions = new TableActions(this.api, () => this.tableId(), this.snapshot);
  private readonly feed = signal<LiveFeed | null>(null);
  private destroyed = false;
  /** Todo texto novo espera a sua vez aqui: feed, painel lateral e resposta do dock aparecem juntos e em ordem. */
  private readonly queue = new RevealQueue(inject(REVEAL_CLOCK));
  /** As chaves do feed que já podem aparecer: o histórico da abertura e o que a fila já revelou. */
  private readonly released = signal<ReadonlySet<string>>(new Set());
  /** As chaves que já entraram na fila ou no histórico (cada item novo é enfileirado uma vez só). */
  private readonly known = new Set<string>();
  private seeded = false;

  readonly table = this.snapshot.table;
  readonly campaign = this.snapshot.campaign;
  /** A resposta da última ação sem evento, já na vez dela na fila da história (`RevealQueue`). */
  readonly reply = signal('');
  readonly actionBusy = this.actions.busy;
  /** Nada de texto novo à espera de aparecer: a história da mesa toda (de quem agiu ou não) já foi contada. */
  readonly storyIdle = this.queue.idle;
  /**
   * As ações de jogo esperam o servidor responder (`actionBusy`) e o texto terminar de aparecer (`storyIdle`): sem
   * isso, uma ação nova atropela a narração que ainda está sendo contada.
   */
  readonly actionLocked = computed(() => this.actionBusy() || !this.storyIdle());
  readonly saying = this.actions.saying;
  readonly actionError = this.actions.error;
  readonly thinking = this.actions.thinking;

  readonly liveStatus = computed<LiveStatus>(() => this.feed()?.status() ?? 'connecting');
  readonly events = computed<EventView[]>(() => this.feed()?.events() ?? []);
  readonly talk = computed<TalkView[]>(() => this.feed()?.talk() ?? []);
  private readonly drafting = new DraftTracker();
  /** A narração que o mestre ainda está escrevendo, ou `null`. */
  readonly draft = computed(() =>
    this.drafting.view(
      this.feed()?.draft() ?? null,
      this.storyIdle(),
      this.feed()?.revision() ?? 0,
    ),
  );
  /** Os itens que já foram lidos enquanto eram escritos: entram sem animar de novo. */
  readonly still = signal<ReadonlySet<string>>(new Set());
  /** Quem o mestre de IA está lendo agora, dita para quem olha a tela; vazio se ninguém fala com ele ou já escreve. */
  readonly masterReading = computed(() =>
    this.draft()?.pieces.length
      ? ''
      : masterReading(
          this.feed()?.speaking() ?? null,
          this.table()?.you ?? '',
          this.table()?.players ?? [],
        ),
  );
  /** O chat da mesa: mensagens, não lidas e envio. */
  readonly chat = new TableChat(
    this.api,
    () => this.tableId(),
    computed(() => this.feed()?.chat() ?? []),
    computed(() => this.table()?.you ?? ''),
    (message) => this.feed()?.addChat(message),
    computed(() => this.table()?.players ?? []),
  );
  /** Dá para escrever no chat até a partida ser encerrada (a pausa trava só as ações do jogo). */
  readonly canChat = computed(() => this.phase() !== 'ended');

  readonly turn = computed(() => this.table()?.state.turn ?? 0);
  readonly status = computed(() => this.table()?.status ?? 'active');
  /** A fase da mesa; sem a mesa lida ainda, a que não trava nada. */
  readonly phase = computed(() => this.table()?.phase ?? 'running');
  /** A história terminou (vitória, derrota ou encerrada pelo anfitrião): o desfecho é o que se vê primeiro. */
  readonly finished = computed(
    () => this.status() === 'won' || this.status() === 'lost' || this.phase() === 'ended',
  );
  /** O relógio de jogo como o servidor o contou na última leitura, e quando ela chegou. */
  readonly playClock = computed(() => ({
    seconds: this.table()?.elapsed_seconds ?? 0,
    running: this.phase() === 'running',
    receivedAt: this.snapshot.receivedAt(),
  }));
  /** Uma mudança de fase está a caminho. */
  readonly lifecycleBusy = signal(false);
  readonly lifecycleError = signal('');
  readonly isHost = computed(() => this.table()?.role === 'host');
  readonly llmNotice = computed(() => llmNoticeOf(this.table()));
  readonly canSay = computed(() => this.table()?.llm.enabled === true);
  readonly title = computed(() => this.table()?.campaign.title ?? '');
  /** Para onde "voltar" leva: as mesas da campanha desta mesa, ou o início se ainda não se sabe qual é. */
  readonly backLink = computed<string[]>(() => {
    const id = this.table()?.campaign.id;
    return id ? ['/c', id, 'mesas'] : ['/'];
  });
  readonly party = computed<Character[]>(() => Object.values(this.table()?.state.characters ?? {}));
  readonly character = computed(() => characterOf(this.table()));
  readonly scene = computed(() => sceneFor(this.table(), this.campaign()));
  private readonly allItems = computed(() => buildFeed(this.events(), this.talk(), this.turn()));
  /**
   * A foto da mesa que a tela mostra (cena, grupo, ficha): só avança para a mais nova quando todo texto daquela
   * revisão já apareceu. A foto viva (`table`) continua decidindo o que se pode fazer: o botão não libera por espera.
   */
  readonly shownTable = signal<TableView | null>(null);
  readonly shownScene = computed(() => sceneFor(this.shownTable(), this.campaign()));
  readonly shownParty = computed<Character[]>(() =>
    Object.values(this.shownTable()?.state.characters ?? {}),
  );
  readonly shownCharacter = computed(() => characterOf(this.shownTable()));
  /** O feed da mesa; a nota de como foi resolvido sai em palavras de quem joga (`plainNote`), não com os códigos do sistema. */
  readonly feedItems = computed(() => {
    const released = this.released();
    const items = this.allItems().filter((item) => released.has(item.key));
    const rules = this.rules();
    const attributes = rules === null ? [] : [...rules.attributes, ...rules.resources];
    return attributes.length === 0
      ? items
      : items.map((item) =>
          item.type === 'event' ? { ...item, note: plainNote(item.note, attributes) } : item,
        );
  });
  readonly blockedReason = computed(
    () =>
      connectionBlockOf(this.liveStatus()) ||
      blockedReasonOf(this.table(), this.rules(), this.character()),
  );
  /** Por que não dá para conversar agora, ou `''`. Como `blockedReason`, mas já ter agido no turno não impede: conversar é de graça. */
  readonly talkBlockedReason = computed(
    () =>
      connectionBlockOf(this.liveStatus()) ||
      blockedReasonOf(this.table(), this.rules(), this.character(), 'acted'),
  );
  readonly turnStatus = computed(() => turnStatusOf(this.table(), this.rules(), this.character()));
  readonly weapons = computed<WeaponInfo[]>(() => {
    const rules = this.rules();
    return rules === null ? [] : usableWeapons(rules, this.character()?.inventory ?? []);
  });
  readonly targets = computed(() => targetsOf(this.table(), this.scene()));
  /** O que só o anfitrião vê (marcos, fatos, alvos das ferramentas), ou `null` para o jogador e enquanto carrega. */
  readonly host = computed(() =>
    this.isHost() ? hostViewOf(this.campaign(), this.table()?.state ?? null) : null,
  );
  private readonly groupBook = new TableBook(this.api, () => this.tableId());
  /** A leitura do Livro do grupo (a do jogador): carregando, pronta ou com falha, e a mensagem da falha. */
  readonly bookState = this.groupBook.state;
  readonly bookError = this.groupBook.error;
  /**
   * O Livro de quem joga: o do anfitrião sai da campanha inteira e do estado; o do jogador, da leitura do servidor
   * (`loadBook`). `null` enquanto não há o que mostrar.
   */
  readonly book = computed<Book | null>(() => {
    if (this.isHost()) {
      return hostBookOf(
        this.campaign(),
        this.table()?.state ?? null,
        this.rules()?.hostile_below ?? null,
      );
    }
    const view = this.groupBook.view();
    return view === null ? null : groupBookOf(view);
  });

  constructor() {
    effect(() => this.syncReveal());
    effect(() => this.syncDefeat());
    effect(() => {
      // A primeira carga traz o histórico do chat: o que já existia ao abrir a mesa não é "não lido".
      if (this.liveStatus() === 'live') {
        untracked(() => this.chat.baseline());
      }
    });
    effect(() => {
      const text = this.actions.reply();
      untracked(() => {
        if (text === '') {
          this.reply.set('');
        } else {
          this.queue.enqueue(text.length, () => {
            if (this.actions.reply() === text) {
              this.reply.set(text); // uma resposta dispensada ou trocada no meio da espera não volta
            }
          });
        }
      });
    });
    // A cada revisão nova do fluxo, relê a foto da mesa: hp, turno, quem já agiu, onde o grupo está.
    effect(() => {
      const feed = this.feed();
      const revision = feed?.revision();
      if (feed === null || revision === undefined) {
        return;
      }
      untracked(() => {
        if (revision !== this.table()?.revision) {
          void this.snapshot.refresh();
        }
      });
    });
  }

  /**
   * Põe na fila o texto novo do feed e decide qual foto da mesa a tela mostra. Os dois passos andam juntos, nesta ordem:
   * se a foto fosse avaliada antes de o evento entrar na fila, a cena nova apareceria antes da narração.
   */
  private syncReveal(): void {
    const items = this.allItems();
    const table = this.table();
    const live = this.feed();
    const status = this.liveStatus();
    const revision = live?.revision() ?? 0;
    const idle = this.queue.idle();
    const draft = this.draft();
    untracked(() => {
      if (draft !== null) {
        this.drafting.see(draft.pieces, revision);
      }
      if (!this.seeded) {
        if (status === 'live') {
          // A primeira leitura de cada abertura é o histórico: entra de uma vez, sem fila.
          this.seeded = true;
          items.forEach((item) => this.known.add(item.key));
          this.released.set(new Set(this.known));
        }
      } else {
        this.enqueueNew(items);
      }
      if (table === null) {
        this.shownTable.set(null);
      } else if (
        this.shownTable() === null ||
        (idle && this.queue.idle() && table.revision <= revision)
      ) {
        this.shownTable.set(table);
      }
    });
  }

  /** A cena do dado de uma rolagem de d20 ou de 2d6, se o autor quer a animação; senão, `null`. */
  private rollScene(item: FeedEvent): RollScene | null {
    if (this.rules()?.dice_animation !== true || (item.d20 === null && item.d6 === null)) {
      return null;
    }
    return { key: item.key, d20: item.d20, d6: item.d6 };
  }

  /** A cena do dado que está na tela agora, na vez da rolagem (`RevealQueue`); o texto dela vem quando o dado pousa. */
  readonly dice = signal<RollScene | null>(null);

  /**
   * A cena de quem caiu que está na tela agora (`null` sem queda). Entra na vez do texto do evento, depois dele (ou logo
   * que o jogador pula a espera); vários que caem enquanto ela está à vista entram juntos, cada um com o seu nome.
   */
  readonly fall = signal<FallScene | null>(null);

  /**
   * A derrota da mesa foi ao ar mas a caveira do grupo ainda não saiu da tela: o cartão de desfecho espera (a caveira vem
   * antes dele). Só vale para a derrota que acontece com a mesa aberta; ao abrir uma mesa já perdida não há espera.
   */
  readonly defeatHeld = signal(false);
  private liveLost = false;
  private shownLost: boolean | null = null;

  /** A cena de queda `key` saiu da tela (some sozinha ou foi dispensada). */
  closeFall(key: string): void {
    this.fall.update((scene) => (scene?.key === key ? null : scene));
    if (key === DEFEAT_KEY) {
      this.defeatHeld.set(false);
    }
  }

  /** Personagem a 0 de vida: a vela. NPC com a marca do autor (`skull`): a caveira. NPC sem a marca morre só no texto. */
  private showFall(item: FeedEvent): void {
    const fallen = item.fallen;
    if (fallen === null) {
      return;
    }
    if (fallen.kind === 'character') {
      this.raise('down', item.key, this.table()?.state.characters[fallen.id]?.name ?? fallen.id);
    } else if (fallen.skull) {
      this.raise(
        'dead',
        item.key,
        this.campaign()?.npcs.find((n) => n.id === fallen.id)?.name ?? fallen.id,
      );
    }
  }

  /** Põe um nome na cena de `kind`: junto dos que já estão nela, ou no lugar dela se for outra (a caveira não cede à vela). */
  private raise(kind: FallScene['kind'], key: string, name: string): void {
    this.fall.update((scene) => {
      if (scene === null || scene.kind !== kind) {
        return scene?.kind === 'dead' ? scene : { key, kind, names: [name] };
      }
      return {
        key,
        kind,
        names: scene.names.includes(name) ? scene.names : [...scene.names, name],
      };
    });
  }

  /**
   * A derrota: quando a tela alcança a partida perdida (todo o texto já apareceu), uma caveira por personagem antes do
   * cartão de desfecho. Segura o cartão desde que a derrota chega.
   */
  private syncDefeat(): void {
    const live = this.table()?.status === 'lost';
    const shown = this.shownTable();
    untracked(() => {
      if (this.seeded && live && !this.liveLost) {
        this.defeatHeld.set(true);
      }
      if (!live) {
        this.defeatHeld.set(false);
      }
      this.liveLost = live;
      if (shown === null) {
        return;
      }
      const lost = shown.status === 'lost';
      if (this.seeded && this.shownLost === false && lost) {
        const names = Object.values(shown.state.characters).map((c) => c.name);
        if (names.length === 0) {
          this.defeatHeld.set(false);
        } else {
          this.fall.set({ key: DEFEAT_KEY, kind: 'dead', names });
        }
      }
      // A mesa perdida e o feed semeado podem chegar no mesmo ciclo: a derrota parece ao vivo, mas a tela já nasce perdida e
      // não há a transição que encenaria a caveira. Sem cena a caminho, não há o que esperar: o cartão não fica preso.
      if (lost && this.fall()?.key !== DEFEAT_KEY) {
        this.defeatHeld.set(false);
      }
      this.shownLost = lost;
    });
  }

  /** O jogador pula a espera: o texto que falta aparece inteiro na hora e a cena do dado, se há, sai da tela. */
  skipReveal(): void {
    this.queue.skip();
    this.dice.set(null);
  }

  /** A cena da rolagem `key` saiu da tela (some sozinha ou foi dispensada). */
  closeDice(key: string): void {
    this.dice.update((scene) => (scene?.key === key ? null : scene));
  }

  private enqueueNew(items: ReturnType<typeof buildFeed>): void {
    let carry: string[] = []; // marcadores de turno aparecem junto do primeiro texto do turno
    for (const [index, item] of items.entries()) {
      if (this.known.has(item.key)) {
        continue;
      }
      if (item.type === 'turn') {
        carry.push(item.key);
        continue;
      }
      const keys = [...carry, item.key];
      carry = [];
      keys.forEach((key) => this.known.add(key));
      if (item.type === 'event' && this.drafting.claims(item.narration)) {
        this.still.update((set) => new Set([...set, item.key]));
        this.released.update((set) => new Set([...set, ...keys]));
        this.showFall(item);
        continue;
      }
      const scene = item.type === 'event' ? this.rollScene(item) : null;
      this.queue.enqueue(
        revealTextLength(item),
        () => {
          this.released.update((set) => new Set([...set, ...keys]));
          if (item.type === 'event') {
            this.showFall(item);
          }
        },
        scene === null ? undefined : () => this.dice.set(scene),
        // Quem cai logo em seguida entra na mesma cena: só o último segura a história.
        hasFallScene(item) && !hasFallScene(items[index + 1]) ? FALL_HOLD_MS : 0,
      );
    }
  }

  /** Lê a mesa, as regras e a cena e abre o fluxo ao vivo. */
  async load(): Promise<void> {
    const tableId = this.tableId();
    this.state.set('loading');
    this.loadError.set('');
    this.loadRetryable.set(true);
    try {
      const [table, rules, campaign] = await Promise.all([
        firstValueFrom(this.api.table(tableId)),
        firstValueFrom(this.api.rules(tableId)),
        firstValueFrom(this.api.campaign(tableId)),
      ]);
      if (this.destroyed) {
        return; // saiu da página no meio da carga: não abre um laço que ninguém vai parar
      }
      this.session.tag(tableId, table.campaign.id); // mesas guardadas antes de o app saber a campanha ganham o id
      this.table.set(table);
      this.rules.set(rules);
      this.campaign.set(campaign);
      this.state.set('ready');
      this.start(table.revision);
    } catch (error) {
      this.session.forgetIfLost(tableId, error);
      this.loadError.set(messageOf(error));
      this.loadRetryable.set(isRetryable(error));
      this.state.set('failed');
    }
  }

  /** Tira da tela a resposta e o erro da última ação. */
  dismissFeedback(): void {
    this.actions.dismiss();
    this.reply.set('');
  }

  /** Lê o Livro do grupo (o jogador; o do anfitrião sai da campanha). Quem abre o painel chama a cada revisão. */
  loadBook(): Promise<void> {
    return this.groupBook.load();
  }

  /** Relê a mesa agora (a sala de espera faz isso de tempos em tempos: entrar na mesa não gera evento). */
  refresh(): Promise<void> {
    return this.snapshot.refresh();
  }

  /** Inicia, pausa, retoma ou encerra a partida (anfitrião); devolve se o servidor aceitou. */
  async lifecycle(action: LifecycleRequest['action']): Promise<boolean> {
    if (this.lifecycleBusy()) {
      return false;
    }
    this.lifecycleBusy.set(true);
    this.lifecycleError.set('');
    try {
      const table = await firstValueFrom(
        this.api.lifecycle(this.tableId(), { action, revision: this.snapshot.revision() }),
      );
      this.snapshot.table.set(table);
      this.snapshot.receivedAt.set(Date.now());
      void this.snapshot.refresh();
      return true;
    } catch (error) {
      this.lifecycleError.set(messageOf(error));
      void this.snapshot.refresh(); // a mesa pode ter andado (revisão velha): relê para a próxima tentativa
      return false;
    } finally {
      this.lifecycleBusy.set(false);
    }
  }

  /** Manda uma linha de comando; devolve se o servidor a aceitou. */
  run(line: string): Promise<boolean> {
    return this.actions.run(line);
  }

  /** Grava campos da ficha do seu personagem; devolve se o servidor aceitou. */
  editSheet(characterId: string, values: Record<string, string>): Promise<boolean> {
    return this.actions.editSheet(characterId, values);
  }

  /** Troca o inventário do seu personagem; devolve se o servidor aceitou. */
  editInventory(characterId: string, items: string[]): Promise<boolean> {
    return this.actions.editInventory(characterId, items);
  }

  /** Manda um texto livre ao mestre de IA; devolve se o servidor o aceitou. */
  say(text: string): Promise<boolean> {
    return this.actions.say(text);
  }

  /** Fala com um NPC pela conversa livre; devolve se o servidor aceitou. A resposta do NPC chega pelo feed. */
  talkTo(npc: string, text: string): Promise<boolean> {
    return this.actions.talkTo(npc, text);
  }

  /** A conversa do grupo com um NPC (tópicos abertos e histórico). Falha com `ApiFailure`; quem chama mostra. */
  conversation(npcId: string): Promise<ConversationView> {
    return firstValueFrom(this.api.conversation(this.tableId(), npcId));
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.snapshot.stop();
    this.queue.dispose();
    this.feed()?.stop();
  }

  private start(revision: number): void {
    this.feed()?.stop();
    const feed = this.liveFactory.open(this.tableId(), revision);
    this.feed.set(feed);
    void feed.run().then(() => {
      if (feed.status() === 'expired') {
        this.session.forget(this.tableId()); // o token não vale mais neste servidor
      }
    });
  }
}

/** O item derruba alguém que tem cena: um personagem (a vela) ou um NPC com a marca do autor (a caveira)? */
function hasFallScene(item: FeedItem | undefined): boolean {
  const fallen = item?.type === 'event' ? item.fallen : null;
  return fallen !== null && (fallen.kind === 'character' || fallen.skull);
}
