import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { fieldValue } from '../field/field-value';

let nextId = 0;

/**
 * Um campo de texto curto dentro de uma frase montável: o "quanto" de um efeito ("perde [5] de Estresse") ou o número
 * de uma condição. Parece uma lacuna (sublinhado, fundo de painel, a fonte da frase), mas se escreve. `value` é de
 * duas vias e muda a cada tecla; quem usa decide o que vale.
 *
 * - `label`: o nome acessível ("Quanto").
 * - `invalid`: o motivo de o texto não valer ("“XYZ” não é atributo nem recurso"): cor de erro, `aria-invalid` e o
 *   motivo escrito logo depois do campo, ligado por `aria-describedby`. Nunca só cor.
 * - `wide`: o campo de uma conta (`FOR + 1`), mais largo que o de um número.
 * - `integer`: só aceita inteiro (o número de uma condição); o que não é, o próprio campo marca, porque quem usa não
 *   guarda texto que não é número e não veria o que foi escrito.
 */
@Component({
  selector: 'dv-blank-field',
  templateUrl: './blank-field.html',
  styleUrl: './blank-field.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvBlankField {
  readonly label = input.required<string>();
  readonly placeholder = input('');
  readonly invalid = input('');
  readonly wide = input(false);
  readonly integer = input(false);
  readonly value = model('');

  protected readonly id = `dv-blank-field-${nextId++}`;
  /** O motivo de não valer: o de quem usa ou, num campo de inteiro, o do próprio texto. */
  protected readonly problem = computed(() => {
    if (this.invalid()) {
      return this.invalid();
    }
    return this.integer() && !/^\d+$/.test(this.value().trim()) ? 'um número inteiro, como 3' : '';
  });
  protected readonly describedBy = computed(() => (this.problem() ? `${this.id}-why` : null));

  protected write(event: Event): void {
    this.value.set(fieldValue(event));
  }
}
