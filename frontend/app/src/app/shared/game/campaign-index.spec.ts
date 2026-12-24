import type { Campaign } from '@contract/api_responses';
import { emptyCampaign, fact, location, npc, resource } from './campaign-edit';
import { byPlace, entriesOf, searchCampaign } from './campaign-index';

const CAMPAIGN: Campaign = {
  ...emptyCampaign('c', 'C'),
  locations: [location('vila', 'Vila'), location('forja', 'A Forja'), location('gruta', 'Gruta')],
  npcs: [
    { ...npc('bram', 'Brâm'), location_id: 'forja' },
    { ...npc('ana', 'Ana'), location_id: null },
    { ...npc('vael', 'Vael'), location_id: 'vila' },
    { ...npc('lia', 'Lia'), location_id: 'sumiu' },
  ],
  facts: [fact('f', 'Bram lidera o culto.')],
  resources: [resource('ESTRESSE', 'Estresse')],
};

describe('índice da campanha', () => {
  it('entriesOf dá a posição e o nome de cada item, na ordem da campanha', () => {
    expect(entriesOf(CAMPAIGN, 'location').map((e) => [e.position, e.label])).toEqual([
      [0, 'Vila'],
      [1, 'A Forja'],
      [2, 'Gruta'],
    ]);
  });

  it('a busca é na campanha inteira, sem ligar para acento nem maiúscula, e só traz grupos com resultado', () => {
    const found = searchCampaign(CAMPAIGN, '  BRAM ');
    expect(found.map((g) => [g.kind, g.items.map((i) => i.position)])).toEqual([
      ['npc', [0]],
      ['fact', [0]],
    ]);
    expect(searchCampaign(CAMPAIGN, 'estre').map((g) => g.kind)).toEqual(['resource']);
  });

  it('busca vazia não acha nada (o índice inteiro é outra coisa)', () => {
    expect(searchCampaign(CAMPAIGN, '  ')).toEqual([]);
  });

  it('byPlace junta os NPCs por local, na ordem dos locais, e põe no fim quem não está em nenhum', () => {
    expect(byPlace(CAMPAIGN).map((p) => [p.title, p.items.map((i) => i.label)])).toEqual([
      ['Vila', ['Vael']],
      ['A Forja', ['Brâm']],
      ['Sem local', ['Ana', 'Lia']],
    ]);
  });
});
