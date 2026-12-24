import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { Desk } from './desk';
import { DemoScript } from './script';

/** O centro da Lógica: a regra ou a ação aberta, como roteiro. */
@Component({
  selector: 'dv-demo-logic',
  imports: [DemoScript],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (rule(); as one) {
      <h2 class="dv-section">{{ one.name }}</h2>
      <dv-demo-script [rule]="one" [writeAfter]="writeAfter()" [typed]="typed()" />
    } @else if (action(); as one) {
      <h2 class="dv-section">{{ one.name }}</h2>
      <p class="dv-note">{{ one.description }}</p>
      <dv-demo-script [action]="one" [writeAfter]="writeAfter()" [typed]="typed()" />
    } @else {
      <h2 class="dv-section">{{ other()?.name }}</h2>
      <p class="dv-note">
        {{ other()?.description }} Recursos e ficha continuam em formulário, como hoje: o protótipo
        não os redesenha.
      </p>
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
  private readonly desk = inject(Desk);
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
  protected readonly other = computed(() =>
    [...this.desk.campaign().resources, ...this.desk.campaign().sheet].find(
      (one) => one.id === this.id(),
    ),
  );
}
