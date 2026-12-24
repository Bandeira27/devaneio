import { CdkDrag, CdkDropList, type CdkDragDrop } from '@angular/cdk/drag-drop';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { DvPiece, DvPieceBoard, DvPieceSlot, DvPieceTray } from './piece';

@Component({
  imports: [DvPiece, DvPieceBoard, DvPieceSlot, DvPieceTray],
  template: `
    <div dvPieceBoard>
      <div dvPieceTray><button dvPiece="effect:heal">Curar</button></div>
      <div class="se" dvPieceSlot="condition:" (placed)="placed.push($event)"></div>
      <div class="entao" dvPieceSlot="effect:" (placed)="placed.push($event)"></div>
    </div>
  `,
})
class Host {
  readonly placed: string[] = [];
}

describe('peças de encaixar', () => {
  async function build() {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const get = <T>(css: string, type: new (...args: never[]) => T): T =>
      fixture.debugElement.query(By.css(css)).injector.get(type);
    const stateOf = (css: string) =>
      (fixture.nativeElement as HTMLElement).querySelector(css)?.getAttribute('data-slot');
    return { fixture, get, stateOf };
  }

  it('com a peça no ar, cada encaixe diz se ela cabe; ao soltar, volta ao repouso', async () => {
    const { fixture, get, stateOf } = await build();
    const drag = get('button', CdkDrag);
    expect(stateOf('.se')).toBe('idle');

    drag.started.emit({ source: drag, event: new MouseEvent('mousemove') });
    await fixture.whenStable();
    expect([stateOf('.se'), stateOf('.entao')]).toEqual(['refuses', 'accepts']);

    drag.ended.emit({
      source: drag,
      distance: { x: 0, y: 0 },
      dropPoint: { x: 0, y: 0 },
      event: new MouseEvent('mouseup'),
    });
    await fixture.whenStable();
    expect([stateOf('.se'), stateOf('.entao')]).toEqual(['idle', 'idle']);
  });

  it('só o encaixe do tipo deixa a peça entrar, e a bandeja não recebe nada', async () => {
    const { get } = await build();
    const drag = get('button', CdkDrag);
    const enters = (css: string): boolean => {
      const list = get(css, CdkDropList);
      return list.enterPredicate(drag, list);
    };
    expect([enters('.se'), enters('.entao'), enters('[dvPieceTray]')]).toEqual([
      false,
      true,
      false,
    ]);
  });

  it('avisa o tipo da peça solta', async () => {
    const { fixture, get } = await build();
    const item = get('button', CdkDrag);
    get('.entao', CdkDropList).dropped.emit({ item } as unknown as CdkDragDrop<unknown>);
    expect(fixture.componentInstance.placed).toEqual(['effect:heal']);
  });
});
