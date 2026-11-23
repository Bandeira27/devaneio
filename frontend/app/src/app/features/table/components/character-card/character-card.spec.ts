import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { rulesView } from '../../../../testing/fixtures';
import { CharacterCard } from './character-card';

@Component({
  imports: [CharacterCard],
  template: `<dv-character-card [character]="character" [rules]="rules" />`,
})
class Host {
  rules = rulesView();
  character = {
    id: 'bia',
    name: 'Bia',
    attributes: { FOR: 3, AGI: 1 },
    hp: 6,
    max_hp: 10,
    resources: {},
    inventory: ['punhos', 'item-sem-arma'],
  };
}

describe('CharacterCard', () => {
  it('mostra os recursos que vieram no personagem, pelo nome, com valor e máximo, antes dos atributos', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.rules = {
      ...rulesView(),
      resources: [
        { id: 'STRESS', name: 'Estresse', description: '', min: 0, max: 10, visible_to: 'owner' },
        { id: 'FE', name: 'Fé', description: '', min: 0, max: 5, visible_to: 'all' },
      ],
    };
    fixture.componentInstance.character = {
      ...fixture.componentInstance.character,
      resources: { STRESS: 3 },
    };
    await fixture.whenStable();
    const pairs = (fixture.nativeElement as HTMLElement).querySelector('dv-key-value')?.textContent;
    expect(pairs).toMatch(/Estresse\s*3 de 10/);
    expect(pairs).not.toContain('Fé'); // não veio no personagem: o servidor não deixou ver
    expect(pairs).not.toContain('STRESS');
    expect(pairs?.indexOf('Estresse')).toBeLessThan(pairs?.indexOf('Força') ?? -1); // antes dos atributos
  });

  it('mostra os atributos pelo nome, os pontos de vida e o inventário com o nome das armas', async () => {
    const fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent as string;
    expect(text).toContain('Força');
    expect(el.querySelector('dv-key-value')?.textContent).toMatch(/Força\s*3/);
    expect(text).toContain('Punhos');
    expect(text).toContain('item-sem-arma'); // o que não é arma aparece como está
    expect(el.querySelector('dv-pips')?.getAttribute('aria-label')).toBe('pontos de vida: 6 de 10');
  });
});
