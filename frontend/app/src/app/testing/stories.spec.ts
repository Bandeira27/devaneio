import { TestBed } from '@angular/core/testing';
import type { StoryObj } from '@storybook/angular-vite';
import * as sheet from '../shared/ui/sheet/sheet.stories';
import * as tokens from '../design/tokens.stories';
import { FILES, hostOf } from './stories-registry';
import { renderStory } from './stories-render';
import type { StoryRecipe } from './story';

describe('catálogo de componentes (stories)', () => {
  const stories = Object.entries(FILES).flatMap(([file, module]) =>
    Object.entries(module)
      .filter(([name]) => name !== 'default')
      .map(([name, story]) => ({ id: `${file} › ${name}`, story: story as StoryObj })),
  );

  beforeEach(() => {
    // Elemento ou propriedade desconhecida (um `imports` esquecido, um componente renomeado) é erro, não aviso.
    TestBed.configureTestingModule({
      errorOnUnknownElements: true,
      errorOnUnknownProperties: true,
    });
  });

  it.each(stories)(
    'renderiza $id sem erro e com conteúdo',
    async ({ story }) => {
      const recipe = (story.parameters as { dv?: StoryRecipe } | undefined)?.dv;
      expect(recipe, 'a story precisa ser feita com story() para poder ser testada').toBeDefined();
      const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      try {
        const { root } = await renderStory(recipe as StoryRecipe);
        expect(root.children.length).toBeGreaterThan(0);
        expect(error).not.toHaveBeenCalled();
      } finally {
        error.mockRestore();
        vi.unstubAllGlobals();
      }
    },
    60_000,
  );

  it('a folha aberta aparece no documento', async () => {
    const recipe = (sheet.Aberta.parameters as { dv: StoryRecipe }).dv;
    const fixture = TestBed.createComponent(hostOf(recipe));
    await fixture.whenStable();
    await Promise.resolve();
    expect(document.querySelector('.dv-sheet')).not.toBeNull();
    document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.replaceChildren());
  });

  it('a página de tokens lista os tokens das folhas de estilo carregadas', async () => {
    const style = document.createElement('style');
    style.textContent = ':root { --dv-text: oklch(87.8% 0.045 90); --dv-space-1: 0.25rem; }';
    document.head.append(style);
    try {
      const recipe = (tokens.Todos.parameters as { dv: StoryRecipe }).dv;
      const fixture = TestBed.createComponent(hostOf(recipe));
      await fixture.whenStable();
      const el = fixture.nativeElement as HTMLElement;
      expect(el.querySelectorAll('.swatch').length).toBeGreaterThan(0);
      expect(el.textContent).toContain('--dv-space-1');
    } finally {
      style.remove();
    }
  });
});
