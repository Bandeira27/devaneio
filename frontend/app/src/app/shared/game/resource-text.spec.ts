import { resource } from './campaign-edit';
import { boundProblem, describeResource, hasBoundProblem } from './resource-text';

describe('recurso em palavras', () => {
  it('a frase diz o começo, os limites e quem vê', () => {
    expect(
      describeResource({ ...resource('FE', 'Fé'), max: 5, default: 2, visible_to: 'owner' }),
    ).toBe(
      'Cada personagem e NPC começa com 2 de Fé (a ficha de um NPC pode dar outro) e fica sempre entre 0 e 5. ' +
        'Só o jogador de cada personagem e você veem o valor.',
    );
    expect(describeResource({ ...resource('TENSAO', '  '), visible_to: 'host' })).toContain(
      'com 0 de TENSAO (',
    );
  });

  it('com todos vendo, a frase diz isso', () => {
    expect(describeResource(resource('X', 'X'))).toContain('Todos veem o valor.');
  });

  it('o problema dos números vem curto, no campo culpado; sem problema, vazio', () => {
    const r = resource('X', 'X');
    expect(hasBoundProblem(r)).toBe(false);
    const flipped = { ...r, min: 5, max: 3, default: 4 };
    expect(boundProblem(flipped, 'min')).toBe('Maior que o máximo.');
    expect(boundProblem(flipped, 'max')).toBe('Menor que o mínimo.');
    expect(boundProblem({ ...r, default: 11 }, 'default')).toBe('Fora de 0 a 10.');
    expect(boundProblem({ ...r, default: -1 }, 'default')).toBe('Fora de 0 a 10.');
    expect(boundProblem({ ...r, default: 11 }, 'min')).toBe('');
    expect(hasBoundProblem({ ...r, default: 11 })).toBe(true);
  });
});
