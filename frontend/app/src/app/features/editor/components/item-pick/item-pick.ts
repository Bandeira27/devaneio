import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  ChangeDetectorRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';
import { entriesOf } from '@shared/game/campaign-index';
import type { ItemKind } from '@shared/game/references';
import { DvButton } from '@shared/ui/button/button';
import { DvField } from '@shared/ui/field/field';
import { fieldValue } from '@shared/ui/field/field-value';
import { DvInput } from '@shared/ui/field/input';
import { DvIcon } from '@shared/ui/icon/icon';
import { DvSelect, type SelectOption } from '@shared/ui/select/select';
import { sectionOfKind } from '../../editor-sections';
import { EditorStore } from '../../editor.store';

/** O valor da opção de criar: não pode ser id de nada (um id não tem caractere nulo). */
const NEW = '\u0000novo';

/**
 * A escolha de um item da campanha (onde o NPC começa, a facção dele) que também cria: a última opção pede só o nome ali
 * mesmo, e o item novo já fica escolhido. Quem usa não sai da ficha.
 *
 * - `kind`: o tipo de item oferecido. `none`: o texto de "nenhum"; sem ele, a escolha é obrigatória.
 * - `picked`: o id escolhido (`''` é nenhum), inclusive o do item recém-criado.
 *
 * Teclado: a lista é o `<select>` nativo; no nome, Enter cria e Esc desiste.
 */
@Component({
  selector: 'dv-item-pick',
  imports: [DvButton, DvField, DvIcon, DvInput, DvSelect],
  templateUrl: './item-pick.html',
  styleUrl: './item-pick.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemPick {
  readonly label = input.required<string>();
  readonly kind = input.required<ItemKind>();
  readonly value = input('');
  readonly none = input('');
  readonly error = input('');
  readonly picked = output<string>();

  private readonly store = inject(EditorStore);
  protected readonly new = NEW;
  protected readonly fieldValue = fieldValue;
  protected readonly creating = signal(false);
  protected readonly name = signal('');
  protected readonly one = computed(() => sectionOfKind(this.kind()).one);
  protected readonly options = computed<SelectOption[]>(() => {
    const campaign = this.store.campaign();
    return [
      ...(this.none() === '' ? [] : [{ value: '', label: this.none() }]),
      ...(campaign === null ? [] : entriesOf(campaign, this.kind())).map((e) => ({
        value: e.id,
        label: e.label,
      })),
      { value: NEW, label: `+ Criar ${this.one()}…` },
    ];
  });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly newName = viewChild<ElementRef<HTMLInputElement>>('newName');

  private readonly view = inject(ChangeDetectorRef);

  /** Desenha e foca o nome já: esperar o próximo quadro perderia as letras de quem digita logo depois de pedir. */
  private focusName(): void {
    this.view.detectChanges();
    this.newName()?.nativeElement.focus();
  }

  /** Fecha o nome e devolve o foco ao seletor. */
  protected close(): void {
    this.creating.set(false);
    afterNextRender(() => this.host.nativeElement.querySelector('select')?.focus(), {
      injector: this.injector,
    });
  }

  protected choose(value: string): void {
    this.name.set('');
    this.creating.set(value === NEW);
    if (value === NEW) {
      this.focusName();
    }
    if (value !== NEW) {
      this.picked.emit(value);
    }
  }

  protected create(): void {
    const name = this.name().trim();
    const position = name === '' ? null : this.store.add(this.kind(), name);
    const campaign = this.store.campaign();
    if (position !== null && campaign !== null) {
      this.close();
      this.picked.emit(entriesOf(campaign, this.kind())[position]?.id ?? '');
    }
  }
}
