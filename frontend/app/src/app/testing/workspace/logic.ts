import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import type { Action, Rule } from '@contract/api_responses';
import { SHEET_LIMITS } from '@shared/game/campaign-edit';
import { DvButton } from '@shared/ui/button/button';
import { DvDisclosure } from '@shared/ui/disclosure/disclosure';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvSelect } from '@shared/ui/select/select';
import { LinesField } from '../../features/editor/components/lines-field';
import { SYSTEM } from './campaign';
import { Desk } from './desk';
import { DemoResource, DemoSheetField } from './details';
import { DemoScript } from './script';

/** O centro da Lógica: a regra ou a ação como roteiro; o recurso, o campo da ficha e o kit em formulário. */
@Component({
  selector: 'dv-demo-logic',
  imports: [
    DemoResource,
    DemoScript,
    DemoSheetField,
    DvButton,
    DvDisclosure,
    DvField,
    DvIcon,
    DvInput,
    DvSelect,
    LinesField,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (piece(); as one) {
      <h2 class="dv-section">{{ one.name || 'Sem nome' }}</h2>
      <fieldset [disabled]="desk.locked()">
        <legend class="dv-visually-hidden">{{ rule() ? 'Regra' : 'Ação' }}</legend>
        <dv-field
          label="Nome"
          [hint]="rule() ? 'Só para você achar.' : 'É o que o jogador vê no botão.'"
        >
          <input dvInput data-name [value]="one.name" (input)="patch({ name: text($event) })" />
        </dv-field>
        @if (action(); as act) {
          <div class="pair">
            <dv-select
              label="Quem pode usar"
              [options]="roles"
              [value]="act.role"
              (valueChange)="patch({ role: $event })"
            />
            <dv-select
              label="Quem usa escolhe"
              [options]="aims"
              [value]="act.param ?? ''"
              (valueChange)="patch({ param: $event || null })"
            />
          </div>
        }
        <dv-demo-script
          [rule]="rule()"
          [action]="action()"
          [writeAfter]="writeAfter()"
          [typed]="typed()"
        />
        <dv-disclosure label="Avançado">
          <div class="more">
            <dv-field label="Para que serve" hint="Opcional.">
              <textarea
                dvInput
                rows="2"
                [value]="one.description"
                (input)="patch({ description: text($event) })"
              ></textarea>
            </dv-field>
            @if (action(); as act) {
              <label class="check">
                <input
                  type="checkbox"
                  [checked]="act.llm"
                  (change)="patch({ llm: $any($event.target).checked })"
                />
                O mestre de IA pode propor esta ação
              </label>
            }
          </div>
        </dv-disclosure>
        <div>
          <button dvButton="danger" dvSize="sm" type="button" (click)="desk.remove()">
            <dv-icon name="trash" size="sm" />Remover
          </button>
        </div>
      </fieldset>
    } @else if (desk.open().kind === 'resource') {
      <dv-demo-resource />
    } @else if (desk.open().kind === 'kit') {
      <h2 class="dv-section">Kit inicial</h2>
      <fieldset [disabled]="desk.locked()">
        <legend class="dv-visually-hidden">Kit inicial</legend>
        <dv-lines-field
          label="O que todo personagem leva ao nascer"
          [hint]="'Um item por linha, até ' + limits.kit + '.'"
          [lines]="desk.campaign().starting_kit"
          (linesChange)="kit($event)"
        />
        @if (weapons().length > 0) {
          <div class="weapons" role="group" aria-label="Armas do sistema">
            <span class="dv-note">Armas do sistema:</span>
            @for (weapon of weapons(); track weapon.id) {
              <button dvButton dvSize="sm" type="button" (click)="addWeapon(weapon.id)">
                <dv-icon name="add" size="sm" />{{ weapon.name }}
              </button>
            }
          </div>
        }
      </fieldset>
    } @else {
      <dv-demo-sheet-field />
    }
  `,
  styles: `
    :host,
    fieldset,
    .more {
      display: grid;
      align-content: start;
      gap: var(--dv-space-4);
      min-width: 0;
    }
    fieldset {
      margin: 0;
      padding: 0;
      border: 0;
    }
    .pair {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
      gap: var(--dv-space-4);
    }
    .check,
    .weapons {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: var(--dv-space-2);
      min-height: var(--dv-touch);
    }
  `,
})
export class DemoLogic {
  readonly writeAfter = input('');
  readonly typed = input('');
  protected readonly desk = inject(Desk);
  protected readonly text = fieldValue;
  protected readonly limits = SHEET_LIMITS;
  protected readonly roles = [
    { value: 'action', label: 'Os jogadores (gasta a vez)' },
    { value: 'host', label: 'Só o anfitrião' },
  ];
  protected readonly aims = [
    { value: '', label: 'Nada' },
    { value: 'character', label: 'Um personagem' },
    { value: 'npc', label: 'Um NPC' },
    { value: 'location', label: 'Um local' },
  ];
  private readonly id = computed(() => this.desk.open().id);
  protected readonly rule = computed<Rule | undefined>(() =>
    this.desk.open().kind === 'rule'
      ? this.desk.campaign().rules.find((r) => r.id === this.id())
      : undefined,
  );
  protected readonly action = computed<Action | undefined>(() =>
    this.desk.open().kind === 'action'
      ? this.desk.campaign().actions.find((a) => a.id === this.id())
      : undefined,
  );
  protected readonly piece = computed(() => this.rule() ?? this.action());
  /** As armas que ainda não estão no kit: elas entram pelo id, que é o que o motor confere. */
  protected readonly weapons = computed(() =>
    SYSTEM.weapons.filter((w) => !this.desk.campaign().starting_kit.includes(w.id)),
  );

  protected patch(patch: Record<string, unknown>): void {
    const rule = this.rule();
    const action = this.action();
    if (rule) {
      this.desk.setRule({ ...rule, ...patch });
    } else if (action) {
      this.desk.setAction({ ...action, ...patch });
    }
  }

  protected kit(items: readonly string[]): void {
    this.desk.campaign.update((c) => ({ ...c, starting_kit: [...items] }));
  }
  protected addWeapon(id: string): void {
    this.kit([...this.desk.campaign().starting_kit, id]);
  }
}
