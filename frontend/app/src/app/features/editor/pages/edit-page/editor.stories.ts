import type { Meta, StoryObj } from '@storybook/angular-vite';
import { CELULAR, DESKTOP, screen } from '../../../../testing/screen';
import { LLM_NONE } from '../../../../testing/fake-llm';
import { REPORT_PROBLEMS, editorServer } from '../../../../testing/demo-editor';
import type { FakeLlm } from '../../../../testing/fake-llm';

const meta: Meta = { title: 'Telas/Editor/Página' };
export default meta;

const OPEN = { url: '/c/sombra-do-vale/roteiro' };
const NEW = { url: '/c/nova/roteiro' };
const READY = '.editor';

const open = editorServer();
/** A campanha aberta para editar: o título, a visão geral e o botão de gravar sem nada alterado. */
export const Aberta: StoryObj = screen(open, OPEN, READY, DESKTOP);
export const AbertaCelular: StoryObj = screen(open, OPEN, READY, CELULAR);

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
/** Campanha nova com o mestre de IA configurado: o convite para gerar o rascunho a partir de um texto. */
export const NovaComIA: StoryObj = screen(editorServer({}, withAi), NEW, READY, DESKTOP);
export const NovaComIACelular: StoryObj = screen(editorServer({}, withAi), NEW, READY, CELULAR);

/** Campanha nova sem mestre de IA: o texto explica e leva à configuração, e o roteiro se monta à mão. */
export const NovaSemIA: StoryObj = screen(open, NEW, READY, DESKTOP);
export const NovaSemIACelular: StoryObj = screen(open, NEW, READY, CELULAR);

const locked = editorServer({
  editorCampaigns: [
    { id: 'sombra-do-vale', title: 'A Sombra do Vale', writable: false, version: 'v1' },
  ],
});
/** A campanha já tem mesa: só leitura, com "Editar uma cópia" e o caminho para as mesas. */
export const SoLeitura: StoryObj = screen(locked, OPEN, READY, DESKTOP);
export const SoLeituraCelular: StoryObj = screen(locked, OPEN, READY, CELULAR);

const problems = editorServer({ report: REPORT_PROBLEMS });
/** A conferência achou um erro que impede de gravar e dois avisos de autoria, com o link para o item. */
export const ComProblemas: StoryObj = screen(problems, OPEN, READY, DESKTOP);
export const ComProblemasCelular: StoryObj = screen(problems, OPEN, READY, CELULAR);

const loading = editorServer({ editor: 'loading' });
/** Abrindo a campanha: a chave de abertura até o servidor responder. */
export const Abrindo: StoryObj = screen(loading, OPEN, 'main', DESKTOP);
export const AbrindoCelular: StoryObj = screen(loading, OPEN, 'main', CELULAR);

const gone = editorServer({ editor: 'gone' });
/** De fora do computador do servidor: o editor não abre, e o caminho é voltar às campanhas. */
export const Indisponivel: StoryObj = screen(gone, NEW, 'dv-state', DESKTOP);
export const IndisponivelCelular: StoryObj = screen(gone, NEW, 'dv-state', CELULAR);

const missing = editorServer({ fullCampaigns: {} });
/** O servidor não achou a campanha: o erro dele e o botão para tentar de novo. */
export const ErroAoAbrir: StoryObj = screen(missing, OPEN, 'dv-state', DESKTOP);
export const ErroAoAbrirCelular: StoryObj = screen(missing, OPEN, 'dv-state', CELULAR);
