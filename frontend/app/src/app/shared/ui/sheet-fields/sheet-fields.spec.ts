import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { SheetField } from '@contract/api_responses';
import { DvSheetFields, type SheetFieldChange } from './sheet-fields';

const FIELDS: SheetField[] = [
  {
    id: 'classe',
    name: 'Classe',
    description: 'O seu ofício.',
    kind: 'choice',
    options: ['Guerreiro', 'Ladino'],
    max_length: null,
    visible_to: 'all',
  },
  {
    id: 'alcunha',
    name: 'Alcunha',
    description: '',
    kind: 'text',
    options: [],
    max_length: 20,
    visible_to: 'all',
  },
  {
    id: 'historia',
    name: 'História',
    description: '',
    kind: 'note',
    options: [],
    max_length: 1000,
    visible_to: 'owner',
  },
];

@Component({
  imports: [DvSheetFields],
  template: `<dv-sheet-fields
    [fields]="fields"
    [values]="values()"
    [disabled]="disabled()"
    (valueChange)="changes.push($event)"
  />`,
})
class Host {
  fields = FIELDS;
  readonly values = signal<Record<string, string>>({ classe: 'Ladino', alcunha: 'Gato' });
  readonly disabled = signal(false);
  changes: SheetFieldChange[] = [];
}

async function render() {
  const fixture = TestBed.createComponent(Host);
  await fixture.whenStable();
  const el = fixture.nativeElement as HTMLElement;
  return { fixture, el, host: fixture.componentInstance };
}

describe('DvSheetFields', () => {
  it('mostra cada campo pelo tipo, com o valor atual e o limite de tamanho', async () => {
    const { el } = await render();
    const select = el.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('Ladino');
    expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
      '(nenhuma)',
      'Guerreiro',
      'Ladino',
    ]);
    const text = el.querySelector('input') as HTMLInputElement;
    expect(text.value).toBe('Gato');
    expect(text.maxLength).toBe(20);
    const note = el.querySelector('textarea') as HTMLTextAreaElement;
    expect(note.maxLength).toBe(1000);
    expect(el.textContent).toContain('O seu ofício.');
  });

  it('avisa o campo e o novo valor a cada mudança, inclusive ao limpar', async () => {
    const { el, host } = await render();
    const text = el.querySelector('input') as HTMLInputElement;
    text.value = 'Raposa';
    text.dispatchEvent(new Event('input'));
    const select = el.querySelector('select') as HTMLSelectElement;
    select.value = '';
    select.dispatchEvent(new Event('change'));
    expect(host.changes).toEqual([
      { id: 'alcunha', value: 'Raposa' },
      { id: 'classe', value: '' },
    ]);
  });

  it('bloqueia os campos quando a edição está bloqueada', async () => {
    const { fixture, el, host } = await render();
    host.disabled.set(true);
    await fixture.whenStable();
    expect(el.querySelector('select')?.disabled).toBe(true);
    expect(el.querySelector('input')?.disabled).toBe(true);
    expect(el.querySelector('textarea')?.disabled).toBe(true);
  });

  it('marca o campo que só o jogador e o anfitrião leem', async () => {
    const { el } = await render();
    expect(el.textContent).toContain('Só você e o anfitrião leem');
  });
});
