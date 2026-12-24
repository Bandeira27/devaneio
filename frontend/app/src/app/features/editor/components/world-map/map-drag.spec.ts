import { edgeSpeed } from './map-drag';

describe('rolar perto da borda', () => {
  it('no meio não rola; perto da borda rola para o lado dela, mais depressa quanto mais perto', () => {
    expect(edgeSpeed(300, 600)).toBe(0);
    expect(edgeSpeed(40, 600)).toBeLessThan(0);
    expect(edgeSpeed(5, 600)).toBeLessThan(edgeSpeed(40, 600));
    expect(edgeSpeed(595, 600)).toBeGreaterThan(edgeSpeed(560, 600));
  });

  it('fora do quadro a velocidade tem teto', () => {
    expect(edgeSpeed(-500, 600)).toBe(-edgeSpeed(1100, 600));
  });
});
