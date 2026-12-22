import { accessibleName, allByRole } from './query';

/** Os papéis de quem se opera: sem nome acessível, o leitor de tela só diz "botão". */
const NAMED = ['button', 'link', 'combobox', 'textbox', 'checkbox', 'radio', 'slider'];

/**
 * Os problemas de estrutura semântica de uma tela montada (a #153, item 4), em frases que dizem onde:
 * um único `main` e um único `h1`, títulos sem pular nível, nome em tudo que se opera, texto alternativo nas imagens,
 * listas só com itens, `aria-labelledby`/`aria-describedby` que apontam para um id que existe e ids sem repetição.
 * Elementos escondidos (`hidden`, `aria-hidden`) ficam de fora, como para o leitor de tela. O que o axe cobre no jsdom
 * (papéis ARIA válidos, contraste não) segue com ele; aqui fica o que depende da tela inteira.
 */
export function semanticProblems(root: HTMLElement): string[] {
  const problems: string[] = [];
  const at = (el: Element): string =>
    `<${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}> "${accessibleName(el).slice(0, 40)}"`;

  const mains = allByRole(root, 'main');
  if (mains.length !== 1) {
    problems.push(`deveria haver um <main>, há ${mains.length}`);
  }

  const headings = allByRole(root, 'heading');
  const ones = headings.filter((h) => h.tagName.toLowerCase() === 'h1');
  if (ones.length !== 1) {
    problems.push(`deveria haver um <h1>, há ${ones.length}`);
  }
  let previous = 0;
  for (const heading of headings) {
    const level = Number(/^h([1-6])$/.exec(heading.tagName.toLowerCase())?.[1] ?? 0);
    if (previous > 0 && level > previous + 1) {
      problems.push(`título pula do nível ${previous} para ${level}: ${at(heading)}`);
    }
    previous = level || previous;
  }

  for (const role of NAMED) {
    for (const el of allByRole(root, role)) {
      if (accessibleName(el) === '') {
        problems.push(`${role} sem nome acessível: ${at(el)}`);
      }
    }
  }

  for (const img of allByRole(root, 'img')) {
    const decorative =
      img.getAttribute('alt') === '' || img.getAttribute('role') === 'presentation';
    if (!decorative && accessibleName(img) === '') {
      problems.push(`imagem sem texto alternativo: ${at(img)}`);
    }
  }

  for (const list of root.querySelectorAll('ul, ol')) {
    for (const child of list.children) {
      const item =
        ['li', 'script', 'template'].includes(child.tagName.toLowerCase()) ||
        child.getAttribute('role') === 'listitem'; // um componente pode ser o item
      if (!item) {
        problems.push(`lista com filho que não é item: <${child.tagName.toLowerCase()}>`);
      }
    }
  }

  for (const attribute of ['aria-labelledby', 'aria-describedby']) {
    for (const el of root.querySelectorAll(`[${attribute}]`)) {
      for (const id of (el.getAttribute(attribute) ?? '').split(/\s+/).filter(Boolean)) {
        if (root.querySelector(`[id="${id}"]`) === null && document.getElementById(id) === null) {
          problems.push(`${attribute}="${id}" aponta para um id que não existe: ${at(el)}`);
        }
      }
    }
  }

  const seen = new Set<string>();
  for (const el of root.querySelectorAll('[id]')) {
    if (seen.has(el.id)) {
      problems.push(`id repetido: ${el.id}`);
    }
    seen.add(el.id);
  }
  return problems;
}
