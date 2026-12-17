/** A fração da altura da folha, arrastada para baixo, a partir da qual soltá-la a fecha. */
export const CLOSE_DISTANCE = 0.35;
/** A velocidade (px por ms, para baixo) a partir da qual soltá-la a fecha, mesmo com pouco deslocamento. */
export const CLOSE_SPEED = 0.5;

/** O que fazer ao soltar a folha: fechar (foi longe, ou foi solta rápido para baixo) ou voltar ao lugar. */
export function settles(offset: number, height: number, speed: number): 'close' | 'return' {
  if (offset <= 0) {
    return 'return';
  }
  return offset > height * CLOSE_DISTANCE || speed > CLOSE_SPEED ? 'close' : 'return';
}

/** Onde o dedo pode agarrar a folha: a alça e o cabeçalho (o corpo é do dedo que rola). */
const GRIP = '.dv-sheet__handle, .dv-sheet__head';
/** O que, dentro do cabeçalho, continua sendo um controle (o botão de fechar) e não começa um arrasto. */
const CONTROLS = 'button, a, input, textarea, select';

/**
 * Faz a folha do pé da tela se comportar como um drawer: o dedo (ou o mouse) agarra a alça ou o cabeçalho e a folha desce
 * com ele, enquanto o fundo clareia na proporção. Ao soltar, `close` roda se foi longe ou rápido (`settles`); senão a
 * folha volta ao lugar com a volta suave. O movimento vem de classes (`styles/sheet.css`): arrastando não anima, voltando
 * anima com os tokens de movimento, que o movimento reduzido já encurta.
 */
export function attachDrag(
  pane: HTMLElement,
  backdrop: HTMLElement | null,
  close: () => void,
): void {
  let startY = 0;
  let offset = 0;
  let speed = 0;
  let previous = { y: 0, time: 0 };
  let dragging = false;

  const place = (next: number): void => {
    offset = Math.max(0, next);
    pane.style.transform = `translateY(${offset}px)`;
    if (backdrop !== null) {
      const height = pane.getBoundingClientRect().height;
      backdrop.style.opacity = String(1 - Math.min(1, height > 0 ? offset / height : 0) * 0.8);
    }
  };

  pane.addEventListener('pointerdown', (event) => {
    const target = event.target as Element;
    if (target.closest(GRIP) === null || target.closest(CONTROLS) !== null) {
      return;
    }
    dragging = true;
    startY = event.clientY - offset; // a folha já deslocada (por uma volta em curso) segue o dedo sem pulo
    speed = 0;
    previous = { y: event.clientY, time: event.timeStamp };
    pane.classList.remove('dv-sheet--settling');
    pane.classList.add('dv-sheet--dragged', 'dv-sheet--dragging');
    backdrop?.classList.add('dv-sheet-backdrop--dragging');
    pane.setPointerCapture?.((event as PointerEvent).pointerId);
  });

  pane.addEventListener('pointermove', (event) => {
    if (!dragging) {
      return;
    }
    const elapsed = event.timeStamp - previous.time;
    if (elapsed > 0) {
      speed = (event.clientY - previous.y) / elapsed;
      previous = { y: event.clientY, time: event.timeStamp };
    }
    place(event.clientY - startY);
  });

  const release = (): void => {
    if (!dragging) {
      return;
    }
    dragging = false;
    pane.classList.remove('dv-sheet--dragging');
    backdrop?.classList.remove('dv-sheet-backdrop--dragging');
    if (settles(offset, pane.getBoundingClientRect().height, speed) === 'close') {
      if (backdrop !== null) {
        backdrop.style.opacity = ''; // o fundo que sai é o da classe de saída, não o do arrasto
      }
      close();
      return;
    }
    pane.classList.add('dv-sheet--settling');
    backdrop?.classList.add('dv-sheet-backdrop--settling');
    place(0);
    if (backdrop !== null) {
      backdrop.style.opacity = '';
    }
  };
  pane.addEventListener('pointerup', release);
  pane.addEventListener('pointercancel', release);
}
