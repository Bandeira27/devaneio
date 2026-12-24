import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import type { ItemKind } from '@shared/game/campaign-edit';
import { DvField } from '@shared/ui/field/field';
import { DvInput } from '@shared/ui/field/input';
import { EditorStore } from '../editor.store';

/**
 * O identificador de um item. Num recurso é o nome dele nas fórmulas (`ESTRESSE`), e a dica diz o que trocá-lo muda. O id
 * acompanha o nome enquanto o autor não o escreve; ao escrevê-lo, vale quando ele confirma (sai do campo ou aperta Enter), não a
 * cada tecla: um valor no meio do caminho poderia igualar o id de outro item e fundir os dois. Id vazio ou repetido é
 * recusado com a frase, e o campo volta ao valor de antes. Quase ninguém mexe nele: mora no fim da ficha, em "Mais opções".
 */
@Component({
  selector: 'dv-id-field',
  imports: [DvField, DvInput],
  templateUrl: './id-field.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IdField {
  readonly kind = input.required<ItemKind>();
  readonly id = input.required<string>();
  /** O que o id acompanha, na dica ("o nome"; "o texto"). */
  readonly follows = input('o nome');
  /** Onde o item está na campanha (`locations.2`), para achar os erros dele. */
  readonly path = input.required<string>();

  protected readonly store = inject(EditorStore);
  protected readonly idError = signal('');

  private readonly resource = computed(() => this.kind() === 'resource');
  /** O nome do identificador: num recurso, "Nome nas fórmulas". */
  protected readonly idLabel = computed(() =>
    this.resource() ? 'Nome nas fórmulas' : 'Identificador',
  );
  protected readonly idHint = computed(() => {
    if (this.store.isAuto(this.kind(), this.id())) {
      const how = this.resource() ? ' As fórmulas o chamam assim.' : '';
      return `Acompanha ${this.follows()}.${how} Escreva aqui para fixar outro.`;
    }
    return this.resource()
      ? 'Maiúsculas sem acento, números e _. Trocar muda as regras e fórmulas que o usam; nas mesas em andamento, este recurso volta ao valor inicial.'
      : 'Letras minúsculas sem acento, números, - e _.';
  });

  protected commit(event: Event): void {
    const input = event.target as HTMLInputElement;
    const problem = this.store.setId(this.kind(), this.id(), input.value.trim());
    this.idError.set(problem);
    if (problem !== '') {
      input.value = this.id();
    }
  }
}
