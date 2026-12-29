import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { ValidationReport } from '@contract/api_responses';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import { CELULAR, DESKTOP, filling, pressing, screen } from '../../../testing/screen';
import { VALE } from '../../../testing/workspace/campaign';
import type { DraftSetup } from '../../../testing/workspace/saved-draft/draft-page';
import type { DraftRow } from '../../../testing/workspace/saved-draft/drafts-home';
import { draftRoutes } from '../../../testing/workspace/saved-draft/routes';

/**
 * Protótipo do rascunho da campanha (#199). No editor, "Salvar rascunho" e "Finalizar campanha"; no celular, um botão "Salvar" com
 * os dois numa folha. Os rascunhos ficam listados na tela inicial, para continuar ou apagar, e reabrem direto, sem pergunta.
 * Escreva em qualquer campo e espere 2 segundos: ele também se salva sozinho. Nada é gravado
 * aqui: sair da página não guarda o rascunho, e as frases do editor que ainda dizem "gravar" mudam na tela de verdade.
 */
const meta: Meta = { title: 'Telas/Editor novo/Rascunho' };
export default meta;

type Size = typeof DESKTOP | typeof CELULAR;
type Play = (canvas: HTMLElement) => Promise<void>;

const DRAFTS: DraftRow[] = [
  { id: 'sombra-do-vale', title: 'A Sombra do Vale', when: 'ontem, às 22:14' },
  { id: 'torre-afundada', title: 'A Torre Afundada', when: 'há 3 dias', isNew: true },
  { id: 'ultima-feira', title: 'A Última Feira', when: '12 de dez.', locked: true },
];

const server = (report: ValidationReport) =>
  editorServer({ fullCampaigns: { 'sombra-do-vale': VALE }, report });

const RESUMED: DraftSetup = { resumed: true };

function editor(setup: DraftSetup, size: Size, report = REPORT_RULES, play?: Play): StoryObj {
  const url = '/c/sombra-do-vale/roteiro/locais/0';
  const routes = draftRoutes(setup);
  return screen(server(report), { url, routes }, 'dv-location-form', size, play);
}

function list(drafts: DraftRow[], size: Size, play?: Play): StoryObj {
  const routes = draftRoutes({}, drafts);
  const ready = drafts.length > 0 ? '#rascunhos-titulo' : 'dv-emblem';
  return screen(server(REPORT_RULES), { url: '/', routes }, ready, size, play);
}

/** Os rascunhos na tela inicial, antes das campanhas: continuar ou apagar. */
export const Lista: StoryObj = list(DRAFTS, DESKTOP);
export const ListaCelular: StoryObj = list(DRAFTS, CELULAR);

/** Muitos rascunhos: os três mais recentes, e os outros sob demanda, para as campanhas continuarem à mão. */
const MANY: DraftRow[] = [
  ...DRAFTS,
  { id: 'porto', title: 'O Porto sem Mar', when: '3 de dez.', isNew: true },
  { id: 'inverno', title: 'Inverno em Brasa', when: '28 de nov.', isNew: true, errors: 4 },
];
export const ListaLonga: StoryObj = list(MANY, DESKTOP);
export const ListaLongaCelular: StoryObj = list(MANY, CELULAR);

/** Sem rascunhos, a tela inicial é a de sempre. */
export const ListaVazia: StoryObj = list([], DESKTOP);
export const ListaVaziaCelular: StoryObj = list([], CELULAR);

/** Apagar pede confirmação: um diálogo em tela larga e uma folha que sobe do pé no celular. */
const erasing = pressing('[aria-label="Apagar o rascunho de A Sombra do Vale"]');
export const Apagando: StoryObj = list(DRAFTS, DESKTOP, erasing);
export const ApagandoCelular: StoryObj = list(DRAFTS, CELULAR, erasing);

/** Um rascunho reaberto: o editor abre nele, e a linha embaixo do título diz de quando é. */
export const NoEditor: StoryObj = editor(RESUMED, DESKTOP);
export const NoEditorCelular: StoryObj = editor(RESUMED, CELULAR);

/** No celular os dois botões não cabem: "Salvar" abre a folha com as duas ações explicadas. */
export const SalvandoCelular: StoryObj = editor(
  RESUMED,
  CELULAR,
  REPORT_RULES,
  pressing('dv-demo-save-actions [aria-haspopup]'),
);

const broken: ValidationReport = {
  ...REPORT_RULES,
  ok: false,
  errors: [
    {
      path: 'npcs.3.location_id',
      message: "o NPC 'Marta' está num local que não existe",
      kind: 'general',
      rules: [],
      detail: "o NPC 'Marta' está num local que não existe",
      about: [],
    },
  ],
};
/** Com erros não dá para finalizar, mas o rascunho se salva do mesmo jeito. */
export const ComErros: StoryObj = editor(RESUMED, DESKTOP, broken);
export const ComErrosCelular: StoryObj = editor(RESUMED, CELULAR, broken);

/** O servidor não salvou o rascunho: o aviso fica até dar certo. */
const writing = filling('textarea', 'Casas de pedra em volta de um poço seco.');
export const NaoSalvou: StoryObj = editor({ fails: true }, DESKTOP, REPORT_RULES, writing);
export const NaoSalvouCelular: StoryObj = editor({ fails: true }, CELULAR, REPORT_RULES, writing);

/** Sem nada a salvar: a campanha está finalizada. */
export const Finalizada: StoryObj = editor({}, DESKTOP);
export const FinalizadaCelular: StoryObj = editor({}, CELULAR);
