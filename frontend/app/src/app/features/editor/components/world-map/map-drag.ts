/** Um ponto do mapa, em `rem`. */
export interface MapPoint {
  x: number;
  y: number;
}

/** O que o mapa quer saber de um arrasto: onde está a ponta, e como acabou. */
export interface DragWatcher {
  moved: (point: MapPoint) => void;
  dropped: (point: MapPoint) => void;
  cancelled: () => void;
}

/** A que distância da borda (px) o quadro começa a rolar, e quanto rola por quadro no máximo. */
const EDGE = 48;
const SPEED = 14;

/** Quanto rolar num eixo, com a ponta a `at` px do começo de um quadro de `size` px. */
export function edgeSpeed(at: number, size: number): number {
  if (at < EDGE) {
    return -Math.ceil(SPEED * Math.min(1, (EDGE - at) / EDGE));
  }
  if (at > size - EDGE) {
    return Math.ceil(SPEED * Math.min(1, (at - size + EDGE) / EDGE));
  }
  return 0;
}

/**
 * Segue o ponteiro desde `event` (o toque no ponto de um cartão) até soltar, em `rem` dentro de `map`. Perto da borda de
 * `frame`, o quadro rola sozinho, e a ponta continua sob o dedo. Esc e o cancelamento do navegador desistem.
 */
export function dragOnMap(
  event: PointerEvent,
  frame: HTMLElement,
  map: HTMLElement,
  watcher: DragWatcher,
): void {
  const port = event.currentTarget as HTMLElement;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  let last = { x: event.clientX, y: event.clientY };
  let raf = 0;
  const point = (): MapPoint => {
    const box = map.getBoundingClientRect();
    return { x: (last.x - box.left) / rem, y: (last.y - box.top) / rem };
  };
  const roll = (): void => {
    const box = frame.getBoundingClientRect();
    const [dx, dy] = [
      edgeSpeed(last.x - box.left, box.width),
      edgeSpeed(last.y - box.top, box.height),
    ];
    if (dx !== 0 || dy !== 0) {
      const { scrollLeft, scrollTop } = frame;
      frame.scrollLeft += dx;
      frame.scrollTop += dy;
      if (frame.scrollLeft !== scrollLeft || frame.scrollTop !== scrollTop) {
        watcher.moved(point());
      }
    }
    raf = requestAnimationFrame(roll);
  };
  const move = (e: PointerEvent): void => {
    last = { x: e.clientX, y: e.clientY };
    watcher.moved(point());
  };
  const stop = (): void => {
    cancelAnimationFrame(raf);
    port.removeEventListener('pointermove', move);
    port.removeEventListener('pointerup', up);
    port.removeEventListener('pointercancel', cancel);
    document.removeEventListener('keydown', key, true);
  };
  const up = (e: PointerEvent): void => {
    last = { x: e.clientX, y: e.clientY };
    stop();
    watcher.dropped(point());
  };
  const cancel = (): void => {
    stop();
    watcher.cancelled();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      cancel();
    }
  };
  event.preventDefault(); // não seleciona texto nem começa a rolar
  port.setPointerCapture?.(event.pointerId);
  port.addEventListener('pointermove', move);
  port.addEventListener('pointerup', up);
  port.addEventListener('pointercancel', cancel);
  document.addEventListener('keydown', key, true);
  raf = requestAnimationFrame(roll);
  watcher.moved(point());
}
