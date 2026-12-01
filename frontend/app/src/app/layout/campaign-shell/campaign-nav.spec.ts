import { PLAY, SCRIPT, currentItem, partOf, type NavGroup } from './campaign-nav';

const all = [PLAY, ...SCRIPT];
const label = (url: string, groups: readonly NavGroup[] = all) =>
  currentItem(groups, '/c/x', url)?.item.label ?? null;

describe('a parte atual do menu', () => {
  it('acha o item pelo caminho, com parâmetro, sem a busca e a âncora', () => {
    expect(currentItem(all, '/c/x', '/c/x/roteiro/regras/2')).toMatchObject({
      group: { title: 'Mecânica' },
      item: { label: 'Regras' },
    });
    expect(label('/c/x/roteiro')).toBe('Geral');
    expect(label('/c/x/roteiro?aba=1#a')).toBe('Geral');
    expect(label('/c/x/mesas')).toBe('Mesas');
    expect(label('/c/x')).toBe('Visão geral');
  });

  it('não acha nada fora da fronteira de um caminho nem de outra campanha', () => {
    expect(label('/c/x/mesasx')).toBeNull();
    expect(label('/c/y/mesas')).toBeNull();
    expect(label('/c/x/qualquer', [PLAY])).toBeNull(); // a visão geral só vale no caminho exato
  });

  it('o mais específico vence, na ordem que for', () => {
    const a = { label: 'A', icon: 'book' as const, path: ['a'], exact: false };
    const ab = { label: 'AB', icon: 'book' as const, path: ['a', 'b'], exact: false };
    expect(label('/c/x/a/b/1', [{ title: 'G', items: [a, ab] }])).toBe('AB');
    expect(label('/c/x/a/b/1', [{ title: 'G', items: [ab, a] }])).toBe('AB');
  });
});

describe('a parte do endereço', () => {
  it('é o caminho sem a campanha, a busca e a âncora', () => {
    expect(partOf('/c/x/roteiro/regras/2?q=1#a')).toBe('roteiro/regras/2');
    expect(partOf('/c/nova/roteiro/locais')).toBe(partOf('/c/sombra/roteiro/locais'));
    expect(partOf('/c/x')).toBe('');
  });
});
