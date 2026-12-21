import type { PlayerView } from '@contract/api_responses';
import { masterReading } from './table.master-reading';

const PLAYERS: PlayerView[] = [
  { id: 'p1', name: 'Lia', role: 'host', character_ids: [] },
  { id: 'p2', name: 'Mira', role: 'player', character_ids: ['mira'] },
  { id: 'p3', name: 'Zed', role: 'player', character_ids: ['zed'] },
];

describe('masterReading', () => {
  it('sem ninguém falando, não há linha', () => {
    expect(masterReading(null, 'p2', PLAYERS)).toBe('');
  });

  it('os outros leem o nome de quem está falando com o mestre', () => {
    expect(masterReading('p3', 'p2', PLAYERS)).toBe('Zed está falando com o mestre…');
  });

  it('quem escreveu lê a própria espera, não o próprio nome como se fosse de outro', () => {
    expect(masterReading('p2', 'p2', PLAYERS)).toBe('O mestre está lendo o que você escreveu…');
  });

  it('o anfitrião também vê o nome de quem fala', () => {
    expect(masterReading('p3', 'p1', PLAYERS)).toBe('Zed está falando com o mestre…');
  });

  it('um jogador que a mesa não conhece não vira um nome inventado', () => {
    expect(masterReading('p9', 'p2', PLAYERS)).toBe('');
  });
});
