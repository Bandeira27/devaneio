import { effect, type Signal } from '@angular/core';

/**
 * Diz ao toast (`shared/ui/toast`) o que a conversa da mesa ocupa no canto inferior direito, para os dois não se
 * cobrirem: publica a altura dela em `--dv-chat-height` (o toast sobe acima, com o vão `--dv-chat-gap`) e, com a barra
 * do anfitrião aberta, o recuo `--dv-toast-end` (o toast fica à esquerda dela, como o próprio cartão da conversa). O CSS
 * do toast lê as três; ao sair da mesa elas somem.
 */
export function publishToastClearance(chat: HTMLElement, asideOpen: Signal<boolean>): void {
  effect((onCleanup) => {
    const root = document.documentElement;
    const aside = asideOpen();
    root.style.setProperty('--dv-chat-gap', 'var(--dv-space-2)');
    root.style.setProperty(
      '--dv-toast-end',
      aside ? 'calc(var(--dv-host-width) + 2 * var(--dv-space-4))' : '0px',
    );
    const publish = (): void => {
      root.style.setProperty('--dv-chat-height', `${chat.offsetHeight}px`);
    };
    publish();
    const observer =
      typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(publish);
    observer?.observe(chat);
    onCleanup(() => {
      observer?.disconnect();
      for (const name of ['--dv-chat-height', '--dv-chat-gap', '--dv-toast-end']) {
        root.style.removeProperty(name);
      }
    });
  });
}
