import { CdkMenu, CdkMenuItem, CdkMenuItemRadio, CdkMenuTrigger } from '@angular/cdk/menu';
import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  computed,
  inject,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { DvIcon } from '../icon/icon';
import { Sheet } from '../sheet/sheet';
import { BlankSheet, type BlankSheetData } from './blank-sheet';

/** Uma escolha de uma lacuna: o valor que volta, o texto que entra na frase e, se não vale ali, o motivo. */
export interface BlankOption {
  value: string;
  /** O texto no menu. */
  label: string;
  /** O texto na frase, quando difere do menu (o menu diz "O grupo for para um lugar"; a frase, "o grupo for para"). */
  text?: string;
  /** Uma linha de apoio ("Quem o evento afetou"); numa opção desabilitada, o motivo. */
  hint?: string;
  disabled?: boolean;
}

let nextId = 0;

/** A partir de que largura a lacuna abre um menu ao lado (abaixo disso, uma folha no pé da tela). */
const MENU_FROM = '(min-width: 48rem)';

/**
 * Uma lacuna de uma frase montável ("Quando [o grupo for para ▾] [Caverna ▾]…"): um botão sublinhado, com o texto da
 * escolha, que abre as escolhas que valem ali. Em tela larga abre um menu ao lado (CDK Menu: setas, Enter, Esc, foco
 * devolvido); em tela estreita, uma folha no pé da tela com alvos grandes (`Sheet`). `value` é de duas vias.
 *
 * - `label`: o que a lacuna escolhe ("Recurso"), título do menu e começo do nome acessível ("Recurso: Estresse").
 * - `options`: as escolhas; a desabilitada aparece com o motivo em `hint` e não se escolhe.
 * - `placeholder`: o texto sem escolha (tracejado e em itálico, "escolha").
 * - `invalid`: o motivo de a escolha atual não valer mais (o gatilho mudou e "essa pessoa" sumiu): a lacuna fica com
 *   a cor de erro e um ícone, e o motivo aparece escrito logo depois dela (ligado por `aria-describedby`). Nunca só
 *   cor.
 * - `action`: em vez de guardar uma escolha, a lacuna é uma ação ("+ condição"): visual de ação, itens simples, nome
 *   acessível só o `label`; cada escolha sai por `picked` e a lacuna continua igual (o foco fica nela).
 *
 * Um valor que não está nas opções (um item que foi removido) aparece como "não existe mais", marcado como inválido.
 * Movimento: só a cor ao apontar; o menu e a folha têm o movimento deles.
 */
@Component({
  selector: 'dv-blank',
  imports: [CdkMenu, CdkMenuItem, CdkMenuItemRadio, CdkMenuTrigger, DvIcon, NgTemplateOutlet],
  templateUrl: './blank.html',
  styleUrl: './blank.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DvBlank {
  readonly label = input.required<string>();
  readonly options = input.required<readonly BlankOption[]>();
  readonly placeholder = input('escolha');
  readonly invalid = input('');
  readonly action = input(false);
  readonly value = model('');
  /** A escolha feita numa lacuna de ação. */
  readonly picked = output<string>();

  private readonly sheet = inject(Sheet);
  private readonly injector = inject(Injector);
  /** Menu ao lado ou folha: acompanha a largura da tela (girar o aparelho troca na próxima abertura). */
  protected readonly menu = signal(matches());

  protected readonly whyId = `dv-blank-why-${nextId++}`;
  /** A escolha atual, se está nas opções. */
  private readonly selected = computed(() => this.options().find((o) => o.value === this.value()));
  /** O valor aponta para algo que não está mais nas opções (foi removido). */
  private readonly gone = computed(() => this.value() !== '' && this.selected() === undefined);
  protected readonly empty = computed(
    () => !this.action() && this.value() === '' && this.selected() === undefined,
  );
  /** O texto na frase: a escolha, "não existe mais" ou o `placeholder`. */
  protected readonly shown = computed(() => {
    if (this.action()) {
      return this.placeholder();
    }
    if (this.gone()) {
      return 'não existe mais';
    }
    return this.selected()?.text ?? this.selected()?.label ?? this.placeholder();
  });
  /** Por que a escolha não vale: o motivo de quem usa, ou o item que foi removido. */
  protected readonly problem = computed(() => {
    if (this.action()) {
      return '';
    }
    return this.invalid() || (this.gone() ? 'escolha outro' : '');
  });
  protected readonly accessibleName = computed(() =>
    this.action() ? this.label() : `${this.label()}: ${this.shown()}`,
  );

  constructor() {
    if (typeof matchMedia === 'function') {
      const query = matchMedia(MENU_FROM);
      const follow = (): void => this.menu.set(query.matches);
      query.addEventListener?.('change', follow);
      inject(DestroyRef).onDestroy(() => query.removeEventListener?.('change', follow));
    }
  }

  protected pick(value: string): void {
    if (this.action()) {
      this.picked.emit(value);
    } else {
      this.value.set(value);
    }
  }

  /** Tela estreita: as escolhas sobem numa folha; o foco volta à lacuna ao fechar (a `Sheet` cuida disso). */
  protected async openSheet(): Promise<void> {
    const data: BlankSheetData = { options: this.options(), value: this.value() };
    const picked = await this.sheet.open<string>(BlankSheet, {
      label: this.label(),
      data: { ...data, title: this.label() },
      injector: this.injector,
    });
    if (picked !== undefined) {
      this.pick(picked);
    }
  }
}

function matches(): boolean {
  return typeof matchMedia === 'function' && matchMedia(MENU_FROM).matches;
}
