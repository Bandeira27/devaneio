import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { REVEAL_CLOCK, type RevealClock } from '../features/table/table.reveal';
import { hostOf } from './stories-registry';
import type { StoryRecipe } from './story';

/**
 * Um relógio de revelação sem espera: o texto da história aparece inteiro na hora, como para quem prefere movimento reduzido.
 * A auditoria de acessibilidade quer a tela já revelada e não pode depender do tempo (cada passo de espera vale 1 s no jsdom,
 * e com a CPU disputada parte do histórico chega como novidade e entra na fila).
 */
const INSTANT: RevealClock = {
  stepMs: () => 1,
  diceMs: () => 0,
  skipsWait: () => true,
  now: () => performance.now(),
  setTimer: (fn) => {
    const timer = setTimeout(fn, 0);
    return () => clearTimeout(timer);
  },
};

/**
 * Monta uma story no TestBed e espera ela ficar pronta. Quem chama desfaz o `matchMedia` falso com `vi.unstubAllGlobals()`.
 * Elemento ou propriedade desconhecida (um `imports` esquecido, um componente renomeado) é erro, não aviso.
 */
export async function renderStory(
  recipe: StoryRecipe,
  options: { instantReveal?: boolean } = {},
): Promise<{ fixture: ComponentFixture<unknown>; root: HTMLElement }> {
  TestBed.configureTestingModule({ errorOnUnknownElements: true, errorOnUnknownProperties: true });
  const { providers, ready } = recipe;
  if (options.instantReveal) {
    TestBed.configureTestingModule({ providers: [{ provide: REVEAL_CLOCK, useValue: INSTANT }] });
  }
  if (providers) {
    TestBed.configureTestingModule({ providers });
    // O jsdom não tem `matchMedia`, que a tela inteira usa (movimento reduzido, largura).
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
  }
  const fixture = TestBed.createComponent(hostOf(recipe));
  const root = fixture.nativeElement as HTMLElement;
  if (ready) {
    // A tela de verdade fala com a mesa de mentira e a conexão ao vivo nunca termina: em vez de esperar a
    // estabilidade, espera pelo que só existe com a tela pronta.
    // O prazo é folgado (20 s): com a CPU disputada uma tela pesada passa dos 5 s.
    for (let tries = 0; tries < 400 && !root.querySelector(ready); tries++) {
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(root.querySelector(ready), `a tela não chegou a ${ready}`).not.toBeNull();
  } else {
    await fixture.whenStable();
  }
  return { fixture, root };
}
