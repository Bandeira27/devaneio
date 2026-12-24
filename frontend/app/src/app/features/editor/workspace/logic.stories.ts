import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, NOTEBOOK, tapping } from '../../../testing/screen';
import { desk } from '../../../testing/workspace/frame';

/**
 * Protótipo da Lógica (#170, subtarefa #176): a mesma regra em blocos de encaixar e em frase com lacunas, para o dono
 * escolher. O app ainda não usa nada daqui, e nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Lógica' };
export default meta;

const SIMPLE = 'part="logica" open="rule:ruinas-pesam"';
const GROUP = 'part="logica" open="rule:medo-da-cripta"';

/** As duas formas lado a lado, ligadas à mesma regra: mexer numa muda a outra. É a story para decidir. */
export const BlocosOuFrase: StoryObj = desk(`${GROUP} form="ambas"`, DESKTOP);

/** Em blocos, com a bandeja de peças. Arraste uma peça até o encaixe, ou toque nela. */
export const Blocos: StoryObj = desk(SIMPLE, DESKTOP);
export const BlocosNotebook: StoryObj = desk(GROUP, NOTEBOOK);
export const BlocosCelular: StoryObj = desk(SIMPLE, CELULAR);

/** A mesma regra em frase, como o editor de hoje a monta. */
export const Frase: StoryObj = desk(`${SIMPLE} form="frase"`, DESKTOP);
export const FraseCelular: StoryObj = desk(`${SIMPLE} form="frase"`, CELULAR);

/** Uma regra com um grupo "ao menos uma destas" e dois efeitos. */
export const BlocosComGrupo: StoryObj = desk(GROUP, DESKTOP);
export const BlocosComGrupoCelular: StoryObj = desk(GROUP, CELULAR);
export const FraseComGrupoCelular: StoryObj = desk(`${GROUP} form="frase"`, CELULAR);

/** Uma peça de efeito no ar: os encaixes que não a aceitam dizem por quê antes de ela ser solta. */
export const PecaQueNaoEncaixa: StoryObj = desk(`${GROUP} lifted="effect:heal"`, DESKTOP);

/** Sem arrastar: tocar em "efeito" abre a lista do que cabe ali (no celular, uma folha). */
export const EscolhendoPeca: StoryObj = desk(SIMPLE, DESKTOP, tapping('efeito'));
export const EscolhendoPecaCelular: StoryObj = desk(SIMPLE, CELULAR, tapping('efeito'));

/** Uma ação com teste: a peça tem duas bocas, "se passar" e "se falhar". */
export const AcaoComTeste: StoryObj = desk('part="logica" open="action:benzer"', DESKTOP);
export const AcaoComTesteCelular: StoryObj = desk('part="logica" open="action:benzer"', CELULAR);

/** Nenhuma regra ainda: o que é uma regra, com um exemplo. */
export const SemRegras: StoryObj = desk('data="vazia" part="logica" open="rule:"', DESKTOP);
export const SemRegrasCelular: StoryObj = desk('data="vazia" part="logica" open="rule:"', CELULAR);
