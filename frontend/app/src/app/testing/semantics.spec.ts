import { semanticProblems } from './semantics';

function dom(html: string): HTMLElement {
  const root = document.createElement('div');
  root.append(...new DOMParser().parseFromString(html, 'text/html').body.childNodes);
  return root;
}

describe('semanticProblems', () => {
  it('uma tela bem formada não tem problema', () => {
    const root = dom(
      '<main><h1>Mesa</h1><h2>Cena</h2><ul><li><a href="/x">Ir</a></li></ul>' +
        '<label for="n">Nome</label><input id="n"><button aria-describedby="n">Salvar</button></main>',
    );
    expect(semanticProblems(root)).toEqual([]);
  });

  it('acusa o que falta: main, h1, nível pulado, nome, alt, lista, ids', () => {
    const root = dom(
      '<h2>Solto</h2><h4>Pulo</h4><button></button><img src="x.png"><ul><div>x</div></ul>' +
        '<p id="a">1</p><p id="a">2</p><span aria-labelledby="nao-existe">?</span>',
    );
    const text = semanticProblems(root).join('\n');
    expect(text).toContain('deveria haver um <main>');
    expect(text).toContain('deveria haver um <h1>');
    expect(text).toContain('título pula do nível 2 para 4');
    expect(text).toContain('button sem nome acessível');
    expect(text).toContain('imagem sem texto alternativo');
    expect(text).toContain('lista com filho que não é item');
    expect(text).toContain('id repetido: a');
    expect(text).toContain('aponta para um id que não existe');
  });

  it('o que está escondido fica de fora, como para o leitor de tela', () => {
    const root = dom(
      '<main><h1>Mesa</h1><button aria-hidden="true"></button><h4 hidden>x</h4></main>',
    );
    expect(semanticProblems(root)).toEqual([]);
  });
});
