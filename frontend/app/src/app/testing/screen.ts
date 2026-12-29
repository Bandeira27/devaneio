import { provideLocationMocks } from '@angular/common/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, InjectionToken, inject } from '@angular/core';
import {
  Router,
  RouterOutlet,
  type Routes,
  provideRouter,
  withComponentInputBinding,
  withRouterConfig,
} from '@angular/router';
import type { StoryObj } from '@storybook/angular-vite';
import { ROUTER_CONFIG, routes } from '../app.routes';
import { apiInterceptor } from '../core/api/api.interceptor';
import { SESSION_STORAGE, SessionStore } from '../core/session/session-store';
import type { StoredTable } from '../core/session/session-entry';
import { fakeBackend, type FakeServer } from './fake-backend';
import { story } from './story';

/** Onde a tela abre e quem está sentado nela (a sessão guardada neste navegador). */
export interface ScreenConfig {
  /** O endereço da tela, como no app (`/mesa/<id>`). */
  url: string;
  /** As mesas guardadas neste navegador: quem é você em cada uma. */
  seats?: Record<string, StoredTable>;
  /** As rotas, quando a story troca uma tela por um protótipo; sem elas, as do app. */
  routes?: Routes;
}

const SCREEN = new InjectionToken<ScreenConfig>('SCREEN');

/** A pasta do navegador, na memória: a story não lê nem grava o `localStorage` de quem a vê. */
class MemoryStorage {
  private readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

/** A raiz do app para as stories das telas: guarda a sessão, abre o endereço e hospeda a moldura (`Shell`) e a rota. */
@Component({
  selector: 'dv-demo-app',
  imports: [RouterOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<router-outlet />`,
})
class DemoApp {
  constructor() {
    const config = inject(SCREEN);
    const sessions = inject(SessionStore);
    for (const [tableId, seat] of Object.entries(config.seats ?? {})) {
      sessions.save(tableId, seat);
    }
    void inject(Router).navigateByUrl(config.url);
  }
}

/** Os desktop e celular do protótipo (AGENTS.md): o catálogo troca o tamanho da janela, e as consultas de mídia respondem. */
export const DESKTOP = { viewport: { value: 'desktop', isRotated: false } };
/** Um notebook comum, para as telas de muitas colunas: o que cabe em 1440 pode apertar aqui. */
export const NOTEBOOK = { viewport: { value: 'notebook', isRotated: false } };
export const CELULAR = { viewport: { value: 'celular', isRotated: false } };

/**
 * Uma story de tela: o app de verdade (moldura, barra lateral, rotas, stores e componentes reais) ligado a um servidor de
 * mentira (`fakeBackend`). A story só decide os dados; o que se vê é o que o app desenha. `ready` é algo que só existe com
 * a tela pronta, para o teste de fumaça esperar por ele.
 */
export function screen(
  server: FakeServer,
  config: ScreenConfig,
  ready: string,
  globals: typeof DESKTOP | typeof CELULAR = DESKTOP,
  play?: (canvas: HTMLElement) => Promise<void>,
): StoryObj {
  const base = story([DemoApp], `<dv-demo-app />`, {
    ready,
    providers: [
      provideRouter(
        config.routes ?? routes,
        withComponentInputBinding(),
        withRouterConfig(ROUTER_CONFIG),
      ),
      provideLocationMocks(),
      provideHttpClient(withInterceptors([apiInterceptor, fakeBackend(server)])),
      { provide: SESSION_STORAGE, useValue: new MemoryStorage() },
      { provide: SCREEN, useValue: config },
    ],
  });
  return {
    ...base,
    parameters: { ...base.parameters, layout: 'fullscreen' },
    globals,
    ...(play
      ? { play: ({ canvasElement }: { canvasElement: HTMLElement }) => play(canvasElement) }
      : {}),
  };
}

/** Espera o que a tela ainda está desenhando: o botão com este texto aparecer. */
async function waitForButton(canvas: HTMLElement, text: string): Promise<HTMLElement> {
  for (let attempt = 0; attempt < 100; attempt++) {
    const found = [...canvas.querySelectorAll<HTMLElement>('button')].find(
      (button) => !button.hidden && button.textContent?.includes(text),
    );
    if (found) {
      return found;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`O botão "${text}" não apareceu.`);
}

/** O que a pessoa faria na tela, para a story já abrir no estado que mostra: toca nos botões com estes textos, na ordem. */
export function tapping(...texts: string[]): (canvas: HTMLElement) => Promise<void> {
  return async (canvas) => {
    for (const text of texts) {
      (await waitForButton(canvas, text)).click();
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  };
}

/** Escreve no campo que casa com o seletor, como quem digita (o app lê o evento `input`). */
export function filling(selector: string, text: string): (canvas: HTMLElement) => Promise<void> {
  return async (canvas) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const field = canvas.querySelector<HTMLInputElement>(selector);
      if (field) {
        field.value = text;
        field.dispatchEvent(new Event('input', { bubbles: true }));
        // Dá tempo de a tela redesenhar (um botão que esperava o texto se libera) antes do próximo passo.
        await new Promise((resolve) => setTimeout(resolve, 150));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`O campo ${selector} não apareceu.`);
  };
}

/** Toca no elemento que casa com o seletor, para o que o texto do botão não distingue (o envio do formulário, por exemplo). */
export function pressing(selector: string): (canvas: HTMLElement) => Promise<void> {
  return async (canvas) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const found = canvas.querySelector<HTMLElement>(selector);
      if (found) {
        found.click();
        await new Promise((resolve) => setTimeout(resolve, 150));
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
    throw new Error(`O elemento ${selector} não apareceu.`);
  };
}

/** Faz uma coisa depois da outra: escrever num campo, tocar num botão. */
export function inOrder(
  ...steps: ((canvas: HTMLElement) => Promise<void>)[]
): (canvas: HTMLElement) => Promise<void> {
  return async (canvas) => {
    for (const step of steps) {
      await step(canvas);
    }
  };
}
