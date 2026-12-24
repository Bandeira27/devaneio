import type { Meta, StoryObj } from '@storybook/angular-vite';
import {
  CELULAR,
  DESKTOP,
  filling,
  inOrder,
  pressing,
  screen,
  tapping,
} from '../../../testing/screen';
import {
  DRAFT,
  PREVIEW,
  REPORT_CYCLE,
  REPORT_PROBLEMS,
  REPORT_RULES,
  RULES_CAMPAIGN,
  editorServer,
} from '../../../testing/demo-editor';
import { LLM_NONE, type FakeLlm } from '../../../testing/fake-llm';

const meta: Meta = { title: 'Telas/Editor/Regras e prévia' };
export default meta;

const BASE = '/c/sombra-do-vale/roteiro';
const BLANK = '/c/nova/roteiro';
const server = editorServer({
  fullCampaigns: { 'sombra-do-vale': RULES_CAMPAIGN },
  report: REPORT_RULES,
  preview: PREVIEW,
});

/** A página dos recursos: para que servem e o que vem do sistema (cada um tem a sua página). */
export const Recursos: StoryObj = screen(
  server,
  { url: `${BASE}/recursos` },
  'dv-group-page',
  DESKTOP,
);
export const RecursosCelular: StoryObj = screen(
  server,
  { url: `${BASE}/recursos` },
  'dv-group-page',
  CELULAR,
);

/** A mesma seção numa campanha nova: nenhum recurso ainda. */
export const RecursosVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/recursos` },
  'dv-group-page',
  DESKTOP,
);
export const RecursosVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/recursos` },
  'dv-group-page',
  CELULAR,
);

/** A ficha do personagem: os campos do autor (texto, escolha, nota) e o kit inicial. */
export const Ficha: StoryObj = screen(
  server,
  { url: `${BASE}/ficha` },
  'dv-sheet-section',
  DESKTOP,
);
export const FichaCelular: StoryObj = screen(
  server,
  { url: `${BASE}/ficha` },
  'dv-sheet-section',
  CELULAR,
);

export const FichaVazia: StoryObj = screen(
  server,
  { url: `${BLANK}/ficha` },
  'dv-sheet-section',
  DESKTOP,
);
export const FichaVaziaCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/ficha` },
  'dv-sheet-section',
  CELULAR,
);

/** As regras "quando… então…" escritas em frase, de cima para baixo, com subir e descer. */
export const Regras: StoryObj = screen(
  server,
  { url: `${BASE}/regras` },
  '#regras-titulo',
  DESKTOP,
);
export const RegrasCelular: StoryObj = screen(
  server,
  { url: `${BASE}/regras` },
  '#regras-titulo',
  CELULAR,
);

export const RegrasVazio: StoryObj = screen(
  server,
  { url: `${BLANK}/regras` },
  '#regras-titulo',
  DESKTOP,
);
export const RegrasVazioCelular: StoryObj = screen(
  server,
  { url: `${BLANK}/regras` },
  '#regras-titulo',
  CELULAR,
);

const cycle = editorServer({
  fullCampaigns: { 'sombra-do-vale': RULES_CAMPAIGN },
  report: REPORT_CYCLE,
});
/** Duas regras se puxando em roda: o erro que impede de gravar, com o link para a regra. */
export const RegrasComCiclo: StoryObj = screen(
  cycle,
  { url: `${BASE}/regras` },
  '#regras-titulo',
  DESKTOP,
);
export const RegrasComCicloCelular: StoryObj = screen(
  cycle,
  { url: `${BASE}/regras` },
  '#regras-titulo',
  CELULAR,
);

/** A primeira regra aberta: o gatilho (quando), as condições e os efeitos (então). */
export const RegraAberta: StoryObj = screen(
  server,
  { url: `${BASE}/regras/0` },
  'dv-rule-form',
  DESKTOP,
);
export const RegraAbertaCelular: StoryObj = screen(
  server,
  { url: `${BASE}/regras/0` },
  'dv-rule-form',
  CELULAR,
);

/** A segunda regra: um gatilho de dano, uma condição de NPC caído e o efeito de revelar um fato. */
export const RegraComCondicao: StoryObj = screen(
  server,
  { url: `${BASE}/regras/1` },
  'dv-rule-form',
  DESKTOP,
);
export const RegraComCondicaoCelular: StoryObj = screen(
  server,
  { url: `${BASE}/regras/1` },
  'dv-rule-form',
  CELULAR,
);

/** A prévia: o que o jogador vê, as regras em frase e o que o mestre de IA e o copiloto recebem. */
export const Previa: StoryObj = screen(
  server,
  { url: `${BASE}/previa` },
  '#previa-titulo',
  DESKTOP,
);
export const PreviaCelular: StoryObj = screen(
  server,
  { url: `${BASE}/previa` },
  '#previa-titulo',
  CELULAR,
);

const brokenPreview = editorServer({
  fullCampaigns: { 'sombra-do-vale': RULES_CAMPAIGN },
  report: REPORT_RULES,
  preview: 'error',
});
/** O servidor não montou a prévia: o erro e o botão para tentar de novo. */
export const PreviaComErro: StoryObj = screen(
  brokenPreview,
  { url: `${BASE}/previa` },
  '#previa-titulo',
  DESKTOP,
);
export const PreviaComErroCelular: StoryObj = screen(
  brokenPreview,
  { url: `${BASE}/previa` },
  '#previa-titulo',
  CELULAR,
);

const problems = editorServer({
  fullCampaigns: { 'sombra-do-vale': RULES_CAMPAIGN },
  report: REPORT_PROBLEMS,
});
/** A campanha tem erros que impedem de gravar: a prévia espera eles serem corrigidos. */
export const PreviaComProblemas: StoryObj = screen(
  problems,
  { url: `${BASE}/previa` },
  '#previa-titulo',
  DESKTOP,
);
export const PreviaComProblemasCelular: StoryObj = screen(
  problems,
  { url: `${BASE}/previa` },
  '#previa-titulo',
  CELULAR,
);

// Gerar a campanha com a IA (o convite de "Começar de um texto", numa campanha nova)
const withAi: FakeLlm = {
  view: {
    ...LLM_NONE,
    source: 'screen',
    base_url: 'http://localhost:11434/v1',
    model: 'modelo-local',
    timeout: 90,
    description: 'modelo-local em localhost',
  },
};
const generating = (generate: Parameters<typeof editorServer>[0] = {}) =>
  editorServer(generate, withAi);
const NEW = { url: BLANK };
const open = pressing('[data-draft-start]');
const idea = inOrder(
  open,
  filling(
    'textarea',
    'Um culto antigo desperta sob um vale esquecido, e o grupo chega com a névoa.',
  ),
);

/** O texto aberto: a caixa para colar a história ou a ideia, e o aviso de que nada é gravado agora. */
export const GerarTexto: StoryObj = screen(generating(), NEW, '.editor', DESKTOP, open);
export const GerarTextoCelular: StoryObj = screen(generating(), NEW, '.editor', CELULAR, open);

/** Gerando: a IA monta o rascunho, o aviso de que pode levar um minuto e o botão de cancelar. */
export const Gerando: StoryObj = screen(
  generating({ generate: 'slow' }),
  NEW,
  '.editor',
  DESKTOP,
  inOrder(idea, tapping('Gerar rascunho')),
);
export const GerandoCelular: StoryObj = screen(
  generating({ generate: 'slow' }),
  NEW,
  '.editor',
  CELULAR,
  inOrder(idea, tapping('Gerar rascunho')),
);

const invalid = generating({
  generate: { message: 'A campanha gerada tinha conexões que não existem.', code: 'draft_invalid' },
});
/** A IA devolveu uma campanha com problemas: nada abre no roteiro e o texto continua ali. */
export const RascunhoInvalido: StoryObj = screen(
  invalid,
  NEW,
  '.editor',
  DESKTOP,
  inOrder(idea, tapping('Gerar rascunho')),
);
export const RascunhoInvalidoCelular: StoryObj = screen(
  invalid,
  NEW,
  '.editor',
  CELULAR,
  inOrder(idea, tapping('Gerar rascunho')),
);

const drafted = generating({ generate: DRAFT });
/** O rascunho gerado aberto no roteiro: o resumo do que veio e o aviso de que nada foi gravado ainda. */
export const RascunhoGerado: StoryObj = screen(
  drafted,
  NEW,
  '.editor',
  DESKTOP,
  inOrder(idea, tapping('Gerar rascunho')),
);
export const RascunhoGeradoCelular: StoryObj = screen(
  drafted,
  NEW,
  '.editor',
  CELULAR,
  inOrder(idea, tapping('Gerar rascunho')),
);
