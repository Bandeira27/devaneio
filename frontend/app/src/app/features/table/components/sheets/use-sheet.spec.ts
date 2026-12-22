import { TestBed } from '@angular/core/testing';
import { accessibleName, allByRole, byRole } from '../../../../testing/query';
import type { ActionInfo } from '@contract/api_responses';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { UseSheet, type UseSheetData } from './use-sheet';

function mount(data: UseSheetData) {
  const close = vi.fn();
  TestBed.configureTestingModule({
    providers: [
      { provide: SHEET_DATA, useValue: data },
      { provide: SheetRef, useValue: { close } },
    ],
  });
  const fixture = TestBed.createComponent(UseSheet);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, close, fixture };
}

const SPELL: ActionInfo = {
  id: 'feitico',
  name: 'Lançar feitiço',
  description: 'Um golpe de magia.',
  role: 'action',
  param: 'npc',
};
const PRAYER: ActionInfo = {
  id: 'prece',
  name: 'Fazer uma prece',
  description: '',
  role: 'action',
  param: null,
};
const PUNISH: ActionInfo = {
  id: 'punir',
  name: 'Punir o grupo',
  description: '',
  role: 'host',
  param: null,
};
const RUN: ActionInfo = {
  id: 'correr',
  name: 'Correr para um lugar',
  description: '',
  role: 'action',
  param: 'location',
};
const WORLD = {
  npcs: [
    { id: 'ferreiro', name: 'Bram' },
    { id: 'sacerdote', name: 'Vael' },
  ],
  characters: [{ id: 'aria', name: 'Aria' }],
  exits: [{ id: 'floresta', name: 'Floresta' }],
};

function primary(el: HTMLElement): HTMLButtonElement {
  return el.querySelector('button[type="submit"]') as HTMLButtonElement;
}
function radios(el: HTMLElement): HTMLInputElement[] {
  return Array.from(el.querySelectorAll('input[type="radio"]'));
}

describe('UseSheet', () => {
  it('lista as ações e, para a que pede alvo, os NPCs do local; o botão diz o que acontece', () => {
    const { el } = mount({ actions: [SPELL, PRAYER], ...WORLD });
    expect(el.textContent).toContain('Um golpe de magia.');
    expect(allByRole(el, 'radio').map(accessibleName)).toEqual([
      expect.stringContaining('Lançar feitiço'),
      'Fazer uma prece',
      'Bram',
      'Vael',
    ]);
    expect(primary(el).textContent?.trim()).toBe('Lançar feitiço em Bram');
  });

  it('confirmar devolve a linha usar com o alvo escolhido', () => {
    const { el, close, fixture } = mount({ actions: [SPELL, PRAYER], ...WORLD });
    radios(el)[3]?.click(); // Vael
    fixture.detectChanges();
    primary(el).click();
    expect(close).toHaveBeenCalledWith('usar feitico sacerdote');
  });

  it('a ação sem alvo não mostra a escolha dele e devolve só o id', () => {
    const { el, close, fixture } = mount({ actions: [SPELL, PRAYER], ...WORLD });
    radios(el)[1]?.click(); // Fazer uma prece
    fixture.detectChanges();
    expect(radios(el)).toHaveLength(2);
    expect(primary(el).textContent?.trim()).toBe('Fazer uma prece');
    primary(el).click();
    expect(close).toHaveBeenCalledWith('usar prece');
  });

  it('a ação do anfitrião diz que não gasta a ação de ninguém', () => {
    const { el } = mount({ actions: [PUNISH], ...WORLD });
    expect(el.textContent).toContain('Não gasta a ação de ninguém');
    expect(el.textContent).not.toContain('Gasta a sua ação');
  });

  it('sem ninguém para ser o alvo o botão fica bloqueado e a folha diz por quê', () => {
    const { el } = mount({ actions: [SPELL], ...WORLD, npcs: [] });
    expect(el.textContent).toContain('Não há ninguém aqui para ser o alvo.');
    expect(primary(el).getAttribute('aria-disabled')).toBe('true');
    expect(primary(el).textContent?.trim()).toBe('Lançar feitiço'); // sem "em" solto no fim
  });

  it('sem saídas o botão de mover não termina em "para" solto', () => {
    const { el } = mount({ actions: [RUN], ...WORLD, exits: [] });
    expect(primary(el).textContent?.trim()).toBe('Correr para um lugar');
  });

  it('o botão de mover diz o destino depois de dois-pontos', () => {
    const { el } = mount({ actions: [RUN], ...WORLD });
    expect(primary(el).textContent?.trim()).toBe('Correr para um lugar: Floresta');
  });

  it('sem ações só avisa e oferece Fechar', () => {
    const { el } = mount({ actions: [], ...WORLD });
    expect(el.textContent).toContain('Este sistema não tem ações próprias.');
    expect(
      byRole(el.querySelector('dv-sheet-foot') as HTMLElement, 'button', 'Fechar'),
    ).not.toBeNull();
  });
});
