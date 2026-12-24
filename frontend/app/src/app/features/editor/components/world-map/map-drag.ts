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

/** A que distância da borda (px) o quadro começa a rolar, e quanto rola no máximo a cada 1/60 s. */
const EDGE = 48;
const SPEED = 14;
const FRAME_MS = 1000 / 60;
/** Quanto o ponteiro anda (px) até o toque virar arrasto: antes disso nada rola, nem liga. */
const START = 6;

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
 * `frame`, o quadro rola sozinho, e a ponta continua sob o dedo. Esc, perder o ponteiro e um toque que não andou desistem.
 * Devolve como desistir de fora: quem começa um arrasto o encerra quando sai da tela.
 */
export function dragOnMap(
  event: PointerEvent,
  frame: HTMLElement,
  map: HTMLElement,
  watcher: DragWatcher,
): () => void {
  const port = event.currentTarget as HTMLElement;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  const first = { x: event.clientX, y: event.clientY };
  const listening = new AbortController();
  let last = first;
  let started = false;
  let raf = 0;
  let before: number | null = null;
  let rest = { x: 0, y: 0 }; // a fração de pixel que a rolagem ainda deve
  const point = (): MapPoint => {
    const box = map.getBoundingClientRect();
    return { x: (last.x - box.left) / rem, y: (last.y - box.top) / rem };
  };
  const roll = (now: number): void => {
    const frames = Math.min(4, (now - (before ?? now)) / FRAME_MS);
    before = now;
    const box = frame.getBoundingClientRect();
    const x = rest.x + edgeSpeed(last.x - box.left, box.width) * frames;
    const y = rest.y + edgeSpeed(last.y - box.top, box.height) * frames;
    rest = { x: x - Math.trunc(x), y: y - Math.trunc(y) };
    const { scrollLeft, scrollTop } = frame;
    frame.scrollLeft += Math.trunc(x);
    frame.scrollTop += Math.trunc(y);
    if (frame.scrollLeft !== scrollLeft || frame.scrollTop !== scrollTop) {
      watcher.moved(point());
    }
    raf = requestAnimationFrame(roll);
  };
  const follow = (e: PointerEvent): void => {
    last = { x: e.clientX, y: e.clientY };
    if (!started && Math.hypot(last.x - first.x, last.y - first.y) >= START) {
      started = true;
      raf = requestAnimationFrame(roll);
    }
  };
  const stop = (): void => {
    cancelAnimationFrame(raf);
    listening.abort();
  };
  const cancel = (): void => {
    if (!listening.signal.aborted) {
      stop();
      watcher.cancelled();
    }
  };
  /** Ouve só o ponteiro que começou: um segundo dedo não mexe neste arrasto. */
  const listen = (
    type: 'pointermove' | 'pointerup' | 'pointercancel' | 'lostpointercapture',
    run: (e: PointerEvent) => void,
  ): void => {
    port.addEventListener(
      type,
      (e) => {
        if (e.pointerId === event.pointerId) {
          run(e);
        }
      },
      { signal: listening.signal },
    );
  };
  event.preventDefault(); // não seleciona texto nem começa a rolar
  port.setPointerCapture?.(event.pointerId);
  listen('pointermove', (e) => {
    follow(e);
    if (started) {
      watcher.moved(point());
    }
  });
  listen('pointerup', (e) => {
    follow(e);
    if (started) {
      stop();
      watcher.dropped(point());
    } else {
      cancel();
    }
  });
  listen('pointercancel', cancel);
  listen('lostpointercapture', cancel);
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        cancel();
      }
    },
    { capture: true, signal: listening.signal },
  );
  return cancel;
}
