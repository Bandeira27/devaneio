import { TestBed } from '@angular/core/testing';
import type {
  AboutItem,
  AuthoringFinding,
  Campaign,
  EditorTable,
  LlmSettingsView,
  RulesView,
  SavedDraft,
  ValidationIssue,
  ValidationReport,
} from '@contract/api_responses';
import { rulesView } from '../../testing/fixtures';
import { setup } from '../../testing/setup';
import { VALIDATE_DELAY } from './editor.store';

/** O ajudante dos specs do roteiro: abre o editor de uma campanha respondendo às cargas como o servidor. */

/** Um erro do servidor como o app o recebe; o que não se diz é erro geral, sem regras e com a frase inteira de detalhe. */
export function issue(
  path: string,
  message: string,
  over: Partial<Pick<ValidationIssue, 'kind' | 'rules' | 'detail' | 'about'>> = {},
): ValidationIssue {
  return { path, message, kind: 'general', rules: [], detail: message, about: [], ...over };
}

/** Um achado de autoria como o app o recebe; `about` diz de quais itens ele fala. */
export function finding(
  level: AuthoringFinding['level'],
  text: string,
  about: AboutItem[] = [],
): AuthoringFinding {
  return { level, text, about };
}

/** O LLM como a tela de configuração o recebe: sem nada configurado, ou apontando para um servidor local. */
export const LLM_OFF: LlmSettingsView = {
  source: 'none',
  disabled: false,
  base_url: null,
  model: null,
  timeout: null,
  key_set: false,
  description: null,
  key_in_clear: false,
};
export const LLM_ON: LlmSettingsView = {
  source: 'screen',
  disabled: false,
  base_url: 'http://localhost:11434/v1',
  model: 'modelo-local',
  timeout: 90,
  key_set: false,
  description: 'modelo-local em http://localhost:11434/v1',
  key_in_clear: false,
};

export const OK: ValidationReport = {
  rules: [],
  cycles: [],
  actions: [],
  ok: true,
  errors: [],
  findings: [],
};
export const SYSTEMS = [{ id: 'default', name: 'Devaneio Básico' }];
export const LIST = [
  { id: 'c', title: 'C', writable: true, version: 'v1' },
  { id: 'com-mesa', title: 'Com mesa', writable: false, version: 'v1' },
];
/** As campanhas do servidor, como o quadro da campanha as lê (o editor tem as suas, em `LIST`). */
export const CAMPAIGNS = LIST.map(({ id, title }) => ({ id, title, premise: 'Uma premissa.' }));
export const sleep = () => new Promise((resolve) => setTimeout(resolve, 5));

/** Abre o editor e responde às cargas, uma de cada vez, como o servidor faria. */
export async function open(
  url: string,
  options: {
    campaign?: Campaign;
    /** Os rascunhos no servidor (nenhum, se faltar). */
    drafts?: SavedDraft[];
    list?: typeof LIST;
    report?: ValidationReport | 'fail';
    tables?: EditorTable[];
    /** O sistema que o servidor devolve (o padrão é `rulesView()`). */
    rules?: RulesView;
    /** A configuração do LLM que o servidor devolve (só pedida numa campanha nova em branco); o padrão é sem LLM. */
    llm?: LlmSettingsView | 'fail';
  } = {},
) {
  TestBed.overrideProvider(VALIDATE_DELAY, { useValue: 0 });
  const app = await setup(url);
  const { http, settle } = app;
  // O quadro da campanha pergunta primeiro quais são as campanhas e se o editor está ligado...
  http.expectOne('/campaigns').flush(CAMPAIGNS);
  http.expectOne('/editor/campaigns').flush(options.list ?? LIST);
  await settle();
  // ... e só então abre o roteiro, que carrega os sistemas e as campanhas do editor.
  http.expectOne('/editor/systems').flush(SYSTEMS);
  http.expectOne('/editor/campaigns').flush(options.list ?? LIST);
  await settle();
  // Uma campanha que se pode finalizar abre no rascunho dela, se há um.
  for (const request of http.match('/editor/drafts')) {
    request.flush(options.drafts?.map((one) => one.draft) ?? []);
  }
  await settle();
  for (const request of http.match((r) => r.url.startsWith('/editor/drafts/'))) {
    request.flush(options.drafts?.find((one) => request.request.url.endsWith(one.draft.id)) ?? {});
  }
  await settle();
  if (options.campaign !== undefined) {
    http.expectOne(`/editor/campaigns/${options.campaign.id}`).flush(options.campaign);
    await settle();
  }
  http.expectOne((r) => r.url.startsWith('/editor/systems/')).flush(options.rules ?? rulesView());
  await settle();
  // Uma campanha nova em branco pergunta se há mestre de IA para oferecer "Começar de um texto".
  for (const request of http.match('/editor/settings/llm')) {
    if (options.llm === 'fail') {
      request.flush(
        { error: { code: 'internal', message: 'erro interno' } },
        { status: 500, statusText: 'x' },
      );
    } else {
      request.flush(options.llm ?? LLM_OFF);
    }
  }
  await settle();
  // Campanha travada por mesa: o roteiro pergunta ao servidor quais mesas a travam.
  for (const request of http.match((r) => r.url.endsWith('/tables'))) {
    request.flush(options.tables ?? []);
  }
  await settle();
  const validations: Campaign[] = [];
  const answer = async (report: ValidationReport | 'fail' = options.report ?? OK) => {
    await sleep();
    for (const request of http.match('/editor/validate').filter((r) => !r.cancelled)) {
      validations.push((request.request.body as { campaign: Campaign }).campaign);
      if (report === 'fail') {
        request.flush(
          { error: { code: 'internal', message: 'erro interno' } },
          { status: 500, statusText: 'x' },
        );
      } else {
        request.flush(report);
      }
    }
    await settle();
  };
  await answer();
  const text = () => app.root().textContent ?? '';
  const button = (label: string) =>
    Array.from(app.root().querySelectorAll<HTMLButtonElement>('button')).find((b) =>
      b.textContent?.includes(label),
    );
  return { ...app, answer, validations, text, button };
}
