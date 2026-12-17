import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP } from '../testing/screen';
import { story } from '../testing/story';
import { MIDIR_BODY, MIDIR_DISC, MIDIR_FIT, MIDIR_FIT_ICON, MIDIR_MEDALLION } from './midir';

/**
 * Protótipo da Midir, o mascote do Devaneio (#132, subtarefa de design #133): uma cobra de bronze enrolada num cajado
 * (o bastão de Asclépio em versão RPG), com um d20 na ponta e o olho em brasa. Não há componente novo: o desenho é um SVG
 * na própria story (`design/midir.ts`), com as cores só de tokens, e o que aparece ao redor (marca, aba) é montado com o que o
 * app já tem. A troca do favicon e do componente `dv-brand` vem da implementação.
 *
 * A ilustração mostra a figura no medalhão com as estrelas; o ícone é a mesma figura sobre um disco escuro com aro de bronze,
 * para os tamanhos pequenos e para ficar igual sobre qualquer fundo (o contorno do desenho é quase da cor do fundo escuro
 * e sumiria nele). O desenho é decoração (o nome "Devaneio" ao lado diz o que é), então onde há texto vizinho ele é
 * `aria-hidden`; sozinho, tem nome acessível.
 */
const meta: Meta = { title: 'Fundamentos/Midir' };
export default meta;

/** O ícone, definido uma vez por story e usado por `<use>`: o mesmo desenho em todos os tamanhos. */
const SYMBOL = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><symbol id="midir-icon" viewBox="0 0 128 128">${MIDIR_DISC}<g transform="${MIDIR_FIT_ICON}">${MIDIR_BODY}</g></symbol></svg>`;

/** O ícone em um tamanho (em `rem`), com o nome que lê o leitor de tela ou, na marca, escondido. */
const icon = (rem: number, decorative = false): string =>
  `<svg viewBox="0 0 128 128" style="width:${rem}rem;height:${rem}rem;flex:none" ${
    decorative ? 'aria-hidden="true"' : 'role="img" aria-label="Midir, o mascote do Devaneio"'
  }><use href="#midir-icon" /></svg>`;

const illustration = (width: string): string =>
  `<div style="display:grid;place-items:center;padding:var(--dv-space-4)">
    <svg viewBox="0 0 128 128" style="width:${width};height:auto" role="img" aria-label="Midir, o mascote do Devaneio: uma cobra de bronze enrolada num cajado com um d20 na ponta">
      ${MIDIR_MEDALLION}<g transform="${MIDIR_FIT}">${MIDIR_BODY}</g>
    </svg>
  </div>`;

/** Uma story da ilustração no tamanho de janela do protótipo (desktop ou celular). */
function illustrationStory(width: string, globals: typeof DESKTOP | typeof CELULAR): StoryObj {
  const base = story([], illustration(width));
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

/** A ilustração completa, no medalhão, na tela larga (desktop 1440). */
export const Ilustracao: StoryObj = illustrationStory('min(100%, 32rem)', DESKTOP);

/** A mesma ilustração no celular (390): ocupa a largura, com folga nas bordas. */
export const IlustracaoCelular: StoryObj = illustrationStory('min(100%, 22rem)', CELULAR);

const sizes = (surface: string, text: string): string =>
  `<div style="display:flex;align-items:flex-end;gap:var(--dv-space-6);padding:var(--dv-space-4);background:${surface};color:${text}">
    <figure style="margin:0">${icon(4)}<figcaption class="dv-note" style="color:inherit">64 px</figcaption></figure>
    <figure style="margin:0">${icon(2)}<figcaption class="dv-note" style="color:inherit">32 px</figcaption></figure>
    <figure style="margin:0">${icon(1)}<figcaption class="dv-note" style="color:inherit">16 px</figcaption></figure>
  </div>`;

/**
 * O ícone em 64, 32 e 16 px, sobre o fundo escuro do app e sobre um fundo claro (pergaminho), para ver que a figura
 * aguenta os dois. Em 16 px só a silhueta alta do cajado e o ponto de brasa do olho se leem; é o limite do tamanho.
 */
export const Icone: StoryObj = story(
  [],
  `${SYMBOL}
  <h2 class="dv-title">Ícone nos tamanhos pequenos</h2>
  <p class="dv-note">Fundo escuro (o do app)</p>
  ${sizes('var(--dv-surface-1)', 'var(--dv-text)')}
  <p class="dv-note">Fundo claro</p>
  ${sizes('var(--dv-parchment)', 'var(--dv-surface-0)')}`,
);

const brand = (rem: number, compact = false): string =>
  `<span style="display:inline-flex;align-items:center;gap:var(--dv-space-2);font-family:var(--dv-font-pixel);color:var(--dv-text);white-space:nowrap">
    ${icon(rem, true)}<span ${compact ? 'class="dv-visually-hidden"' : `style="font-size:${rem === 2 ? 'var(--dv-text-title)' : 'var(--dv-text-display)'}"`}>Devaneio</span>
  </span>`;

/**
 * A Midir ao lado do nome, no lugar do selo com a inicial: no cabeçalho (`md`), na abertura de uma tela (`lg`) e só o ícone
 * (a barra lateral recolhida, em que o nome continua para o leitor de tela). O ícone é decoração (`aria-hidden`); o nome
 * "Devaneio" é o que se lê.
 */
export const NaMarca: StoryObj = story(
  [],
  `${SYMBOL}
  <div style="display:grid;gap:var(--dv-space-6);padding:var(--dv-space-4)">
    <div>${brand(2)}<p class="dv-note">Cabeçalho</p></div>
    <div>${brand(3)}<p class="dv-note">Abertura de tela</p></div>
    <div>${brand(2, true)}<p class="dv-note">Barra lateral recolhida</p></div>
  </div>`,
);

/** A Midir na aba do navegador (16 px) ao lado do título, para conferir se se reconhece no tamanho do favicon. */
export const NaAba: StoryObj = story(
  [],
  `${SYMBOL}
  <div style="padding:var(--dv-space-4)">
    <div style="display:inline-flex;align-items:center;gap:var(--dv-space-2);padding:var(--dv-space-2) var(--dv-space-4);background:var(--dv-surface-2);border:var(--dv-border-width) solid var(--dv-line);color:var(--dv-text)">
      ${icon(1, true)}<span class="dv-note">Devaneio</span>
    </div>
  </div>`,
);
