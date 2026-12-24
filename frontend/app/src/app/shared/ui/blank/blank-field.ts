import {
  CdkConnectedOverlay,
  CdkOverlayOrigin,
  type ConnectedPosition,
} from '@angular/cdk/overlay';
import { ChangeDetectionStrategy, Component, computed, input, model, signal } from '@angular/core';
import { toIds, toNames, type FormulaName } from '../../game/formula-names';
import { fieldValue } from '../field/field-value';
import type { BlankOption } from './blank';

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
 * - `options`: valores prontos ("1d4", com "sorteia de 1 a 4"), numa lista que flutua embaixo do campo ao entrar nele. Escrever
 *   a fecha. Teclado: as setas a abrem e andam por ela, Enter escolhe só se a pessoa andou, Esc fecha.
 * - `names`: o valor é uma conta, e estes são os atributos e recursos que ela cita: o campo mostra e aceita o nome ("Força") e
 *   guarda a sigla (`FOR`). Enquanto se digita, o texto fica como foi escrito.
 */
@Component({
  selector: 'dv-blank-field',
  imports: [CdkConnectedOverlay, CdkOverlayOrigin],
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
  readonly options = input<readonly BlankOption[]>([]);
  readonly names = input<readonly FormulaName[]>([]);
  readonly value = model('');

  /** O que se está digitando e o valor que isso deu; vale até sair do campo ou o valor mudar por fora. */
  private readonly draft = signal<{ text: string; value: string } | null>(null);
  protected readonly shown = computed(() => {
    const draft = this.draft();
    return draft !== null && draft.value === this.value()
      ? draft.text
      : toNames(this.value(), this.names());
  });

  protected readonly listed = signal(false);
  /** A opção que as setas alcançaram; -1 enquanto a pessoa não andou pela lista. */
  protected readonly at = signal(-1);
  protected readonly showing = computed(() => this.listed() && this.options().length > 0);
  protected readonly positions: ConnectedPosition[] = [
    { originX: 'start', originY: 'bottom', overlayX: 'start', overlayY: 'top' },
    { originX: 'start', originY: 'top', overlayX: 'start', overlayY: 'bottom' },
  ];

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
    this.close();
    const text = fieldValue(event);
    const value = toIds(text, this.names());
    this.draft.set({ text, value });
    this.value.set(value);
  }

  protected open(): void {
    this.at.set(-1);
    this.listed.set(true);
  }

  protected close(): void {
    this.listed.set(false);
  }

  protected leave(): void {
    this.close();
    this.draft.set(null);
  }

  protected pick(option: BlankOption): void {
    this.leave();
    this.value.set(option.value);
  }

  protected key(event: KeyboardEvent): void {
    const count = this.options().length;
    if (count === 0) {
      return;
    }
    const chosen = this.showing() ? this.options()[this.at()] : undefined;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!this.showing()) {
        this.open();
      }
      const down = event.key === 'ArrowDown';
      this.at.update((at) =>
        at < 0 ? (down ? 0 : count - 1) : (at + (down ? 1 : -1) + count) % count,
      );
    } else if (event.key === 'Enter' && chosen !== undefined) {
      event.preventDefault();
      event.stopPropagation(); // a escolha é daqui; sem ela, Enter é de quem usa o campo
      this.pick(chosen);
    } else if (event.key === 'Escape' && this.showing()) {
      event.stopPropagation();
      this.close();
    }
  }
}
