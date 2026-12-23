import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvIcon } from '@shared/ui/icon/icon';
import { Sheet } from '@shared/ui/sheet/sheet';
import { isWide } from '@shared/ui/wide';
import { ChatSheet } from './chat-sheet';
import { ChatThread } from './chat-thread';
import { TableStore } from '../../table.store';
import { publishToastClearance } from './toast-clearance';
import { DvTooltip } from '@shared/ui/tooltip/tooltip';

/**
 * A conversa da mesa. Recolhida é uma pílula com o contador de mensagens novas (no celular, o botão da barra de ações).
 * Aberta, na tela larga, é um cartão flutuante e **não modal** no canto inferior direito (e à esquerda da barra do
 * anfitrião, quando ela está aberta), para a história e as ações seguirem à vista; no celular é a folha do pé
 * (`chat-sheet.ts`). Só do grupo: o mestre de IA não lê nada daqui. Mesa encerrada é só leitura.
 *
 * Acessibilidade: o cartão é uma região com nome; Esc o recolhe e devolve o foco à pílula; a lista é um `log` educado;
 * quem chega com a conversa recolhida é anunciado sem roubar o foco.
 */
@Component({
  selector: 'dv-chat-dock',
  imports: [DvTooltip, DvBadge, DvButton, DvIcon, ChatThread],
  templateUrl: './chat-dock.html',
  styleUrl: './chat-dock.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class.chat--aside]': 'asideOpen()' },
})
export class ChatDock {
  /** A barra do anfitrião está aberta e encaixada à direita: o cartão cede o canto. */
  readonly asideOpen = input(false);

  protected readonly store = inject(TableStore);
  protected readonly chat = this.store.chat;
  private readonly pill = viewChild<ElementRef<HTMLButtonElement>>('pill');
  private readonly card = viewChild<ElementRef<HTMLElement>>('card');
  private readonly injector = inject(Injector);
  private readonly sheet = inject(Sheet);
  /** A conversa está aberta como folha (celular): o cartão não aparece. */
  protected readonly inSheet = signal(false);

  constructor() {
    publishToastClearance(
      inject<ElementRef<HTMLElement>>(ElementRef).nativeElement,
      this.asideOpen,
    );
    // No celular a conversa é uma folha; na tela larga, o cartão daqui.
    effect(() => {
      if (this.chat.open() && !isWide()) {
        untracked(() => void this.openSheet());
      }
    });
  }

  private async openSheet(): Promise<void> {
    if (this.inSheet()) {
      return;
    }
    this.inSheet.set(true);
    await this.sheet.open(ChatSheet, { label: 'Conversa', injector: this.injector });
    this.inSheet.set(false);
    this.chat.open.set(false);
    this.chat.error.set('');
  }

  protected unreadLabel(): string {
    const unread = this.chat.unread();
    const whispers = this.chat.unreadWhispers();
    const base = unread === 1 ? '1 mensagem nova' : `${unread} mensagens novas`;
    if (whispers === 0) {
      return base;
    }
    return `${base}, ${whispers === 1 ? '1 sussurro' : `${whispers} sussurros`} para você`;
  }

  /** Abre ou recolhe; ao abrir o foco vai ao campo, ao recolher volta à pílula. */
  protected toggle(): void {
    this.chat.toggle();
    this.chat.error.set('');
    afterNextRender(
      () => {
        // Mesa encerrada não tem campo: o foco vai ao próprio cartão, para o Esc seguir valendo.
        if (this.inSheet()) {
          return; // a folha cuida do próprio foco
        }
        const card = this.card()?.nativeElement;
        const target = this.chat.open()
          ? { nativeElement: card?.querySelector<HTMLElement>('input') ?? card }
          : this.pill();
        const bar = document.querySelector<HTMLElement>('[data-chat-toggle]'); // o botão da barra, onde a pílula some
        (target?.nativeElement?.offsetParent
          ? target.nativeElement
          : (bar ?? target?.nativeElement)
        )?.focus();
      },
      { injector: this.injector },
    );
  }
}
