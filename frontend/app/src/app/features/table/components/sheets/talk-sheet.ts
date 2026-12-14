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
 * aceita agora como uma escolha única (a linha de apoio diz "Pede um teste de <perícia>" e se "Gasta a sua ação" ou "Não gasta a ação") e, se o NPC conversa
 * livremente e o mestre de IA está ligado, o campo de texto, com o contador logo abaixo. **Escolher não age**: marca o
 * assunto, e quem confirma é o botão "Conversar" do rodapé, bloqueado (com o motivo dito) enquanto não há assunto nem
 * texto. Assunto e texto são um ou outro: escolher um apaga o texto, escrever tira a escolha. Devolve `TalkChoice`; quem
 * abriu manda o comando ou o texto. Trocar de NPC apaga o que ia para o outro. Teclado: opções e botões nativos; quando a
 * conversa chega o foco vai ao primeiro assunto ou ao campo (quem escolhe o NPC fica onde está). Sem movimento próprio.
 */
@Component({
  selector: 'dv-talk-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvButton, DvChoice, DvField, DvInput, DvState],
  templateUrl: './talk-sheet.html',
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
  protected readonly topic = signal('');
  protected readonly text = signal('');

  private latest = 0;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    effect(() => {
      const npc = this.npc();
      untracked(() => {
        // O que foi escrito era para o outro NPC: não vai a este por engano.
        this.text.set('');
        this.topic.set('');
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
    root.querySelector<HTMLElement>('.topics input[type="radio"], textarea')?.focus();
  }

  /** Os assuntos como opções de escolha: a linha de apoio diz o que ele exige ("Teste", "Gasta a sua ação"). */
  protected readonly topicOptions = computed<ChoiceOption[]>(() =>
    (this.view()?.open_topics ?? []).map((t) => ({
      value: t.id,
      label: t.label,
      detail: [
        t.check ? `Pede um teste de ${t.check_skill ?? 'perícia'}` : '',
        t.costs_action ? 'Gasta a sua ação' : 'Não gasta a ação',
      ]
        .filter(Boolean)
        .join(' · '),
    })),
  );

  /** Há o que mandar: um assunto escolhido ou, no campo livre, algum texto. */
  protected readonly ready = computed(() => this.topic() !== '' || this.text().trim() !== '');

  /** Escolher um assunto só o marca (quem confirma é o botão) e tira o texto: é um ou outro, nunca os dois. */
  protected chooseTopic(topic: string): void {
    this.topic.set(topic);
    this.text.set('');
  }

  /** Escrever tira a escolha do assunto, pelo mesmo motivo. */
  protected typed(event: Event): void {
    const text = fieldValue(event);
    this.text.set(text);
    if (text.trim() !== '') {
      this.topic.set('');
    }
  }

  /** O botão "Conversar": manda o assunto marcado ou o texto livre. */
  protected send(): void {
    if (this.topic() !== '') {
      this.ref.close({ kind: 'topic', npc: this.npc(), topic: this.topic() });
    } else if (this.text().trim() !== '') {
      this.ref.close({ kind: 'free', npc: this.npc(), text: this.text().trim() });
    }
  }
}
