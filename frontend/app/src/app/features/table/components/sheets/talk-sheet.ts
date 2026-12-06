import {
  ChangeDetectionStrategy,
  Component,
  computed,
  ElementRef,
  Injector,
  afterNextRender,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import type { ConversationView } from '@contract/api_responses';
import { messageOf } from '@core/api/api-failure';
import type { LoadState } from '@shared/game/load-state';
import { DvBadge } from '@shared/ui/badge/badge';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice, type ChoiceOption } from '@shared/ui/choice/choice';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { DvSheetFoot } from '@shared/ui/sheet/sheet-foot';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';
import { DvState } from '@shared/ui/state/state';

/** O teto do que o jogador diz a um NPC (o servidor corta no mesmo número). */
export const MAX_TALK = 300;

/** O que a folha de conversar recebe: os NPCs da cena e se o mestre de IA está ligado. */
export interface TalkSheetData {
  npcs: { id: string; name: string }[];
  /** O mestre de IA está ligado: só então vale a conversa livre. */
  canFree: boolean;
  /** Lê a conversa de um NPC (a folha mora fora da mesa no DOM e não enxerga o `TableStore`). */
  load: (npcId: string) => Promise<ConversationView>;
}

/** O que a folha devolve: um tópico escolhido (fala escrita pelo autor) ou um texto livre. */
export type TalkChoice =
  { kind: 'topic'; npc: string; topic: string } | { kind: 'free'; npc: string; text: string };

/**
 * Folha de conversar com um NPC da cena, decisão única (rule 13: folha, não rota). Com mais de um NPC, escolhe-se com quem
 * (`dv-choice`); lê-se a conversa dele no servidor (carregando, erro com "Tentar de novo"). Mostra os assuntos que ele
 * aceita agora, cada um um botão (com selos "Teste" e "Gasta a ação" quando valem) e, se o NPC conversa livremente e o
 * mestre de IA está ligado, o campo de texto. Sem nada aberto, uma nota única. Devolve `TalkChoice`; quem abriu manda o
 * comando ou o texto. Trocar de NPC apaga o texto que ia para o outro. Teclado: opções e botões nativos; quando a conversa
 * chega o foco vai ao primeiro assunto ou ao campo (quem escolhe o NPC fica onde está); antes disso, no que a folha tiver.
 * Sem movimento próprio; em tela estreita os botões ocupam a largura toda.
 */
@Component({
  selector: 'dv-talk-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvBadge, DvButton, DvChoice, DvField, DvInput, DvState],
  templateUrl: './talk-sheet.html',
  styleUrl: './talk-sheet.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TalkSheet {
  protected readonly data = inject(SHEET_DATA) as TalkSheetData;
  protected readonly ref = inject<SheetRef<TalkChoice>>(SheetRef);
  protected readonly fieldValue = fieldValue;
  protected readonly max = MAX_TALK;
  protected readonly options: ChoiceOption[] = this.data.npcs.map((npc) => ({
    value: npc.id,
    label: npc.name,
  }));
  protected readonly npc = signal(this.data.npcs[0]?.id ?? '');
  protected readonly view = signal<ConversationView | null>(null);
  protected readonly state = signal<LoadState>('loading');
  protected readonly error = signal('');
  protected readonly text = signal('');
  protected readonly textError = signal('');

  private latest = 0;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    effect(() => {
      const npc = this.npc();
      untracked(() => {
        // O que foi escrito era para o outro NPC: não vai a este por engano.
        this.text.set('');
        this.textError.set('');
        void this.load(npc);
      });
    });
  }

  /** Lê a conversa do NPC; a resposta de uma leitura que ficou para trás (outro NPC escolhido) é descartada. */
  protected async load(npc: string = this.npc()): Promise<void> {
    const mine = ++this.latest;
    this.view.set(null);
    this.state.set('loading');
    try {
      const view = await this.data.load(npc);
      if (mine === this.latest) {
        this.view.set(view);
        this.state.set('ready');
        afterNextRender(() => this.focusFirst(), { injector: this.injector });
      }
    } catch (error) {
      if (mine === this.latest) {
        this.error.set(messageOf(error));
        this.state.set('failed');
      }
    }
  }

  /** O nome do NPC escolhido, para o aviso de espera (a conversa ainda não chegou). */
  protected readonly npcName = computed(
    () => this.data.npcs.find((npc) => npc.id === this.npc())?.name ?? '',
  );

  /** O NPC aceita conversa sem tópico e o mestre de IA está ligado: só então há o campo de texto. */
  protected readonly free = computed(() => {
    const mode = this.view()?.mode;
    return this.data.canFree && (mode === 'free' || mode === 'both');
  });

  /**
   * O foco vai ao primeiro assunto, ou ao campo de texto, quando a conversa chega (a folha abre carregando, então o foco
   * inicial caiu em outro lugar). Quem está escolhendo o NPC fica onde está.
   */
  private focusFirst(): void {
    const root = this.host.nativeElement;
    if (root.querySelector('input[type="radio"]:focus') !== null) {
      return;
    }
    root.querySelector<HTMLElement>('.topic, textarea')?.focus();
  }

  protected typed(event: Event): void {
    this.text.set(fieldValue(event));
    this.textError.set('');
  }

  protected pick(topic: string): void {
    this.ref.close({ kind: 'topic', npc: this.npc(), topic });
  }

  protected send(): void {
    const text = this.text().trim();
    if (text === '') {
      this.textError.set('Escreva o que você quer dizer.');
      return;
    }
    this.ref.close({ kind: 'free', npc: this.npc(), text });
  }
}
