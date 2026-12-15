import type { Preview } from '@storybook/angular-vite';

const preview: Preview = {
  parameters: {
    layout: 'padded',
    // A ordem da barra lateral: o que ensina primeiro, as peças depois e as telas por último (o que não está aqui vem depois, em ordem alfabética).
    options: {
      storySort: {
        method: 'alphabetical',
        locales: 'pt-BR',
        order: [
          'Introdução',
          'Fundamentos',
          [
            'Identidade e elevação',
            'Tokens',
            'Tipografia',
            'Layout e responsividade',
            'Movimento',
            'Sprites',
            'Ícones',
          ],
          'Componentes',
          ['Ação e entrada', 'Feedback e estado', 'Dados do jogo', 'Estrutura'],
          'Cenas e animações',
          'Layout',
          'Telas',
        ],
      },
    },
    // Os dois tamanhos do protótipo (AGENTS.md): desktop 1440 e celular 390. A barra do Storybook alterna entre eles.
    viewport: {
      options: {
        desktop: {
          name: 'Desktop 1440',
          styles: { width: '1440px', height: '900px' },
          type: 'desktop',
        },
        celular: {
          name: 'Celular 390',
          styles: { width: '390px', height: '844px' },
          type: 'mobile',
        },
      },
    },
  },
};

export default preview;
