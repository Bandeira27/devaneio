import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import type { ActionInfo } from '@contract/api_responses';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice, type ChoiceOption } from '@shared/ui/choice/choice';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { DvSheetFoot } from '@shared/ui/sheet/sheet-foot';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';

/** O que a folha de usar uma ação recebe: as ações que quem pediu usa e quem pode ser alvo de cada tipo. */
export interface UseSheetData {
  actions: ActionInfo[];
  npcs: { id: string; name: string }[];
  characters: { id: string; name: string }[];
  exits: { id: string; name: string }[];
}

const AIMS = {
  npc: { legend: 'Alvo', empty: 'Não há ninguém aqui para ser o alvo.' },
  character: { legend: 'Alvo', empty: 'Não há personagem para ser o alvo.' },
  location: { legend: 'Destino', empty: 'Não há saídas daqui.' },
} as const;

/**
 * Folha de usar uma ação própria do autor: a lista de ações (com o que cada uma faz, escrito pelo autor) e, se a ação pede
 * um alvo, a escolha dele. O botão do rodapé diz o que vai acontecer; devolve a linha de comando (`usar <ação> [alvo]`).
 * A do anfitrião não gasta a ação de ninguém, e a dos jogadores gasta a de quem usa.
 */
@Component({
  selector: 'dv-use-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvButton, DvChoice],
  templateUrl: './use-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class UseSheet {
  protected readonly data = inject(SHEET_DATA) as UseSheetData;
  protected readonly ref = inject<SheetRef<string>>(SheetRef);

  protected readonly options: ChoiceOption[] = this.data.actions.map((a) => ({
    value: a.id,
    label: a.name,
    detail: a.description || (a.role === 'host' ? 'Só o anfitrião' : undefined),
  }));
  protected readonly actionId = signal(this.data.actions[0]?.id ?? '');
  protected readonly action = computed(
    () => this.data.actions.find((a) => a.id === this.actionId()) ?? null,
  );

  /** O que o alvo escolhido pode ser, pelo que a ação pede. */
  private readonly pool = computed(() => {
    switch (this.action()?.param) {
      case 'npc':
        return this.data.npcs;
      case 'character':
        return this.data.characters;
      case 'location':
        return this.data.exits;
      default:
        return [];
    }
  });
  protected readonly targets = computed<ChoiceOption[]>(() =>
    this.pool().map((t) => ({ value: t.id, label: t.name })),
  );
  protected readonly aim = computed(() => {
    const param = this.action()?.param;
    return param === null || param === undefined ? null : AIMS[param];
  });

  /** O alvo que o autor escolheu, ou o primeiro da lista enquanto ele não escolhe. */
  private readonly picked = signal('');
  protected readonly target = computed(() => {
    const options = this.targets();
    return options.some((t) => t.value === this.picked())
      ? this.picked()
      : (options[0]?.value ?? '');
  });
  protected pick(value: string): void {
    this.picked.set(value);
  }
  protected setAction(value: string): void {
    this.actionId.set(value);
  }

  /** Falta o alvo que a ação pede (a lista dele está vazia). */
  protected readonly missingTarget = computed(() => this.aim() !== null && this.target() === '');
  protected readonly targetName = computed(
    () => this.pool().find((t) => t.id === this.target())?.name ?? '',
  );

  protected readonly submit = computed(() => {
    const action = this.action();
    if (action === null) {
      return 'Usar';
    }
    const target = this.targetName();
    if (action.param === null || target === '') {
      return action.name; // sem alvo a escolher, ou sem ninguém para ser o alvo: o botão não termina em "em" solto
    }
    return action.param === 'location'
      ? `${action.name}: ${target}`
      : `${action.name} em ${target}`;
  });

  protected readonly command = computed(() => {
    const action = this.action();
    if (action === null) {
      return '';
    }
    return action.param === null ? `usar ${action.id}` : `usar ${action.id} ${this.target()}`;
  });
}
