import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, NOTEBOOK, pressing } from '../../../testing/screen';
import { desk } from '../../../testing/workspace/frame';

/**
 * Protótipo da Lógica (#170, subtarefa #176): regras e ações como roteiro, em linhas com recuo que parecem código. Clique
 * nas partes sublinhadas para trocar, ou no número da linha para escrever embaixo, mover e apagar. Blocos de encaixar e
 * frase com lacunas foram comparados e descartados pelo dono. O app ainda não usa nada daqui, e nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Lógica' };
export default meta;

const SIMPLE = 'part="logica" open="rule:ruinas-pesam"';
const GROUP = 'part="logica" open="rule:medo-da-cripta"';
const ACTION = 'part="logica" open="action:benzer"';
const WRITING = `${GROUP} writeAfter="d.1" typed="dano 1d4"`;

/** Uma regra com um grupo "ao menos uma destas" e dois efeitos. */
export const Roteiro: StoryObj = desk(GROUP, DESKTOP);
export const RoteiroNotebook: StoryObj = desk(GROUP, NOTEBOOK);
export const RoteiroCelular: StoryObj = desk(GROUP, CELULAR);

/** A regra mais curta: um evento, nenhuma condição e um efeito. */
export const RegraCurta: StoryObj = desk(SIMPLE, DESKTOP);
export const RegraCurtaCelular: StoryObj = desk(SIMPLE, CELULAR);

/** Escrevendo uma linha: "dano 1d4" já vira a linha pronta, e o que não cabe ali diz onde mora. */
export const Escrevendo: StoryObj = desk(WRITING, DESKTOP);
export const EscrevendoCelular: StoryObj = desk(WRITING, CELULAR);

/** Uma linha escolhida pelo número: escrever embaixo, mover e apagar, em botões. */
const seventh = pressing('[data-key="d.0"] .script__number');
export const LinhaEscolhida: StoryObj = desk(GROUP, DESKTOP, seventh);
export const LinhaEscolhidaCelular: StoryObj = desk(GROUP, CELULAR, seventh);

/** Uma ação com teste: "se passar" e "se falhar" são só mais recuo, como um laço seria. */
export const AcaoComTeste: StoryObj = desk(ACTION, DESKTOP);
export const AcaoComTesteCelular: StoryObj = desk(ACTION, CELULAR);

/** Um recurso inteiro: os números, quem o vê, como fica, quem o muda, quem depende dele e os NPCs com outro valor. */
export const Recurso: StoryObj = desk('part="logica" open="resource:estresse"', DESKTOP);
export const RecursoNotebook: StoryObj = desk('part="logica" open="resource:estresse"', NOTEBOOK);
export const RecursoCelular: StoryObj = desk('part="logica" open="resource:estresse"', CELULAR);

/** Um campo da ficha, com a prévia do que o jogador preenche. */
export const CampoDaFicha: StoryObj = desk('part="logica" open="sheet:postura"', DESKTOP);
export const CampoDaFichaCelular: StoryObj = desk('part="logica" open="sheet:postura"', CELULAR);

/** O kit com que todo personagem nasce, junto da Ficha no índice. */
export const KitInicial: StoryObj = desk('part="logica" open="kit:kit"', DESKTOP);
export const KitInicialCelular: StoryObj = desk('part="logica" open="kit:kit"', CELULAR);

/** Nenhuma regra ainda: o que é uma regra, com um exemplo. */
export const SemRegras: StoryObj = desk('data="vazia" part="logica" open="rule:"', DESKTOP);
export const SemRegrasCelular: StoryObj = desk('data="vazia" part="logica" open="rule:"', CELULAR);
