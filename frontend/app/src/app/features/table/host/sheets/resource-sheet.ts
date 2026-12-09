import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import type { ResourceInfo } from '@contract/api_responses';
import { CommandError, MAX_AMOUNT, changeResource, setResource } from '@shared/game/commands';
import type { ToolTarget } from '@shared/game/host';
import { DvButton } from '@shared/ui/button/button';
import { DvChoice, type ChoiceOption } from '@shared/ui/choice/choice';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { DvSheetHead } from '@shared/ui/sheet/sheet-head';
import { DvSheetFoot } from '@shared/ui/sheet/sheet-foot';
import { DvStepper } from '@shared/ui/stepper/stepper';

/** O que a folha de ajustar recurso recebe: quem pode ser alvo e os recursos que o sistema declara. */
export interface ResourceSheetData {
  targets: ToolTarget[];
  resources: ResourceInfo[];
}

/** Como o valor muda: soma, tira ou põe um valor certo. */
export type ResourceMode = 'somar' | 'tirar' | 'definir';

const MODES: ChoiceOption[] = [
  { value: 'somar', label: 'Somar', detail: 'Aumenta o valor' },
  { value: 'tirar', label: 'Tirar', detail: 'Diminui o valor' },
  { value: 'definir', label: 'Definir', detail: 'Põe um valor certo' },
];

/**
 * Folha de ajustar um recurso à mão (ouro, mana, estresse): quem, qual recurso, como (somar, tirar ou definir) e
 * quanto. Devolve a linha `mudar` ou `definir`; o motor para no limite do recurso ou recusa o valor fora dele.
 */
@Component({
  selector: 'dv-resource-sheet',
  imports: [DvSheetHead, DvSheetFoot, DvButton, DvChoice, DvStepper],
  templateUrl: './resource-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResourceSheet {
  protected readonly data = inject(SHEET_DATA) as ResourceSheetData;
  protected readonly ref = inject<SheetRef<string>>(SheetRef);
  protected readonly modes = MODES;
  protected readonly target = signal(this.data.targets[0]?.id ?? '');
  protected readonly resource = signal(this.data.resources[0]?.id ?? '');
  protected readonly mode = signal<string>('somar');
  protected readonly amount = signal(1);
  protected readonly error = signal('');

  protected readonly targetOptions = computed<ChoiceOption[]>(() =>
    this.data.targets.map((t) => ({
      value: t.id,
      label: t.name,
      detail: t.kind === 'npc' ? 'NPC' : 'Personagem',
    })),
  );
  protected readonly resourceOptions = computed<ChoiceOption[]>(() =>
    this.data.resources.map((r) => ({
      value: r.id,
      label: r.name,
      detail: `De ${r.min} a ${r.max}`,
    })),
  );
  private readonly selected = computed(() =>
    this.data.resources.find((r) => r.id === this.resource()),
  );
  /** Os limites da quantia: somar e tirar andam de 1 a `MAX_AMOUNT`; definir fica dentro dos limites do recurso. */
  protected readonly bounds = computed(() => {
    const resource = this.selected();
    return this.mode() === 'definir' && resource !== undefined
      ? { min: resource.min, max: resource.max }
      : { min: 1, max: MAX_AMOUNT };
  });
  protected readonly label = computed(() => (this.mode() === 'definir' ? 'Novo valor' : 'Quantia'));
  protected readonly action = computed(() =>
    this.mode() === 'somar' ? 'Somar' : this.mode() === 'tirar' ? 'Tirar' : 'Definir',
  );

  constructor() {
    // Trocar de modo ou de recurso muda os limites: a quantia volta para dentro deles.
    effect(() => {
      const { min, max } = this.bounds();
      const value = this.amount();
      const clamped = Math.min(max, Math.max(min, value));
      if (clamped !== value) {
        this.amount.set(clamped);
      }
    });
  }

  protected send(): void {
    try {
      const mode = this.mode();
      const line =
        mode === 'definir'
          ? setResource(this.target(), this.resource(), this.amount())
          : changeResource(
              this.target(),
              this.resource(),
              mode === 'tirar' ? -this.amount() : this.amount(),
            );
      this.ref.close(line);
    } catch (error) {
      this.error.set(
        error instanceof CommandError ? error.message : 'Não foi possível montar o comando.',
      );
    }
  }
}
