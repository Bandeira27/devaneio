import type { Meta, StoryObj } from '@storybook/angular-vite';
import { DvBadge } from '../../../shared/ui/badge/badge';
import { DvButton } from '../../../shared/ui/button/button';
import { DvDisclosure } from '../../../shared/ui/disclosure/disclosure';
import { DvField } from '../../../shared/ui/field/field';
import { DvInput } from '../../../shared/ui/field/input';
import { DvIcon } from '../../../shared/ui/icon/icon';
import { DvKeyValue } from '../../../shared/ui/key-value/key-value';
import { DvStepper } from '../../../shared/ui/stepper/stepper';
import { story } from '../../../testing/story';

/**
 * Protótipo de #78: os atributos e a vida do NPC na seção NPCs do editor. O formulário ainda não os tem, então a
 * story o monta com os componentes que existem (o padrão é o "Ajustar atributos" da criação de personagem).
 */
const meta: Meta = { title: 'Telas/Editor/NPC' };
export default meta;

const IMPORTS = [DvBadge, DvButton, DvDisclosure, DvField, DvInput, DvIcon, DvKeyValue, DvStepper];

const DESKTOP = { viewport: { value: 'desktop', isRotated: false } };
const CELULAR = { viewport: { value: 'celular', isRotated: false } };

/** A tela do editor ocupa a janela toda, então a story não leva a margem do Storybook (`layout: fullscreen`). */
function screen(globals: typeof DESKTOP, template: string): StoryObj {
  const base = story(IMPORTS, template);
  return { ...base, parameters: { ...base.parameters, layout: 'fullscreen' }, globals };
}

interface Attribute {
  name: string;
  hint: string;
  used: string;
  value: number;
  standard: number;
}

interface Scene {
  /** O detalhe dos atributos já abre aberto. */
  open: boolean;
  attributes: Attribute[];
  /** A vida, como a linha "Vida" a mostra, e de onde ela vem. */
  life: string;
  /** Os atributos diferem do padrão: "Restaurar padrão" age e o selo avisa. */
  changed: boolean;
  /** O grupo "Recursos no começo", que o formulário já tem. */
  resources: boolean;
}

const STRENGTH = (value: number): Attribute => ({
  name: 'Força',
  hint: 'Combate corpo a corpo e resistência.',
  used: 'Lutar e vida máxima',
  value,
  standard: 2,
});
const AGILITY = (value: number): Attribute => ({
  name: 'Agilidade',
  hint: 'Rapidez e pontaria.',
  used: 'Esquivar e Mirar',
  value,
  standard: 2,
});

function stepper(a: Attribute): string {
  return `<div class="attribute" style="display: grid; gap: var(--dv-space-1)">
        <dv-stepper label="${a.name}" hint="${a.hint}" [min]="1" [max]="5" [value]="${a.value}" />
        <p class="dv-note" style="margin: 0">Usado em: ${a.used}. Padrão: ${a.standard}.</p>
      </div>`;
}

/** O item de NPC aberto, só com os campos em torno do que muda: nome, arma, atributos e vida, recursos. */
function form(scene: Scene): string {
  const badge = scene.changed
    ? `<dv-badge tone="info" icon="info">Diferente do padrão</dv-badge>`
    : '';
  const restore = scene.changed
    ? `<button dvButton dvSize="sm" type="button"><dv-icon name="undo" size="sm" />Restaurar padrão</button>`
    : `<button dvButton dvSize="sm" type="button" [dvBlocked]="true"><dv-icon name="undo" size="sm" />Restaurar padrão</button>`;
  const resources = scene.resources
    ? `<fieldset style="display: grid; gap: var(--dv-space-3); margin: 0; padding: 0; border: 0">
        <legend class="dv-note" style="padding: 0; margin-bottom: var(--dv-space-2)">Recursos no começo</legend>
        <dv-field label="Fé (0 a 5)" hint="Vazio: começa em 0."><input dvInput type="number" step="1" value="2" /></dv-field>
      </fieldset>`
    : '';
  return `<main class="dv-card dv-stack" style="margin: var(--dv-space-4)">
      <h2 class="dv-section">NPCs</h2>
      <p class="dv-note">As pessoas e criaturas que o grupo encontra.</p>
      <div class="dv-stack">
        <dv-field label="Nome"><input dvInput type="text" value="Vael, o guardião" /></dv-field>
        <dv-field label="Arma"><select dvInput><option>Lança curta</option></select></dv-field>
        <dv-key-value [items]="[{ label: 'Vida', value: '${scene.life}' }]" />
        <dv-disclosure label="Atributos e vida" [open]="${scene.open}">
          <div class="dv-stack">
            <div role="group" aria-label="Atributos" style="display: grid; gap: var(--dv-space-4)">
              ${scene.attributes.map(stepper).join('\n              ')}
            </div>
            <div style="display: flex; flex-wrap: wrap; gap: var(--dv-space-2); align-items: center">
              ${restore}${badge}
            </div>
          </div>
        </dv-disclosure>
        ${resources}
      </div>
    </main>`;
}

const STANDARD: Scene = {
  open: false,
  attributes: [STRENGTH(2), AGILITY(2)],
  life: '10 (padrão do sistema: 6 + Força × 2)',
  changed: false,
  resources: false,
};
const OPEN: Scene = { ...STANDARD, open: true };
const CHANGED: Scene = {
  ...OPEN,
  attributes: [STRENGTH(4), AGILITY(2)],
  life: '14 (6 + Força × 2)',
  changed: true,
};
const LIMITS: Scene = {
  ...OPEN,
  attributes: [STRENGTH(5), AGILITY(1)],
  life: '16 (6 + Força × 2)',
  changed: true,
};
const DRAWN: Scene = {
  ...OPEN,
  life: 'sorteada ao criar o estado da mesa (a fórmula do sistema tem dado)',
};
const WITH_RESOURCES: Scene = { ...CHANGED, resources: true };

/** O NPC como nasce hoje: no padrão do sistema, com a vida que ele dá à vista e os atributos recolhidos. */
export const NoPadrao: StoryObj = screen(DESKTOP, form(STANDARD));
export const NoPadraoCelular: StoryObj = screen(CELULAR, form(STANDARD));

/** Os atributos abertos: um contador por atributo do sistema, com o padrão e onde cada um é usado. */
export const AtributosAbertos: StoryObj = screen(DESKTOP, form(OPEN));
export const AtributosAbertosCelular: StoryObj = screen(CELULAR, form(OPEN));

/** A Força subiu para 4: a vida mostra o novo valor e a conta, e o atributo mudado deixa "Restaurar padrão" agir. */
export const AtributoMudado: StoryObj = screen(DESKTOP, form(CHANGED));
export const AtributoMudadoCelular: StoryObj = screen(CELULAR, form(CHANGED));

/** Os limites do sistema: Força no máximo (5) e Agilidade no mínimo (1), com o botão do limite bloqueado. */
export const NosLimites: StoryObj = screen(DESKTOP, form(LIMITS));
export const NosLimitesCelular: StoryObj = screen(CELULAR, form(LIMITS));

/** Sistema em que a vida é sorteada: não há número a mostrar, e a linha diz por quê. */
export const VidaSorteada: StoryObj = screen(DESKTOP, form(DRAWN));
export const VidaSorteadaCelular: StoryObj = screen(CELULAR, form(DRAWN));

/** Com os recursos da campanha: o grupo "Recursos no começo", que já existe, fica logo abaixo dos atributos. */
export const ComRecursos: StoryObj = screen(DESKTOP, form(WITH_RESOURCES));
export const ComRecursosCelular: StoryObj = screen(CELULAR, form(WITH_RESOURCES));
