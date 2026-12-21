import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { hostOf } from './stories-registry';
import type { StoryRecipe } from './story';

/**
 * Monta uma story no TestBed e espera ela ficar pronta. Quem chama desfaz o `matchMedia` falso com `vi.unstubAllGlobals()`.
 * Elemento ou propriedade desconhecida (um `imports` esquecido, um componente renomeado) é erro, não aviso.
 */
export async function renderStory(
  recipe: StoryRecipe,
): Promise<{ fixture: ComponentFixture<unknown>; root: HTMLElement }> {
  TestBed.configureTestingModule({ errorOnUnknownElements: true, errorOnUnknownProperties: true });
  const { providers, ready } = recipe;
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
    for (let tries = 0; tries < 100 && !root.querySelector(ready); tries++) {
      fixture.detectChanges();
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    expect(root.querySelector(ready), `a tela não chegou a ${ready}`).not.toBeNull();
  } else {
    await fixture.whenStable();
  }
  return { fixture, root };
}
