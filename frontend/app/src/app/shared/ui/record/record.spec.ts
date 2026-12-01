import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DvRecord } from './record';

@Component({
  imports: [DvRecord],
  template: `
    <ul class="dv-records" role="list">
      <dv-record name="Mesa de Ana">
        <span dvRecordMeta>em jogo</span>
        <button dvRecordActions type="button">Abrir</button>
        <button dvRecordActions type="button">Arquivar</button>
      </dv-record>
    </ul>
  `,
})
class Host {}

describe('DvRecord', () => {
  function render(): HTMLElement {
    const fixture = TestBed.createComponent(Host);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('mostra o nome, sem title nativo (o inteiro vai no tooltip quando cortado)', () => {
    const name = render().querySelector('.record__name');
    expect(name?.textContent).toBe('Mesa de Ana');
    expect(name?.hasAttribute('title')).toBe(false);
  });

  it('põe as anotações e as ações nos seus espaços, na ordem escrita', () => {
    const root = render();
    expect(root.querySelector('.record__meta')?.textContent).toContain('em jogo');
    const actions = Array.from(root.querySelectorAll('.record__actions button')).map(
      (b) => b.textContent,
    );
    expect(actions).toEqual(['Abrir', 'Arquivar']);
    expect(root.querySelector('.record__meta button')).toBeNull();
  });

  it('é um item de lista dentro do cartão da página', () => {
    const root = render();
    expect(root.querySelector('ul > dv-record .record.dv-card--page')).not.toBeNull();
  });
});
