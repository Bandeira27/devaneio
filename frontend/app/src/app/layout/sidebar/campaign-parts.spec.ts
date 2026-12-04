import { partOf } from './campaign-parts';

describe('a parte do endereço', () => {
  it('é o caminho sem a campanha, a busca e a âncora', () => {
    expect(partOf('/c/x/roteiro/regras/2?q=1#a')).toBe('roteiro/regras/2');
    expect(partOf('/c/nova/roteiro/locais')).toBe(partOf('/c/sombra/roteiro/locais'));
    expect(partOf('/c/x')).toBe('');
  });
});
