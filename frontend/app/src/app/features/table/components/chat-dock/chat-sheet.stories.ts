import { Component, inject, input, type AfterViewInit } from '@angular/core';
import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR } from '../../../../testing/screen';
import { story } from '../../../../testing/story';
import { DvBadge } from '../../../../shared/ui/badge/badge';
import { DvButton } from '../../../../shared/ui/button/button';
import { SHEET_DATA, Sheet } from '../../../../shared/ui/sheet/sheet';
import { DvSheetFoot } from '../../../../shared/ui/sheet/sheet-foot';
import { DvSheetHead } from '../../../../shared/ui/sheet/sheet-head';

/**
 * Protótipo (#166): no celular, a conversa da mesa deixa de ser um cartão flutuante e vira a folha do pé, com a alça, o
 * arrasto e a saída das outras. Na tela larga o cartão de hoje continua como está. Só desenho: o envio não faz nada.
 */
interface Message {
  who: string;
  time: string;
  text: string;
  whisper?: boolean;
}

interface ChatData {
  messages: Message[];
  closed?: boolean;
}

const SHORT: Message[] = [
  { who: 'Ana', time: '21:02', text: 'Alguém vai falar com o Bram?' },
  { who: 'Zed', time: '21:03', text: 'Vou eu. Me esperem na forja.' },
  { who: 'Ana', time: '21:03', text: 'Cuidado, ele não gosta de você.', whisper: true },
];

const LONG: Message[] = Array.from({ length: 6 }, () => SHORT).flat();

@Component({
  selector: 'dv-demo-chat-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvBadge, DvButton],
  styles: `
    ol {
      display: grid;
      gap: var(--dv-space-3);
      margin: 0;
      padding: 0;
      list-style: none;
    }

    li {
      display: grid;
      gap: var(--dv-space-1);
    }

    .who {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      gap: var(--dv-space-2);
    }

    /* O campo vai no rodapé padrão da folha (preso no pé); campo e botão ficam na mesma linha. */
    form {
      display: flex;
      flex-wrap: wrap;
      gap: var(--dv-space-2);
    }

    select {
      width: 100%;
    }

    input {
      flex: 1;
      min-width: 0;
    }
  `,
  template: `
    <dv-sheet-head title="Conversa" />
    <!-- O foco começa nas mensagens, e não no campo: abrir a conversa não sobe o teclado. -->
    <div role="log" aria-label="Mensagens da conversa" tabindex="0" cdkFocusInitial>
      <ol>
        @for (message of data.messages; track $index) {
          <li>
            <span class="who">
              <span>{{ message.who }}</span>
              @if (message.whisper) {
                <dv-badge tone="warn" icon="info">sussurro para você</dv-badge>
              }
              <time class="dv-note">{{ message.time }}</time>
            </span>
            <span>{{ message.text }}</span>
          </li>
        } @empty {
          <li class="dv-note">
            Ninguém falou ainda. Esta conversa é só do grupo: o mestre de IA não a lê.
          </li>
        }
      </ol>
    </div>
    @if (data.closed) {
      <p class="dv-note">A partida foi encerrada: a conversa fica só para ler.</p>
    } @else {
      <dv-sheet-foot>
        <form (submit)="$event.preventDefault()">
          <select class="dv-input" aria-label="Enviar para">
            <option>Para a mesa toda</option>
            <option>Sussurro para Ana</option>
            <option>Sussurro para Zed</option>
          </select>
          <input class="dv-input" type="text" aria-label="Mensagem para o grupo" />
          <button dvButton="primary" type="submit">Enviar</button>
        </form>
      </dv-sheet-foot>
    }
  `,
})
class DemoChatSheet {
  protected readonly data = inject(SHEET_DATA) as ChatData;
}

const STATES: Record<string, ChatData> = {
  empty: { messages: [] },
  some: { messages: SHORT },
  long: { messages: LONG },
  closed: { messages: SHORT, closed: true },
};

/** Abre a folha no estado pedido assim que aparece. */
@Component({ selector: 'dv-demo-chat-open', template: '' })
class DemoChatOpen implements AfterViewInit {
  readonly state = input('empty');
  private readonly sheet = inject(Sheet);

  ngAfterViewInit(): void {
    void this.sheet.open(DemoChatSheet, { label: 'Conversa', data: STATES[this.state()] });
  }
}

const meta: Meta = {
  title: 'Telas/Mesa/Conversa em folha',
  parameters: { layout: 'fullscreen' },
};
export default meta;

const open = (state: string): StoryObj => ({
  ...story([DemoChatOpen], `<dv-demo-chat-open state="${state}" />`),
  globals: CELULAR,
});

export const VaziaCelular: StoryObj = open('empty');
export const ComMensagensCelular: StoryObj = open('some');
export const LongaCelular: StoryObj = open('long');
export const EncerradaCelular: StoryObj = open('closed');
