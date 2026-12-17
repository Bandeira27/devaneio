import { CLOSE_DISTANCE, CLOSE_SPEED, attachDrag, settles } from './sheet-drag';

describe('settles: o que acontece ao soltar a folha', () => {
  it('um gesto curto e lento volta ao lugar', () => {
    expect(settles(40, 400, 0.1)).toBe('return');
  });

  it('passou da fração da altura: fecha', () => {
    expect(settles(400 * CLOSE_DISTANCE + 1, 400, 0)).toBe('close');
    expect(settles(400 * CLOSE_DISTANCE, 400, 0)).toBe('return'); // no limite exato, ainda volta
  });

  it('solta rápido para baixo, mesmo curto: fecha', () => {
    expect(settles(30, 400, CLOSE_SPEED + 0.1)).toBe('close');
  });

  it('rápido para cima (negativa) não fecha', () => {
    expect(settles(30, 400, -2)).toBe('return');
  });

  it('sem deslocamento nenhum não fecha, nem rápido', () => {
    expect(settles(0, 400, 5)).toBe('return');
  });
});

describe('attachDrag: o gesto na folha', () => {
  let pane: HTMLElement;
  let backdrop: HTMLElement;
  let close: ReturnType<typeof vi.fn<() => void>>;

  let now = 0;
  /** Dispara o evento; o relógio anda `step` ms por evento (os do teste teriam a mesma hora e o gesto pareceria instantâneo). */
  const fire = (target: Element, type: string, y: number, step = 100): void => {
    now += step;
    const event = new MouseEvent(type, { clientY: y, bubbles: true });
    Object.defineProperty(event, 'pointerId', { value: 1 });
    Object.defineProperty(event, 'timeStamp', { value: now });
    target.dispatchEvent(event);
  };

  beforeEach(() => {
    pane = document.createElement('div');
    const element = (tag: string, className: string, text = ''): HTMLElement => {
      const created = document.createElement(tag);
      created.className = className;
      created.textContent = text;
      return created;
    };
    const head = element('div', 'dv-sheet__head');
    const closeButton = element('button', 'dv-sheet__close', 'x');
    closeButton.setAttribute('type', 'button');
    head.append(element('h2', '', 'Título'), closeButton);
    pane.append(element('span', 'dv-sheet__handle'), head, element('p', 'body', 'Corpo'));
    backdrop = document.createElement('div');
    document.body.append(pane, backdrop);
    pane.getBoundingClientRect = () => ({ height: 400 }) as DOMRect;
    close = vi.fn<() => void>();
    attachDrag(pane, backdrop, close);
  });

  afterEach(() => {
    pane.remove();
    backdrop.remove();
  });

  const handle = (): Element => pane.querySelector('.dv-sheet__handle') as Element;

  it('arrastar a alça desce a folha com o dedo e clareia o fundo', () => {
    fire(handle(), 'pointerdown', 100);
    fire(handle(), 'pointermove', 180);
    expect(pane.style.transform).toBe('translateY(80px)');
    expect(pane.classList.contains('dv-sheet--dragging')).toBe(true);
    expect(Number(backdrop.style.opacity)).toBeLessThan(1);
    expect(Number(backdrop.style.opacity)).toBeGreaterThan(0);
  });

  it('o cabeçalho também arrasta', () => {
    fire(pane.querySelector('h2') as Element, 'pointerdown', 100);
    fire(pane, 'pointermove', 150);
    expect(pane.style.transform).toBe('translateY(50px)');
  });

  it('arrastar para cima não passa da posição de repouso', () => {
    fire(handle(), 'pointerdown', 100);
    fire(handle(), 'pointermove', 40);
    expect(pane.style.transform).toBe('translateY(0px)');
  });

  it('soltar um gesto curto devolve a folha ao lugar, com a volta suave, sem fechar', () => {
    fire(handle(), 'pointerdown', 100);
    fire(handle(), 'pointermove', 140);
    fire(handle(), 'pointerup', 140);
    expect(pane.style.transform).toBe('translateY(0px)');
    expect(pane.classList.contains('dv-sheet--dragging')).toBe(false);
    expect(pane.classList.contains('dv-sheet--settling')).toBe(true);
    expect(backdrop.style.opacity).toBe('');
    expect(close).not.toHaveBeenCalled();
  });

  it('soltar depois de passar da fração da altura fecha, devolvendo o fundo ao CSS', () => {
    fire(handle(), 'pointerdown', 100);
    fire(handle(), 'pointermove', 400);
    fire(handle(), 'pointerup', 400);
    expect(close).toHaveBeenCalledTimes(1);
    expect(pane.classList.contains('dv-sheet--dragging')).toBe(false);
    expect(backdrop.style.opacity).toBe(''); // o fundo que sai é o da classe de saída, não o do arrasto
  });

  it('soltar rápido para baixo, mesmo perto, fecha', () => {
    fire(handle(), 'pointerdown', 100);
    fire(handle(), 'pointermove', 150, 10); // 50 px em 10 ms
    fire(handle(), 'pointerup', 150, 10);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('o botão de fechar do cabeçalho não começa um arrasto', () => {
    fire(pane.querySelector('.dv-sheet__close') as Element, 'pointerdown', 100);
    fire(pane, 'pointermove', 300);
    expect(pane.style.transform).toBe('');
    expect(pane.classList.contains('dv-sheet--dragging')).toBe(false);
  });

  it('tocar no corpo da folha não arrasta (ali o dedo rola)', () => {
    fire(pane.querySelector('.body') as Element, 'pointerdown', 100);
    fire(pane, 'pointermove', 300);
    expect(pane.style.transform).toBe('');
  });

  it('cancelar o gesto (pointercancel) também solta', () => {
    fire(handle(), 'pointerdown', 100);
    fire(handle(), 'pointermove', 130);
    fire(handle(), 'pointercancel', 130);
    expect(pane.style.transform).toBe('translateY(0px)');
    expect(close).not.toHaveBeenCalled();
  });

  it('mover sem ter pressionado a alça não faz nada', () => {
    fire(pane, 'pointermove', 300);
    expect(pane.style.transform).toBe('');
  });
});
