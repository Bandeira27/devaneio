import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import type { ConversationView } from '@contract/api_responses';
import { messageOf } from '@core/api/api-failure';
import type { LoadState } from '@shared/game/load-state';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvState } from '@shared/ui/state/state';
import { TableStore } from '../../table.store';

/**
 * O histórico de conversa do grupo com um NPC, na página dele no Livro (`GET /tables/{id}/npcs/{npc}/conversation`). Um
 * `dv-disclosure` fechado: a conversa só é lida ao abrir, e relida a cada revisão da mesa enquanto estiver aberta. Mostra as
 * últimas 50 trocas (quem disse o quê e o que o NPC respondeu), da mais antiga à mais nova, numa lista com altura limitada que rola. Estados: lendo, erro com
 * "Tentar de novo" (o que já foi lido continua à vista), e nenhuma conversa ainda (nota única; um NPC que não conversa cai aqui também). Teclado e leitor de tela
 * vêm do `<details>`. Sem movimento próprio.
 */
@Component({
  selector: 'dv-npc-conversation',
  imports: [DvButton, DvDisclosure, DvState],
  templateUrl: './npc-conversation.html',
  styleUrl: './npc-conversation.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NpcConversation {
  private readonly store = inject(TableStore);
  readonly npcId = input.required<string>();
  readonly npcName = input.required<string>();

  protected readonly open = signal(false);
  protected readonly view = signal<ConversationView | null>(null);
  protected readonly state = signal<LoadState>('loading');
  protected readonly error = signal('');
  private latest = 0;

  /** A revisão da mesa: relê a conversa quando ela anda com o histórico aberto. */
  private readonly revision = computed(() => this.store.table()?.revision);

  constructor() {
    effect(() => {
      this.revision();
      if (this.open()) {
        untracked(() => void this.load());
      }
    });
  }

  /** Lê a conversa agora; a resposta de uma leitura que ficou para trás é descartada. */
  protected async load(): Promise<void> {
    const mine = ++this.latest;
    if (this.view() === null) {
      this.state.set('loading');
    }
    try {
      const view = await this.store.conversation(this.npcId());
      if (mine === this.latest) {
        this.view.set(view);
        this.state.set('ready');
      }
    } catch (error) {
      if (mine === this.latest) {
        this.error.set(messageOf(error));
        this.state.set('failed');
      }
    }
  }
}
