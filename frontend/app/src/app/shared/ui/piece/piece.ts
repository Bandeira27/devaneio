import { CdkDrag, CdkDropList, CdkDropListGroup, type CdkDragDrop } from '@angular/cdk/drag-drop';
import { Directive, computed, inject, input, output, signal } from '@angular/core';

/** O que um encaixe faz com a peça que está no ar: nada (nenhuma está), aceita ou recusa. */
export type SlotState = 'idle' | 'accepts' | 'refuses';

/**
 * A área em que peças se arrastam até encaixes: guarda qual peça está no ar, para cada encaixe dizer se a aceita antes
 * de ela ser solta. Tudo que está dentro dela (bandejas e encaixes) fica ligado.
 */
@Directive({ selector: '[dvPieceBoard]', hostDirectives: [CdkDropListGroup] })
export class DvPieceBoard {
  /** O tipo da peça que está no ar, ou `null`. */
  readonly lifted = signal<string | null>(null);
}

/** De onde as peças saem: elas voltam para cá quando nenhum encaixe as aceita, e nada se solta aqui. */
@Directive({ selector: '[dvPieceTray]', hostDirectives: [CdkDropList] })
export class DvPieceTray {
  constructor() {
    const list = inject(CdkDropList);
    list.sortingDisabled = true;
    list.enterPredicate = () => false;
  }
}

/**
 * Uma peça que se arrasta; o valor é o tipo dela (`effect:heal`). Arrastar é só um atalho do ponteiro: quem usa põe a
 * diretiva num botão, e o clique (ou Enter) tem de fazer o mesmo. `dvPieceFixed` a prende no lugar.
 */
@Directive({
  selector: '[dvPiece]',
  hostDirectives: [
    { directive: CdkDrag, inputs: ['cdkDragData: dvPiece', 'cdkDragDisabled: dvPieceFixed'] },
  ],
})
export class DvPiece {
  constructor() {
    const board = inject(DvPieceBoard);
    const drag = inject<CdkDrag<string>>(CdkDrag);
    drag.started.subscribe(() => board.lifted.set(drag.data));
    drag.ended.subscribe(() => board.lifted.set(null));
  }
}

/**
 * Um encaixe: aceita as peças cujo tipo começa com o valor (`condition:`) e avisa com `placed`. Enquanto uma peça está no
 * ar, `state` diz se ela cabe aqui (também em `data-slot`, para o estilo); quem usa escreve o motivo da recusa.
 */
@Directive({
  selector: '[dvPieceSlot]',
  exportAs: 'dvPieceSlot',
  hostDirectives: [CdkDropList],
  host: { '[attr.data-slot]': 'state()' },
})
export class DvPieceSlot {
  readonly prefix = input.required<string>({ alias: 'dvPieceSlot' });
  /** O tipo da peça solta aqui. */
  readonly placed = output<string>();

  private readonly board = inject(DvPieceBoard);
  readonly state = computed<SlotState>(() => {
    const lifted = this.board.lifted();
    return lifted === null ? 'idle' : this.accepts(lifted) ? 'accepts' : 'refuses';
  });

  constructor() {
    const list = inject(CdkDropList);
    list.sortingDisabled = true;
    list.enterPredicate = (drag: CdkDrag<string>) => this.accepts(drag.data);
    list.dropped.subscribe((event: CdkDragDrop<unknown, unknown, string>) =>
      this.placed.emit(event.item.data),
    );
  }

  private accepts(piece: string): boolean {
    return piece.startsWith(this.prefix());
  }
}
