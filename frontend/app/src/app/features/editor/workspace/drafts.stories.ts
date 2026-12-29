import type { Meta, StoryObj } from '@storybook/angular-vite';
import type { DraftSummary, SavedDraft, ValidationReport } from '@contract/api_responses';
import { REPORT_RULES, editorServer } from '../../../testing/demo-editor';
import type { FakeServer } from '../../../testing/fake-backend';
import { CELULAR, DESKTOP, filling, pressing, screen } from '../../../testing/screen';
import { VALE } from '../../../testing/workspace/campaign';

/**
 * O rascunho da campanha (#199). No editor, "Salvar rascunho" e "Finalizar campanha"; no celular, um botão "Salvar" com os dois
 * numa folha. Os rascunhos ficam na tela inicial, para continuar ou apagar, e reabrem direto. O que se escreve também se salva
 * sozinho, 2 segundos depois da última mudança. São as telas de verdade, ligadas a um servidor de mentira: nada é gravado.
 */
const meta: Meta = { title: 'Telas/Editor novo/Rascunho' };
export default meta;

type Size = typeof DESKTOP | typeof CELULAR;
type Play = (canvas: HTMLElement) => Promise<void>;

const HOUR = 60 * 60;
const NOW = Date.now() / 1000;

/** Um rascunho de exemplo: a campanha do Vale com uma frase a mais. */
function draft(over: Partial<DraftSummary>): SavedDraft {
  const [first, ...others] = VALE.locations;
  const title = over.title ?? VALE.title;
  return {
    draft: {
      id: 'vale',
      campaign_id: 'sombra-do-vale',
      base_version: 'v1',
      title,
      errors: 0,
      state: 'ready',
      revision: 1,
      updated_at: NOW - 3 * HOUR,
      ...over,
    },
    campaign: {
      ...VALE,
      title,
      locations: [
        { ...first, description: `${first?.description} Hoje o sino da igreja tocou sozinho.` },
        ...others,
      ],
    },
  };
}

const VALE_DRAFT = draft({});
const DRAFTS: SavedDraft[] = [
  draft({ errors: 1 }),
  draft({
    id: 'torre',
    campaign_id: null,
    title: 'A Torre Afundada',
    updated_at: NOW - 30 * HOUR,
  }),
  draft({
    id: 'feira',
    campaign_id: 'ultima-feira',
    title: 'A Última Feira',
    state: 'locked',
    updated_at: NOW - 200 * HOUR,
  }),
];
const MANY: SavedDraft[] = [
  ...DRAFTS,
  draft({ id: 'porto', campaign_id: null, title: '', updated_at: NOW - 400 * HOUR }),
  draft({
    id: 'inverno',
    campaign_id: 'torre-de-sal',
    title: 'A Torre de Sal',
    state: 'overtaken',
    updated_at: NOW - 500 * HOUR,
  }),
];

const server = (over: Partial<FakeServer>): FakeServer =>
  editorServer({ fullCampaigns: { 'sombra-do-vale': VALE }, report: REPORT_RULES, ...over });

function list(drafts: FakeServer['drafts'], size: Size, play?: Play): StoryObj {
  const over = drafts === undefined ? {} : { drafts };
  return screen(server(over), { url: '/' }, 'dv-emblem', size, play);
}

function editor(over: Partial<FakeServer>, size: Size, play?: Play): StoryObj {
  const url = '/c/sombra-do-vale/roteiro/locais/0';
  return screen(server(over), { url }, 'dv-location-form', size, play);
}

/** Os rascunhos na tela inicial, antes das campanhas: continuar ou apagar. */
export const Lista: StoryObj = list(DRAFTS, DESKTOP);
export const ListaCelular: StoryObj = list(DRAFTS, CELULAR);

/** Muitos rascunhos: os três mais recentes, e os outros sob demanda, para as campanhas continuarem à mão. */
export const ListaLonga: StoryObj = list(MANY, DESKTOP);
export const ListaLongaCelular: StoryObj = list(MANY, CELULAR);

/** O servidor não listou os rascunhos: a mensagem e "Tentar de novo", sem esconder as campanhas. */
export const ListaFalhou: StoryObj = list('error', DESKTOP);
export const ListaFalhouCelular: StoryObj = list('error', CELULAR);

/** Apagar pede confirmação: um diálogo em tela larga e uma folha que sobe do pé no celular. */
const erasing = pressing('[aria-label="Apagar o rascunho de A Sombra do Vale"]');
export const Apagando: StoryObj = list(DRAFTS, DESKTOP, erasing);
export const ApagandoCelular: StoryObj = list(DRAFTS, CELULAR, erasing);

/** Uma campanha com rascunho abre nele, sem perguntar; a linha embaixo do título diz de quando é. */
export const NoEditor: StoryObj = editor({ drafts: [VALE_DRAFT] }, DESKTOP);
export const NoEditorCelular: StoryObj = editor({ drafts: [VALE_DRAFT] }, CELULAR);

/** No celular os dois botões não cabem: "Salvar" abre a folha com as duas ações explicadas. */
const saving = pressing('dv-save-actions [aria-haspopup]');
export const SalvandoCelular: StoryObj = editor({ drafts: [VALE_DRAFT] }, CELULAR, saving);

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
const withErrors = { drafts: [draft({ errors: 1 })], report: broken };
/** Com erros não dá para finalizar, mas o rascunho se salva do mesmo jeito. */
export const ComErros: StoryObj = editor(withErrors, DESKTOP);
export const ComErrosCelular: StoryObj = editor(withErrors, CELULAR);

/** O servidor não salvou o rascunho (2 segundos depois de escrever): o aviso fica até dar certo. */
const writing = filling('textarea', 'Casas de pedra em volta de um poço seco.');
export const NaoSalvou: StoryObj = editor({ draftSave: 'error' }, DESKTOP, writing);
export const NaoSalvouCelular: StoryObj = editor({ draftSave: 'error' }, CELULAR, writing);

/** Outra aba salvou o mesmo rascunho: a pessoa escolhe qual das versões fica. */
export const OutraAba: StoryObj = editor({ draftSave: 'conflict' }, DESKTOP, writing);
export const OutraAbaCelular: StoryObj = editor({ draftSave: 'conflict' }, CELULAR, writing);

/** Sem nada a salvar: a campanha está finalizada. */
export const Finalizada: StoryObj = editor({}, DESKTOP);
export const FinalizadaCelular: StoryObj = editor({}, CELULAR);
