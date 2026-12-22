import { DraftTracker } from './table.draft';

const writing = { pieces: ['A névoa sobe.'], interrupted: false, after: 0 };
const interrupted = { pieces: [], interrupted: true, after: 5 };

describe('DraftTracker', () => {
  it('mostra a narração em escrita só com a fila parada', () => {
    const draft = new DraftTracker();
    expect(draft.view(writing, false, 0)).toBeNull();
    expect(draft.view(writing, true, 0)).toEqual({ pieces: ['A névoa sobe.'], interrupted: false });
    expect(draft.view(null, true, 0)).toBeNull();
  });

  it('reconhece uma vez só a narração que já foi lida em pedaços', () => {
    const draft = new DraftTracker();
    draft.see(['A névoa sobe.', 'Fim.'], 3);
    expect(draft.claims('Outra coisa.')).toBe(false);
    expect(draft.claims('A névoa sobe. Fim. E mais.')).toBe(true);
    expect(draft.claims('A névoa sobe. Fim.')).toBe(false);
  });

  it('só avisa da interrupção a quem leu algo e já tem o resumo', () => {
    const draft = new DraftTracker();
    expect(draft.view(interrupted, true, 5)).toBeNull();
    draft.see(['A névoa sobe.'], 5);
    expect(draft.view(interrupted, true, 5)).toBeNull(); // nada novo na mesa: não há resumo acima
    draft.see(['A névoa sobe.'], 3);
    expect(draft.view(interrupted, true, 5)).toEqual({ pieces: [], interrupted: true });
  });

  it('retira o aviso quando a mesa já andou depois da interrupção', () => {
    const draft = new DraftTracker();
    draft.see(['A névoa sobe.'], 3);
    expect(draft.view(interrupted, true, 6)).toBeNull();
  });
});
