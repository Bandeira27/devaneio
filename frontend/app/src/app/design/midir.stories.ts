import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP } from '../testing/screen';
import { story } from '../testing/story';
import { DvBrand } from '../shared/ui/brand/brand';
import { DvMidir } from '../shared/ui/midir/midir';

/**
 * A Midir, o mascote do Devaneio (#132; desenho aprovado na subtarefa #133, aplicação na #134): uma cobra de bronze enrolada
 * num cajado (o bastão de Asclépio em versão RPG), com um d20 na ponta e o olho em brasa. Estas stories mostram o desenho em
 * uso, com `dv-midir` e `dv-brand`; o componente está em `shared/ui/midir`.
 *
 * A ilustração mostra a figura no medalhão com as estrelas; o ícone é a mesma figura sobre um disco escuro com aro de bronze,
 * para os tamanhos pequenos e para ficar igual sobre qualquer fundo (o contorno do desenho é quase da cor do fundo escuro
 * e sumiria nele). O desenho é decoração (o nome "Devaneio" ao lado diz o que é), então onde há texto vizinho ele é
 * `aria-hidden`; sozinho, tem nome acessível.
 */
const meta: Meta = { title: 'Fundamentos/Midir' };
export default meta;

const LABEL =
  'Midir, o mascote do Devaneio: uma cobra de bronze enrolada num cajado com um d20 na ponta';

const illustration = (size: string): string =>
  `<div style="display: grid; place-items: center; padding: var(--dv-space-4)">
    <dv-midir label="${LABEL}" style="font-size: ${size}" />
  </div>`;

/** Uma story da ilustração no tamanho de janela do protótipo (desktop ou celular). */
function illustrationStory(size: string, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  const base = story([DvMidir], illustration(size));
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

/** A ilustração completa, no medalhão, na tela larga (desktop 1440). */
export const Ilustracao: StoryObj = illustrationStory('32rem', DESKTOP);

/** A mesma ilustração no celular (390): ocupa a largura, com folga nas bordas. */
export const IlustracaoCelular: StoryObj = illustrationStory('22rem', CELULAR);

const sizes = (surface: string, text: string): string =>
  `<div style="display: flex; align-items: flex-end; gap: var(--dv-space-6); padding: var(--dv-space-4); background: ${surface}; color: ${text}">
    <figure style="margin: 0"><dv-midir variant="icon" label="Midir" style="font-size: 4rem" /><figcaption class="dv-note" style="color: inherit">64 px</figcaption></figure>
    <figure style="margin: 0"><dv-midir variant="icon" label="Midir" style="font-size: 2rem" /><figcaption class="dv-note" style="color: inherit">32 px</figcaption></figure>
    <figure style="margin: 0"><dv-midir variant="icon" label="Midir" style="font-size: 1rem" /><figcaption class="dv-note" style="color: inherit">16 px</figcaption></figure>
  </div>`;

/**
 * O ícone em 64, 32 e 16 px, sobre o fundo escuro do app e sobre um fundo claro (pergaminho): o disco o deixa igual nos
 * dois. Em 16 px só o disco e o ponto claro do olho se leem; é o limite do tamanho.
 */
export const Icone: StoryObj = story(
  [DvMidir],
  `<h2 class="dv-title">Ícone nos tamanhos pequenos</h2>
  <p class="dv-note">Fundo escuro (o do app)</p>
  ${sizes('var(--dv-surface-1)', 'var(--dv-text)')}
  <p class="dv-note">Fundo claro</p>
  ${sizes('var(--dv-parchment)', 'var(--dv-surface-0)')}`,
);

/**
 * A marca de verdade (`dv-brand`): o ícone da Midir ao lado do nome, no cabeçalho (`md`), na abertura de tela (`lg`) e só o
 * ícone (a barra lateral recolhida, em que o nome continua para o leitor de tela).
 */
export const NaMarca: StoryObj = story(
  [DvBrand],
  `<div style="display: grid; gap: var(--dv-space-6); padding: var(--dv-space-4)">
    <div><dv-brand /><p class="dv-note">Cabeçalho</p></div>
    <div><dv-brand size="lg" /><p class="dv-note">Abertura de tela</p></div>
    <div><dv-brand compact /><p class="dv-note">Barra lateral recolhida</p></div>
  </div>`,
);

/** A Midir na aba do navegador (16 px) ao lado do título, para conferir se se reconhece no tamanho do favicon. */
export const NaAba: StoryObj = story(
  [DvMidir],
  `<div style="padding: var(--dv-space-4)">
    <div style="display: inline-flex; align-items: center; gap: var(--dv-space-2); padding: var(--dv-space-2) var(--dv-space-4); background: var(--dv-surface-2); border: var(--dv-border-width) solid var(--dv-line); color: var(--dv-text)">
      <dv-midir variant="icon" style="font-size: 1rem" /><span class="dv-note">Devaneio</span>
    </div>
  </div>`,
);
