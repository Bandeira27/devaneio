import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvNotice } from '@shared/ui/notice/notice';
import { BUTTON_MIN_VISIBLE_MS, PENDING_SHOW_AFTER_MS, pendingGate } from '@shared/ui/pending-gate';
import { Sheet } from '@shared/ui/sheet/sheet';
import { HostSession } from '../../host/host-session';
import { TableStore } from '../../table.store';
import { AttackSheet } from '../sheets/attack-sheet';
import { CharacterSheet } from '../sheets/character-sheet';
import { CheckSheet } from '../sheets/check-sheet';
import { GoSheet } from '../sheets/go-sheet';
import { SaySheet, SaySheetData } from '../sheets/say-sheet';
import { UseSheet, type UseSheetData } from '../sheets/use-sheet';
import { TalkSheet, type TalkChoice, type TalkSheetData } from '../sheets/talk-sheet';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';
import { mediaMatches } from '@shared/ui/media';

/** As ações da mesa em botões. Cada uma abre uma folha, monta a linha de comando e o servidor decide. */
@Component({
  selector: 'dv-action-dock',
  imports: [DvTooltip, DvBadge, DvButton, DvIcon, DvNotice],
  templateUrl: './action-dock.html',
  styleUrl: './action-dock.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ActionDock {
  protected readonly store = inject(TableStore);
  private readonly sheet = inject(Sheet);
  private readonly hostPanel = inject(HostSession, { optional: true });
  /** O painel do anfitrião está aberto e mostra o resultado das ações por conta própria: aqui não se repete (o Livro do jogador não mostra). */
  protected readonly panelShowsFeedback = computed(
    () => (this.hostPanel?.open() ?? false) && this.store.isHost(),
  );
  private readonly root = viewChild.required<ElementRef<HTMLElement>>('root');
  private readonly toggle = viewChild.required<ElementRef<HTMLElement>>('toggle');
  private readonly menu = viewChild.required<ElementRef<HTMLElement>>('menu');

  /**
   * As ações do turno moram num menu que abre no próprio lugar (não flutua nem escurece: nenhuma folha fica sobre
   * outra). Escolher uma ação o fecha antes de a folha abrir.
   */
  protected readonly menuOpen = signal(false);
  /** Abaixo de 64rem a conversa não flutua (a pílula cobria a ficha e o fim do feed): o botão mora aqui. */
  protected readonly chatInBar = mediaMatches('(max-width: 63.99rem)');
  protected readonly chat = this.store.chat;

  /**
   * O motivo do bloqueio já está dito, em destaque, num aviso no alto da mesa (conexão perdida, fim da partida): aqui
   * ele só fica ligado aos botões (leitor de tela), sem repetir o texto à vista.
   */
  protected readonly reasonSaidAbove = computed(() => {
    const live = this.store.liveStatus();
    const status = this.store.status();
    const phase = this.store.phase();
    return (
      live === 'expired' ||
      live === 'gone' ||
      status === 'won' ||
      status === 'lost' ||
      phase === 'paused' ||
      phase === 'ended'
    );
  });

  /** A linha de envio espera para aparecer e, à vista, fica um mínimo: uma resposta rápida não a faz piscar. */
  protected readonly sending = pendingGate(this.store.actionBusy, {
    showAfterMs: PENDING_SHOW_AFTER_MS,
    minVisibleMs: BUTTON_MIN_VISIBLE_MS,
  });
  private readonly request = computed(() => ({
    busy: this.store.actionBusy(),
    thinking: this.store.thinking(),
    saying: this.store.saying(),
  }));
  /** O que a linha de envio diz: guardado enquanto ela ainda está à vista depois da resposta. */
  protected readonly sent = linkedSignal<
    { busy: boolean; thinking: boolean; saying: string },
    { thinking: boolean; saying: string }
  >({
    source: this.request,
    computation: (request, previous) => (request.busy || !previous ? request : previous.value),
  });

  /** O servidor já respondeu, mas o texto da história ainda está aparecendo: as ações esperam (ver `TableStore.actionLocked`). */
  protected readonly waiting = computed(
    () => !this.store.actionBusy() && !this.sending() && !this.store.storyIdle(),
  );

  /** O motivo a ligar ao botão de ação: o que já existe e, sem ele, o aviso de que a história está sendo contada. */
  protected describedBy(reasonId: string | null): string | null {
    return reasonId ?? (this.waiting() ? 'dock-wait' : null);
  }

  /** Os NPCs da cena que ainda estão de pé, com quem se pode puxar conversa (a folha lê o que cada um aceita). */
  protected readonly talkNpcs = computed(() => {
    const standing = new Set(this.store.targets().map((target) => target.id));
    return (this.store.scene()?.npcs ?? []).filter((npc) => standing.has(npc.id));
  });
  /** Por que Conversar não serve agora (ninguém de pé para conversar), ou `''`. */
  protected readonly talkReason = computed(() =>
    this.talkNpcs().length === 0 ? 'Não há ninguém aqui para conversar.' : '',
  );

  /** Por que Ir não serve agora (a cena já é conhecida e não tem saída), ou `''`. */
  protected readonly goReason = computed(() =>
    this.store.scene()?.exits.length === 0 ? 'Não há saídas daqui.' : '',
  );
  /** Por que Atacar não serve agora (ninguém para atacar, ou sem arma), ou `''`. */
  protected readonly attackReason = computed(() => {
    if (this.store.character() === null) {
      return ''; // sem personagem o motivo é outro, e o bloqueio geral já o diz
    }
    if (this.store.targets().length === 0) {
      return 'Não há ninguém aqui para atacar.';
    }
    return this.store.weapons().length === 0 ? 'Você não tem nenhuma arma.' : '';
  });

  /**
   * Leva o foco ao primeiro botão que ainda age, das ações do turno antes das de apoio, e que esteja à vista (o botão
   * "Ficha" some na tela muito larga). Se não há nenhum, o foco vai para a própria barra.
   */
  focusActions(): void {
    const root = this.root().nativeElement;
    const acts = "button:not([disabled]):not([aria-disabled='true'])";
    const candidates = [
      ...root.querySelectorAll<HTMLElement>(`.dock__row ${acts}`),
      ...root.querySelectorAll<HTMLElement>(`.dock__menu ${acts}`),
    ];
    const first = candidates.find((el) => el.checkVisibility?.() !== false);
    (first ?? root).focus();
  }

  /** Tira a resposta ou o erro da tela e devolve o foco às ações (o botão de dispensar some junto). */
  protected dismissFeedback(): void {
    this.store.dismissFeedback();
    queueMicrotask(() => this.focusActions());
  }

  /**
   * Abre ou fecha o menu. Ao abrir, ele rola para dentro da janela: numa janela baixa a barra, que cresce com o menu,
   * passaria do pé da tela.
   */
  protected toggleMenu(): void {
    const open = !this.menuOpen();
    this.menuOpen.set(open);
    if (open) {
      requestAnimationFrame(() => this.menu().nativeElement.scrollIntoView?.({ block: 'nearest' }));
    }
  }

  /** Esc fecha o menu aberto e devolve o foco ao botão que o abre (sem fechar o painel do anfitrião por baixo). */
  protected escapeMenu(event: Event): void {
    if (this.menuOpen()) {
      event.stopPropagation();
      this.menuOpen.set(false);
      this.toggle().nativeElement.focus();
    }
  }

  /** Fecha o menu e leva o foco ao botão "Ações": o item que o tinha some, e a folha devolveria o foco a ele. */
  private closeMenu(): void {
    if (this.menuOpen() || this.root().nativeElement.contains(document.activeElement)) {
      this.toggle().nativeElement.focus();
    }
    this.menuOpen.set(false);
  }

  /**
   * Faz a ação escolhida no menu: fecha o menu (com o foco no botão "Ações") e só então abre a folha.
   */
  protected pick(
    action: 'go' | 'check' | 'attack' | 'talk' | 'use' | 'sheetOfCharacter' | 'say',
  ): Promise<void> {
    if (action !== 'go' || this.menuOpen()) {
      this.closeMenu(); // Ir mora na barra, não no menu: com o menu fechado o foco fica nele e a folha o devolve
    }
    return this[action]();
  }

  /** Abre a folha de `Ir`, com as saídas do local. */
  async go(): Promise<void> {
    const line = await this.sheet.open<string>(GoSheet, {
      label: 'Ir',
      data: { exits: this.store.scene()?.exits ?? [] },
    });
    if (line) {
      await this.store.run(line);
    }
  }

  protected async check(): Promise<void> {
    const rules = this.store.rules();
    if (rules === null) {
      return;
    }
    const line = await this.sheet.open<string>(CheckSheet, {
      label: 'Testar habilidade',
      data: { rules },
    });
    if (line) {
      await this.store.run(line);
    }
  }

  protected async attack(): Promise<void> {
    const rules = this.store.rules();
    if (rules === null) {
      return;
    }
    const line = await this.sheet.open<string>(AttackSheet, {
      label: 'Atacar',
      data: {
        weapons: this.store.weapons(),
        targets: this.store.targets(),
        modifiers: rules.modifiers,
      },
    });
    if (line) {
      await this.store.run(line);
    }
  }

  protected async sheetOfCharacter(): Promise<void> {
    const character = this.store.character();
    const rules = this.store.rules();
    if (character !== null && rules !== null) {
      await this.sheet.open(CharacterSheet, {
        label: `Ficha de ${character.name}`,
        data: { character, rules },
      });
    }
  }

  /** Abre a folha de falar; se o envio é recusado, ela volta com o texto e o motivo, para reenviar sem escrever tudo de novo. */
  protected async say(): Promise<void> {
    let data: SaySheetData | undefined;
    for (;;) {
      const text = await this.sheet.open<string>(SaySheet, { label: 'Falar', data });
      if (!text || (await this.store.say(text))) {
        return;
      }
      data = { text, notice: this.store.actionError() };
      this.store.dismissFeedback();
    }
  }

  /** As ações próprias que quem está na mesa usa (o servidor manda só as do papel dele). */
  protected readonly useActions = computed(() => this.store.table()?.actions ?? []);

  /** Abre a folha de usar uma ação própria; a escolhida vira o comando `usar`. */
  protected async use(): Promise<void> {
    const data: UseSheetData = {
      actions: this.useActions(),
      npcs: this.talkNpcs(),
      characters: this.store.party().map((c) => ({ id: c.id, name: c.name })),
      exits: this.store.scene()?.exits ?? [],
    };
    const line = await this.sheet.open<string>(UseSheet, { label: 'Usar uma ação', data });
    if (line) {
      await this.store.run(line);
    }
  }

  /** Abre a folha de conversar; o assunto escolhido vira o comando `falar`, e o texto livre vai ao mestre de IA. */
  protected async talk(): Promise<void> {
    const data: TalkSheetData = {
      npcs: this.talkNpcs(),
      canFree: this.store.canSay(),
      load: (npcId) => this.store.conversation(npcId),
    };
    const choice = await this.sheet.open<TalkChoice>(TalkSheet, { label: 'Conversar', data });
    if (choice?.kind === 'topic') {
      await this.store.run(`falar ${choice.npc} ${choice.topic}`);
    } else if (choice?.kind === 'free') {
      await this.store.talkTo(choice.npc, choice.text);
    }
  }
}
