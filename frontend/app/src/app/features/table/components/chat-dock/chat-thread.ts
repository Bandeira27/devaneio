import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import type { ChatMessageView } from '@contract/api_responses';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { fieldValue } from '@shared/ui/field/field-value';
import { SheetRef } from '@shared/ui/sheet/sheet';
import { TableStore } from '../../table.store';

/** O limite do texto de uma mensagem, o mesmo do servidor (`MAX_CHAT` em `server/models/requests.py`). */
const MAX_CHAT_TEXT = 500;

/**
 * As mensagens da conversa e o campo de enviar, iguais no cartão e na folha. Enquanto está na tela, a conversa conta
 * como lida e a lista acompanha a última mensagem.
 *
 * Acessibilidade: a lista é um `log` educado; na folha o foco começa nela, para abrir a conversa não subir o teclado.
 */
@Component({
  selector: 'dv-chat-thread',
  imports: [DvBadge, DvButton],
  templateUrl: './chat-thread.html',
  styleUrl: './chat-thread.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // O teclado do celular encolhe a tela: a última mensagem continua à vista.
  host: { '(window:resize)': 'followLatest()' },
})
export class ChatThread {
  protected readonly inSheet = inject(SheetRef, { optional: true }) !== null;
  protected readonly store = inject(TableStore);
  protected readonly chat = this.store.chat;
  protected readonly max = MAX_CHAT_TEXT;
  protected readonly text = signal('');
  protected readonly fieldValue = fieldValue;
  protected readonly you = () => this.store.table()?.you ?? '';
  private readonly log = viewChild<ElementRef<HTMLElement>>('log');
  private readonly field = viewChild<ElementRef<HTMLInputElement>>('field');
  private readonly injector = inject(Injector);

  constructor() {
    effect(() => {
      this.chat.messages();
      this.chat.markRead();
      afterNextRender(
        () => {
          this.followLatest();
          // Cartão aberto pelo botão da barra de ações (fora daqui): o foco vai ao campo, como na pílula.
          if (!this.inSheet && document.activeElement?.matches('[data-chat-toggle]')) {
            this.field()?.nativeElement.focus();
          }
        },
        { injector: this.injector },
      );
    });
  }

  /** Rola até a última mensagem. Na folha quem rola é ela; no cartão, a própria lista. */
  protected followLatest(): void {
    const log = this.log()?.nativeElement;
    if (log) {
      const scroller = log.closest<HTMLElement>('.dv-sheet') ?? log;
      scroller.scrollTop = scroller.scrollHeight;
    }
  }

  /** Dá para responder em sussurro a quem ainda está na mesa. */
  protected canReplyTo(playerId: string): boolean {
    return this.chat.recipients().some((player) => player.id === playerId);
  }

  /** O selo de um sussurro: "para você" ou "para fulano" (quem sussurrou já está no nome da mensagem). */
  protected whisperLabel(message: ChatMessageView): string {
    return message.to === this.you()
      ? 'sussurro para você'
      : `sussurro para ${message.to_name ?? 'alguém'}`;
  }

  /** Responder a um sussurro: a próxima mensagem vai só para quem o enviou, com o foco no campo. */
  protected reply(playerId: string): void {
    this.chat.sendTo(playerId);
    afterNextRender(() => this.field()?.nativeElement.focus(), { injector: this.injector });
  }

  protected async send(): Promise<void> {
    const text = this.text().trim();
    if (text === '' || (await this.chat.send(text)) === false) {
      return;
    }
    this.text.set('');
  }

  protected iso(at: number): string {
    return new Date(at * 1000).toISOString();
  }

  protected clock(at: number): string {
    return new Date(at * 1000).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }
}
