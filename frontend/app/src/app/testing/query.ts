/**
 * Consultas por papel e nome acessível para os specs: o que o leitor de tela e o teclado enxergam, em vez da classe CSS
 * (uma classe que muda de lugar quebra o teste sem que nada tenha mudado para quem usa, e uma que sobrevive esconde um
 * botão que perdeu o nome). Cobre os papéis que o app usa; um papel fora da tabela é erro, para não passar em branco.
 * Ignora o que está dentro de `aria-hidden="true"` ou de `[hidden]`, como o leitor de tela.
 */

/** O papel implícito de cada elemento (o suficiente para o app; o `role` explícito vale mais). */
function implicitRole(el: Element): string | null {
  const tag = el.tagName.toLowerCase();
  if (/^h[1-6]$/.test(tag)) {
    return 'heading';
  }
  const type = (el.getAttribute('type') ?? 'text').toLowerCase();
  switch (tag) {
    case 'button':
      return 'button';
    case 'a':
      return el.hasAttribute('href') ? 'link' : null;
    case 'nav':
      return 'navigation';
    case 'main':
      return 'main';
    case 'aside':
      return 'complementary';
    case 'ul':
    case 'ol':
      return 'list';
    case 'li':
      return 'listitem';
    case 'dialog':
      return 'dialog';
    case 'select':
      return 'combobox';
    case 'option':
      return 'option';
    case 'textarea':
      return 'textbox';
    case 'img':
      return 'img';
    case 'form':
      return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') ? 'form' : null;
    case 'section':
      return el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') ? 'region' : null;
    case 'input':
      return type === 'checkbox'
        ? 'checkbox'
        : type === 'radio'
          ? 'radio'
          : ['button', 'submit', 'reset'].includes(type)
            ? 'button'
            : type === 'range'
              ? 'slider'
              : 'textbox';
    default:
      return null;
  }
}

function roleOf(el: Element): string | null {
  const explicit = el.getAttribute('role')?.trim().split(/\s+/)[0];
  return explicit ? explicit : implicitRole(el);
}

function hidden(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (node.hasAttribute('hidden') || node.getAttribute('aria-hidden') === 'true') {
      return true;
    }
  }
  return false;
}

const squash = (text: string | null | undefined): string =>
  (text ?? '').replace(/\s+/g, ' ').trim();

/** O texto que o leitor de tela lê dentro do elemento: o de `aria-label` dos filhos, ou o texto, sem o que está escondido. */
function textOf(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ?? '';
  }
  if (!(node instanceof Element) || hidden(node)) {
    return '';
  }
  const label = node.getAttribute('aria-label');
  if (label) {
    return ` ${label} `;
  }
  if (node.tagName.toLowerCase() === 'img') {
    return node.getAttribute('alt') ?? '';
  }
  return [...node.childNodes].map(textOf).join('');
}

/** O nome acessível: `aria-labelledby`, `aria-label`, `<label>`, e então o texto (só nos papéis que se nomeiam por ele). */
export function accessibleName(el: Element): string {
  const ids = el.getAttribute('aria-labelledby');
  if (ids) {
    const root = el.getRootNode();
    // Numa árvore solta (sem documento) a raiz é um elemento: procura o id dentro dela.
    const byId = (id: string): Element | null =>
      'getElementById' in root
        ? (root as Document).getElementById(id)
        : (root as Element).querySelector(`[id="${id}"]`);
    return squash(
      ids
        .split(/\s+/)
        .map((id) => textOf(byId(id) ?? el))
        .join(' '),
    );
  }
  const label = el.getAttribute('aria-label');
  if (label) {
    return squash(label);
  }
  if (
    el instanceof HTMLInputElement ||
    el instanceof HTMLTextAreaElement ||
    el instanceof HTMLSelectElement
  ) {
    const labels = el.labels ? [...el.labels] : [];
    if (labels.length > 0) {
      return squash(labels.map(textOf).join(' '));
    }
    if (el instanceof HTMLInputElement && ['button', 'submit', 'reset'].includes(el.type)) {
      return squash(el.value);
    }
    return squash(el.getAttribute('placeholder') ?? el.getAttribute('title'));
  }
  const text = squash(textOf(el));
  return text || squash(el.getAttribute('title'));
}

const KNOWN = new Set([
  'button',
  'link',
  'heading',
  'navigation',
  'main',
  'complementary',
  'list',
  'listitem',
  'dialog',
  'combobox',
  'option',
  'textbox',
  'img',
  'form',
  'region',
  'checkbox',
  'radio',
  'slider',
  'group',
  'menu',
  'menuitem',
  'status',
  'alert',
  'tab',
  'tablist',
  'tabpanel',
  'switch',
  'tooltip',
  'separator',
  'banner',
  'contentinfo',
]);

/** O nome pedido: texto inteiro (sem diferença de caixa nem de espaços) ou uma expressão regular. */
export type Name = string | RegExp;

const matches = (actual: string, wanted: Name): boolean =>
  typeof wanted === 'string'
    ? actual.toLowerCase() === squash(wanted).toLowerCase()
    : wanted.test(actual);

/** Todos os elementos de `role` (e `name`, se dado) sob `root`, na ordem do documento. */
export function allByRole(root: ParentNode, role: string, name?: Name): HTMLElement[] {
  if (!KNOWN.has(role)) {
    throw new Error(`papel "${role}" fora da tabela de testing/query.ts: acrescente-o lá`);
  }
  return [...root.querySelectorAll<HTMLElement>('*')].filter(
    (el) =>
      roleOf(el) === role &&
      !hidden(el) &&
      (name === undefined || matches(accessibleName(el), name)),
  );
}

/** O único elemento de `role` e `name`; `null` se não há. Mais de um é erro: o teste está ambíguo. */
export function byRole(root: ParentNode, role: string, name?: Name): HTMLElement | null {
  const found = allByRole(root, role, name);
  if (found.length > 1) {
    throw new Error(
      `${found.length} elementos com papel "${role}"${name === undefined ? '' : ` e nome ${String(name)}`}: use um nome mais específico`,
    );
  }
  return found[0] ?? null;
}

/** A folha (diálogo) aberta por último, ou `null`. As folhas moram no overlay, fora da árvore da tela. */
export const openSheet = (): HTMLElement | null =>
  allByRole(document.body, 'dialog').at(-1) ?? null;

/** O botão da folha aberta cujo texto contém `label`. */
export function sheetButton(label: string): HTMLButtonElement | undefined {
  const sheet = openSheet();
  return sheet
    ? (allByRole(sheet, 'button').find((b) => b.textContent?.includes(label)) as
        HTMLButtonElement | undefined)
    : undefined;
}

/** Os avisos de sucesso fixos na página (o sucesso passageiro vai para o toast, não para um aviso). */
export const okNotices = (root: ParentNode): Element[] =>
  [...root.querySelectorAll('dv-notice')].filter((n) => n.classList.contains('notice--ok'));
