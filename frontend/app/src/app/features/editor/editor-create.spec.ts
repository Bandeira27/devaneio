import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { emptyCampaign } from '@shared/game/campaign-edit';
import { EditorSave } from './editor-save';
import { EditorTables } from './editor-tables';
import { EditorStore, VALIDATE_DELAY } from './editor.store';
import { OK, sleep } from './editor.testing';

/** O store com uma campanha nova na mão, sem tela: aqui só importa o que cada operação faz com a campanha. */
function build() {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      EditorStore,
      EditorTables,
      EditorSave,
      { provide: VALIDATE_DELAY, useValue: 0 },
    ],
  });
  const store = TestBed.inject(EditorStore);
  store.adoptDraft(emptyCampaign('c', 'C'));
  return { store, http: TestBed.inject(HttpTestingController) };
}

describe('EditorStore: criar itens', () => {
  it('criar devolve a posição do item novo, e o id segue o nome dado', () => {
    const { store } = build();
    expect(store.add('npc')).toBe(0);
    expect(store.add('npc', 'Marta')).toBe(1);
    expect(store.campaign()?.npcs.map((n) => [n.id, n.name])).toEqual([
      ['novo-npc', 'Novo NPC'],
      ['marta', 'Marta'],
    ]);
  });

  it('o id do item criado com nome ainda acompanha o nome, até o autor fixá-lo', () => {
    const { store } = build();
    store.add('location', 'Moinho');
    expect(store.isAuto('location', 'moinho')).toBe(true);
  });

  it('criar já ligado é uma edição só: uma conferência, com o item e a ligação', async () => {
    const { store, http } = build();
    const position = store.addLinked('npc', 'Marta', { kind: 'location', id: 'inicio' });
    expect(position).toBe(0);
    await sleep();
    const [request, ...others] = http.match('/editor/validate');
    expect(others).toEqual([]);
    const sent = (request?.request.body as { campaign: ReturnType<typeof emptyCampaign> }).campaign;
    expect(sent.npcs.map((n) => [n.name, n.location_id])).toEqual([['Marta', 'inicio']]);
    request?.flush(OK);
  });

  it('com a ligação invertida, o marco novo vem antes do aberto', () => {
    const { store } = build();
    store.add('beat', 'A queda');
    store.addLinked('beat', 'A chegada', { kind: 'beat', id: 'a-queda' }, true);
    expect(store.campaign()?.beats.map((b) => [b.id, b.requires])).toEqual([
      ['a-queda', ['a-chegada']],
      ['a-chegada', []],
    ]);
  });

  it('ligar dois itens que já existem', () => {
    const { store } = build();
    store.add('location', 'Moinho');
    store.link({ kind: 'location', id: 'inicio' }, { kind: 'location', id: 'moinho' });
    expect(store.campaign()?.locations.map((l) => l.connections)).toEqual([['moinho'], ['inicio']]);
  });

  it('sem campanha aberta, criar não faz nada', () => {
    const { store } = build();
    store.campaign.set(null);
    expect(store.add('npc')).toBeNull();
  });
});
