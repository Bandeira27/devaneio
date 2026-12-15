import type { Meta, StoryObj } from '@storybook/angular-vite';
import { story } from '../../../testing/story';
import { DvBrand } from './brand';

const meta: Meta = { title: 'Componentes/Estrutura/Marca' };
export default meta;

export const Cabecalho: StoryObj = story([DvBrand], `<dv-brand />`);
export const Abertura: StoryObj = story([DvBrand], `<dv-brand size="lg" />`);
export const Compacta: StoryObj = story([DvBrand], `<dv-brand compact />`);
