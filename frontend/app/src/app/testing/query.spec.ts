import { accessibleName, allByRole, byRole } from './query';

/** Uma árvore solta (sem documento) montada do HTML; `DOMParser` e não `innerHTML`, que o lint proíbe. */
function dom(html: string): HTMLElement {
  const root = document.createElement('div');
  root.append(...new DOMParser().parseFromString(html, 'text/html').body.childNodes);
  return root;
}

describe('consultas por papel (testing/query)', () => {
  it('acha pelo papel implícito e pelo nome do texto, sem diferença de caixa', () => {
    const root = dom(
      '<button>Salvar</button><a href="/x">Voltar</a><a>sem href</a><h2>Título</h2>',
    );
    expect(byRole(root, 'button', 'salvar')?.textContent).toBe('Salvar');
    expect(byRole(root, 'link', 'Voltar')).not.toBeNull();
    expect(allByRole(root, 'link')).toHaveLength(1); // <a> sem href não é link
    expect(byRole(root, 'heading', 'Título')).not.toBeNull();
  });

  it('o nome vem de aria-labelledby, aria-label, <label> e do texto, nessa ordem', () => {
    const root = dom(`
      <span id="t">Nome do campo</span>
      <input id="a" aria-labelledby="t" aria-label="ignorado" />
      <button aria-label="Fechar o painel">×</button>
      <label for="b">Seu nome</label><input id="b" />
      <label>Dentro <input id="c" /></label>`);
    expect(accessibleName(root.querySelector('#a') as Element)).toBe('Nome do campo');
    expect(byRole(root, 'button', 'Fechar o painel')).not.toBeNull();
    expect(byRole(root, 'textbox', 'Seu nome')?.id).toBe('b');
    expect(byRole(root, 'textbox', 'Dentro')?.id).toBe('c');
  });

  it('o texto ignora o que está escondido e usa o aria-label dos filhos', () => {
    const root = dom(
      '<button>Ir <span aria-hidden="true">→</span><svg aria-label="para a vila"></svg></button>',
    );
    expect(accessibleName(root.querySelector('button') as Element)).toBe('Ir para a vila');
  });

  it('não enxerga o que está dentro de aria-hidden nem de hidden', () => {
    const root = dom(
      '<div aria-hidden="true"><button>Escondido</button></div><div hidden><a href="/">Oculto</a></div>',
    );
    expect(allByRole(root, 'button')).toHaveLength(0);
    expect(allByRole(root, 'link')).toHaveLength(0);
  });

  it('o role explícito vale mais, e uma região precisa de nome', () => {
    const root = dom(
      '<div role="dialog" aria-label="Menu"></div><section></section><section aria-label="A história"></section>',
    );
    expect(byRole(root, 'dialog', 'Menu')).not.toBeNull();
    expect(allByRole(root, 'region')).toHaveLength(1);
  });

  it('o nome aceita expressão regular', () => {
    const root = dom('<button>Abrir a barra lateral</button>');
    expect(byRole(root, 'button', /barra lateral/)).not.toBeNull();
  });

  it('dois elementos iguais são erro, e papel desconhecido também', () => {
    const root = dom('<button>Ok</button><button>Ok</button>');
    expect(() => byRole(root, 'button', 'Ok')).toThrow(/2 elementos/);
    expect(() => byRole(root, 'botao')).toThrow(/fora da tabela/);
  });
});
