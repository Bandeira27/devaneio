import type { StoryObj } from '@storybook/angular-vite';
import { AXE_EXCEPTIONS, axeViolations } from './axe';
import { FILES } from './stories-registry';
import { renderStory } from './stories-render';
import type { StoryRecipe } from './story';

/** Prazo de cada story: o axe no jsdom e as novas chances de uma violação passam fácil dos 5 s do padrão com a CPU disputada. */
const TIMEOUT = 60_000;

/** Nº de fatias da auditoria: o axe no jsdom custa ~0,2 s por story, então os arquivos se repartem em specs paralelos. */
export const A11Y_SHARDS = 4;

/**
 * Acessibilidade da story pelo axe. Um conteúdo que ainda está chegando (o nome da conta, um título) pode faltar no
 * primeiro instante, então uma violação ganha até três novas chances; só a que persiste conta. As exceções de
 * `AXE_EXCEPTIONS` não entram, e uma exceção que já não se aplica é erro (a lista só encolhe).
 */
async function problemsOf(
  fixture: { detectChanges(): void },
  root: HTMLElement,
  id: string,
): Promise<string[]> {
  const allowed = AXE_EXCEPTIONS[id] ?? [];
  let found = await axeViolations(root);
  for (let retry = 0; retry < 3 && found.length > 0; retry++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    fixture.detectChanges();
    found = await axeViolations(root);
  }
  const problems = found.filter((line) => !allowed.some((rule) => line.startsWith(`${rule}:`)));
  const stale = allowed.filter((rule) => !found.some((line) => line.startsWith(`${rule}:`)));
  return [
    ...problems,
    ...stale.map((rule) => `exceção "${rule}" sem uso em ${id}: apague-a de AXE_EXCEPTIONS`),
  ];
}

/** O DOM da story sem os atributos de encapsulamento do Angular, para reconhecer o mesmo DOM em outra story. */
function domKey(root: HTMLElement): string {
  return root.innerHTML.replace(/ _ng(content|host)-[\w-]+=""/g, '');
}

/**
 * A fatia `index` (de 0 a `A11Y_SHARDS - 1`) da auditoria: roda o axe sobre cada story dos arquivos dela. As variantes
 * de celular montam o mesmo DOM que a de desktop (o jsdom não tem layout), então cada DOM distinto passa uma vez só.
 */
export function auditStories(index: number): void {
  const seen = new Set<string>();
  const stories = Object.entries(FILES)
    .filter((_, position) => position % A11Y_SHARDS === index)
    .flatMap(([file, module]) =>
      Object.entries(module)
        .filter(([name]) => name !== 'default')
        .map(([name, story]) => ({ id: `${file} › ${name}`, story: story as StoryObj })),
    );

  describe(`acessibilidade do catálogo (fatia ${index + 1} de ${A11Y_SHARDS})`, () => {
    it.each(stories)(
      '$id passa no axe',
      async ({ id, story }) => {
        const recipe = (story.parameters as { dv?: StoryRecipe } | undefined)?.dv;
        expect(
          recipe,
          'a story precisa ser feita com story() para poder ser auditada',
        ).toBeDefined();
        const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        try {
          const { fixture, root } = await renderStory(recipe as StoryRecipe, {
            instantReveal: true,
          });
          const key = domKey(root);
          if (seen.has(key)) return;
          seen.add(key);
          expect(await problemsOf(fixture, root, id)).toEqual([]);
        } finally {
          error.mockRestore();
          vi.unstubAllGlobals();
          // Folhas e janelas abertas por uma story ficam no `body`, fora do componente: sem esvaziar, a próxima herda.
          document.querySelectorAll('.cdk-overlay-container').forEach((el) => el.replaceChildren());
        }
      },
      TIMEOUT,
    );
  });
}
