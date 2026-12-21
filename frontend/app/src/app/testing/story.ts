import type { EnvironmentProviders, Provider, Type } from '@angular/core';
import { applicationConfig, moduleMetadata, type StoryObj } from '@storybook/angular-vite';

/** Os dados de uma story que o teste de fumaça usa para renderizá-la sem o Storybook. */
export interface StoryRecipe {
  imports: Type<unknown>[];
  template: string;
  /** Os provedores do app que a story precisa (roteador, rede falsa...); o catálogo e o teste os instalam do mesmo jeito. */
  providers?: (Provider | EnvironmentProviders)[];
  /** O seletor de algo que só existe quando a tela de verdade desenhou: o teste espera por ele. */
  ready?: string;
}

/**
 * Uma story feita de um template e dos componentes que ele usa. Guarda a receita em `parameters.dv`, para que
 * `stories.spec.ts` renderize todas no Vitest (e as `stories-N.a11y.spec.ts` as auditem no axe) e a story não apodreça sem ninguém ver.
 */
export function story(
  imports: Type<unknown>[],
  template: string,
  extra: Pick<StoryRecipe, 'providers' | 'ready'> = {},
): StoryObj {
  const recipe: StoryRecipe = { imports, template, ...extra };
  return {
    decorators: [
      moduleMetadata({ imports }),
      ...(extra.providers ? [applicationConfig({ providers: extra.providers })] : []),
    ],
    render: () => ({ template }),
    parameters: { dv: recipe },
  };
}
