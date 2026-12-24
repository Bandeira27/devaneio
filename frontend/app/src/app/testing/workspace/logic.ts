import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Desk } from './desk';
import { DemoResource, DemoSheetField } from './details';
import { DemoScript } from './script';

/** O centro da Lógica: a regra ou a ação como roteiro, o recurso ou o campo da ficha em formulário. */
@Component({
  selector: 'dv-demo-logic',
  imports: [DemoResource, DemoScript, DemoSheetField],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rule(); as one) {
      <h2 class="dv-section">{{ one.name }}</h2>
      <dv-demo-script [rule]="one" [writeAfter]="writeAfter()" [typed]="typed()" />
    } @else if (action(); as one) {
      <h2 class="dv-section">{{ one.name }}</h2>
      <p class="dv-note">{{ one.description }}</p>
      <dv-demo-script [action]="one" [writeAfter]="writeAfter()" [typed]="typed()" />
    } @else if (desk.open().kind === 'resource') {
      <dv-demo-resource />
    } @else {
      <dv-demo-sheet-field />
    }
  `,
  styles: `
    :host {
      display: grid;
      align-content: start;
      gap: var(--dv-space-4);
      min-width: 0;
    }
  `,
})
export class DemoLogic {
  readonly writeAfter = input('');
  readonly typed = input('');
  protected readonly desk = inject(Desk);
  private readonly id = computed(() => this.desk.open().id);
  protected readonly rule = computed(() =>
    this.desk.open().kind === 'rule'
      ? this.desk.campaign().rules.find((r) => r.id === this.id())
      : undefined,
  );
  protected readonly action = computed(() =>
    this.desk.open().kind === 'action'
      ? this.desk.campaign().actions.find((a) => a.id === this.id())
      : undefined,
  );
}
