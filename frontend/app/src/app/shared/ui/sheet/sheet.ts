import { DIALOG_DATA, Dialog, DialogRef } from '@angular/cdk/dialog';
import { createGlobalPositionStrategy } from '@angular/cdk/overlay';
import { Injectable, InjectionToken, Injector, Type, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { isWide } from '../wide';
import { attachDrag } from './sheet-drag';

/** Dados que quem abre a folha passa ao componente dela. */
export const SHEET_DATA = DIALOG_DATA as InjectionToken<unknown>;

/** A folha vista de dentro: o componente dela fecha a folha, devolvendo um resultado, por aqui. */
export abstract class SheetRef<R = unknown> {
  abstract close(result?: R): void;
}

/** Como abrir uma folha: o nome para o leitor de tela e os dados para o componente. */
export interface SheetOptions {
  /** Nome da folha para o leitor de tela. */
  label: string;
  data?: unknown;
  /** De onde o componente da folha herda seus provedores (por exemplo, o store da página que a abriu). */
  injector?: Injector;
  /** `start`: uma gaveta presa à borda esquerda, na altura da tela (a navegação do celular), em vez da folha do pé. */
  side?: 'start';
}

/** Onde o diálogo (tela larga) começa, a partir do topo. Somado ao `--dv-sheet-max-height` (85dvh) cabe na tela. */
const DIALOG_TOP = '8dvh';

/**
 * Folha que sobe do pé da tela no celular e vira diálogo centralizado na tela larga; com `side: 'start'` é uma gaveta
 * que entra pela esquerda, na altura da tela, em qualquer largura. É um diálogo modal do CDK, com
 * foco preso e devolvido a quem abriu. A folha do pé também se arrasta para baixo para fechar (`sheet-drag.ts`).
 * O visual e o movimento estão em `styles/sheet.css`. Resolve com o resultado, ou `undefined` se foi fechada sem escolher.
 *
 * O CDK remove o painel assim que fecha, então o fechamento é feito aqui: `Esc`, clique no fundo e `SheetRef.close`
 * marcam a folha como saindo, esperam a animação de saída (sem esperar nada se o movimento está reduzido ou não há
 * animação) e só então fecham o diálogo. O estado final nunca espera: nada na tela depende do fim da animação.
 */
@Injectable({ providedIn: 'root' })
export class Sheet {
  private readonly dialog = inject(Dialog);
  private readonly injector = inject(Injector);

  open<R = void>(component: Type<unknown>, options: SheetOptions): Promise<R | undefined> {
    const side = options.side === 'start';
    const dialog = !side && isWide(); // tela larga: diálogo no alto, centrado na horizontal
    const ref = this.dialog.open<R>(component, {
      ariaLabel: options.label,
      data: options.data,
      injector: options.injector,
      panelClass: side
        ? ['dv-sheet', 'dv-sheet--side']
        : dialog
          ? ['dv-sheet', 'dv-sheet--dialog']
          : 'dv-sheet',
      backdropClass: 'dv-sheet-backdrop',
      disableClose: true, // Esc e fundo passam por `leave`, abaixo, para animar a saída
      autoFocus: 'first-tabbable', // o primeiro campo da folha leva `cdkFocusInitial`
      restoreFocus: true,
      positionStrategy: side
        ? createGlobalPositionStrategy(this.injector).left('0').top('0')
        : dialog
          ? createGlobalPositionStrategy(this.injector).top(DIALOG_TOP).centerHorizontally() // preso pelo topo: se a altura muda, a lista de cima não pula
          : createGlobalPositionStrategy(this.injector).bottom('0').centerHorizontally(),
      providers: (dialogRef) => [
        { provide: SheetRef, useValue: { close: (result?: R) => this.leave(dialogRef, result) } },
      ],
    });
    ref.keydownEvents.subscribe((event) => {
      if (event.key === 'Escape') {
        this.leave(ref, undefined);
      }
    });
    ref.backdropClick.subscribe(() => this.leave(ref, undefined));
    if (!side && !dialog) {
      // A folha do pé da tela é um drawer: o dedo a agarra pela alça ou pelo cabeçalho e a arrasta para baixo.
      attachDrag(ref.overlayRef.overlayElement, ref.overlayRef.backdropElement, () =>
        this.leave(ref, undefined),
      );
    }
    return firstValueFrom(ref.closed, { defaultValue: undefined });
  }

  /** Anima a saída e fecha o diálogo com o resultado. Chamado várias vezes, só a primeira vale. */
  private leave<R>(ref: DialogRef<R>, result: R | undefined): void {
    const pane = ref.overlayRef.overlayElement;
    if (pane.classList.contains('dv-sheet--leaving')) {
      return;
    }
    pane.classList.add('dv-sheet--leaving');
    ref.overlayRef.backdropElement?.classList.add('dv-sheet-backdrop--leaving');
    const seconds = parseFloat(getComputedStyle(pane).animationDuration);
    let done = false;
    const finish = (): void => {
      if (!done) {
        done = true;
        ref.close(result);
      }
    };
    if (!(seconds > 0)) {
      finish(); // sem animação (jsdom, movimento ausente): fecha já
      return;
    }
    // `animationend` borbulha: só o da própria folha conta (o de um filho não pode cortar a saída).
    pane.addEventListener('animationend', (event) => {
      if (event.target === pane) {
        finish();
      }
    });
    setTimeout(finish, seconds * 1000 * 1.5); // se o fim da animação não vier, não prende a folha
  }
}
