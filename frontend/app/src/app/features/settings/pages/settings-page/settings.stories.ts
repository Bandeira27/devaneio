import type { Meta, StoryObj } from '@storybook/angular-vite';
import {
  CELULAR,
  DESKTOP,
  filling,
  inOrder,
  pressing,
  screen,
  tapping,
} from '../../../../testing/screen';
import { catalogServer } from '../../../../testing/demo';
import { LLM_NONE, type FakeLlm } from '../../../../testing/fake-llm';

const meta: Meta = { title: 'Telas/Configuração/Mestre de IA' };
export default meta;

const URL = { url: '/configuracao' };
const FORM = 'form, .settings .dv-card';
const server = (llm: FakeLlm) => ({ ...catalogServer(), llm });

const empty = server({ view: LLM_NONE });
/** Nada configurado: o formulário vazio e a explicação de para onde vão os dados. */
export const SemConfiguracao: StoryObj = screen(empty, URL, FORM, DESKTOP);
export const SemConfiguracaoCelular: StoryObj = screen(empty, URL, FORM, CELULAR);

const configured = server({
  view: {
    source: 'screen',
    disabled: false,
    base_url: 'http://localhost:11434/v1',
    model: 'nemotron-3.5-lightning-30b-a3b',
    timeout: 90,
    key_set: true,
    description: 'nemotron-3.5-lightning-30b-a3b em localhost',
    key_in_clear: false,
  },
});
/** Configurado pela tela, com chave guardada: os campos preenchidos e os botões de remover. */
export const Configurado: StoryObj = screen(configured, URL, FORM, DESKTOP);
export const ConfiguradoCelular: StoryObj = screen(configured, URL, FORM, CELULAR);

const environment = server({
  view: {
    source: 'environment',
    disabled: false,
    base_url: null,
    model: null,
    timeout: null,
    key_set: false,
    description: 'um modelo definido pelo ambiente do servidor',
    key_in_clear: false,
  },
});
/** Quem hospeda já definiu o LLM por variável de ambiente: a tela avisa e deixa configurar por cima. */
export const PeloAmbiente: StoryObj = screen(environment, URL, FORM, DESKTOP);
export const PeloAmbienteCelular: StoryObj = screen(environment, URL, FORM, CELULAR);

const inClear = server({
  view: {
    source: 'screen',
    disabled: false,
    base_url: 'http://llm.example.com/v1',
    model: 'nemotron-3.5-lightning-30b-a3b',
    timeout: 120,
    key_set: true,
    description: 'nemotron-3.5-lightning-30b-a3b em llm.example.com',
    key_in_clear: true,
  },
});
/** A chave iria por http:// para outro computador: a tela avisa que ela viaja sem criptografia. */
export const ChaveSemCriptografia: StoryObj = screen(inClear, URL, FORM, DESKTOP);
export const ChaveSemCriptografiaCelular: StoryObj = screen(inClear, URL, FORM, CELULAR);

const disabled = server({ view: { ...LLM_NONE, disabled: true } });
/** O servidor foi iniciado com o LLM desligado: o aviso diz que nada aqui vale até religar. */
export const Desligado: StoryObj = screen(disabled, URL, FORM, DESKTOP);
export const DesligadoCelular: StoryObj = screen(disabled, URL, FORM, CELULAR);

const remote = inOrder(
  filling('input[type="url"], input[inputmode="url"]', 'https://api.exemplo.com/v1'),
);
/** Um endereço fora deste computador: o aviso de que o texto das mesas sai dele. */
export const EnderecoRemoto: StoryObj = screen(empty, URL, FORM, DESKTOP, remote);
export const EnderecoRemotoCelular: StoryObj = screen(empty, URL, FORM, CELULAR, remote);

/** Guardar com os campos vazios: cada campo diz o que falta. */
export const CamposVazios: StoryObj = screen(
  empty,
  URL,
  FORM,
  DESKTOP,
  pressing('button[type="submit"]'),
);
export const CamposVaziosCelular: StoryObj = screen(
  empty,
  URL,
  FORM,
  CELULAR,
  pressing('button[type="submit"]'),
);

const failing = server({
  view: configured.llm.view,
  test: { ok: false, message: 'o servidor de LLM não respondeu a tempo.' },
});
/** A configuração foi guardada, mas o teste da conexão falhou: a frase do servidor, sem esconder que guardou. */
export const TesteFalhou: StoryObj = screen(
  failing,
  URL,
  FORM,
  DESKTOP,
  tapping('Salvar e testar'),
);
export const TesteFalhouCelular: StoryObj = screen(
  failing,
  URL,
  FORM,
  CELULAR,
  tapping('Salvar e testar'),
);

const slow = server({ view: configured.llm.view, test: 'slow' });
/** Testando a conexão: o aviso de que pode levar até o tempo limite, e os botões esperando. */
export const Testando: StoryObj = screen(slow, URL, FORM, DESKTOP, tapping('Salvar e testar'));
export const TestandoCelular: StoryObj = screen(
  slow,
  URL,
  FORM,
  CELULAR,
  tapping('Salvar e testar'),
);

const loading = server({ state: 'loading' });
/** Lendo a configuração: o servidor ainda não respondeu. */
export const Lendo: StoryObj = screen(loading, URL, '.dv-lede', DESKTOP);
export const LendoCelular: StoryObj = screen(loading, URL, '.dv-lede', CELULAR);

const unavailable = server({ state: 'unavailable' });
/** De fora do computador do servidor: a configuração não abre, e o caminho é voltar ao início. */
export const Indisponivel: StoryObj = screen(unavailable, URL, 'dv-state', DESKTOP);
export const IndisponivelCelular: StoryObj = screen(unavailable, URL, 'dv-state', CELULAR);

const down = server({ state: 'down' });
/** O servidor não respondeu: o erro e o botão para tentar de novo. */
export const Falhou: StoryObj = screen(down, URL, 'dv-state', DESKTOP);
export const FalhouCelular: StoryObj = screen(down, URL, 'dv-state', CELULAR);
