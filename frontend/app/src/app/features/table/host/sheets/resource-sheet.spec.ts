import { TestBed } from '@angular/core/testing';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { ResourceSheet, type ResourceSheetData } from './resource-sheet';

function mount(data: ResourceSheetData) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: SHEET_DATA, useValue: data },
      { provide: SheetRef, useValue: { close } },
    ],
  });
  const fixture = TestBed.createComponent(ResourceSheet);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, close, fixture };
}

const DATA: ResourceSheetData = {
  targets: [
    { id: 'bia', name: 'Bia', kind: 'character' },
    { id: 'ferreiro', name: 'Bram', kind: 'npc' },
  ],
  resources: [
    { id: 'MANA', name: 'Mana', description: '', min: 0, max: 10, visible_to: 'all' },
    { id: 'OURO', name: 'Ouro', description: '', min: 0, max: 99, visible_to: 'all' },
  ],
};

function pick(el: HTMLElement, legend: string, label: string): void {
  const group = Array.from(el.querySelectorAll('fieldset')).find((f) =>
    f.textContent?.includes(legend),
  );
  const input = Array.from(group?.querySelectorAll('label') ?? [])
    .find((l) => l.textContent?.includes(label))
    ?.querySelector('input') as HTMLInputElement;
  input.click();
}

function submit(el: HTMLElement): void {
  el.querySelector('form')?.dispatchEvent(new Event('submit', { cancelable: true }));
}

describe('ResourceSheet', () => {
  it('soma 1 do primeiro recurso do primeiro alvo por padrão', () => {
    const { el, close } = mount(DATA);
    submit(el);
    expect(close).toHaveBeenCalledWith('mudar bia MANA +1');
  });

  it('tira de um NPC e define um valor, conforme o modo', async () => {
    const { el, close, fixture } = mount(DATA);
    pick(el, 'Quem', 'Bram');
    pick(el, 'Recurso', 'Ouro');
    pick(el, 'Como', 'Tirar');
    fixture.detectChanges();
    submit(el);
    expect(close).toHaveBeenLastCalledWith('mudar ferreiro OURO -1');
    pick(el, 'Como', 'Definir');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    submit(el);
    expect(close).toHaveBeenLastCalledWith('definir ferreiro OURO 1');
  });

  it('definir respeita o limite do recurso ao trocar de um para outro', async () => {
    const { el, close, fixture } = mount({
      ...DATA,
      resources: [
        { id: 'MANA', name: 'Mana', description: '', min: 3, max: 10, visible_to: 'all' },
      ],
    });
    pick(el, 'Como', 'Definir');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    submit(el);
    expect(close).toHaveBeenCalledWith('definir bia MANA 3'); // 1 estava abaixo do mínimo e subiu para ele
  });

  it('sem recursos no sistema diz isso e não mostra o formulário', () => {
    const { el } = mount({ ...DATA, resources: [] });
    expect(el.textContent).toContain('não tem recursos');
    expect(el.querySelector('form')).toBeNull();
  });

  it('sem ninguém para ajustar diz isso', () => {
    const { el } = mount({ ...DATA, targets: [] });
    expect(el.textContent).toContain('Não há ninguém');
    expect(el.querySelector('form')).toBeNull();
  });
});
