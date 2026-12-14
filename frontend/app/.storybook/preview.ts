import type { Preview } from '@storybook/angular-vite';

const preview: Preview = {
  parameters: {
    layout: 'padded',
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
