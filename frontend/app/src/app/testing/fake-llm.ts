import type { HttpEvent } from '@angular/common/http';
import type { Observable } from 'rxjs';
import { NEVER } from 'rxjs';
import type { LlmSettingsView, LlmTestResult } from '@contract/api_responses';
import type { LlmSettingsUpdate } from '@contract/api_requests';
import { fail, reply } from './fake-http';

/**
 * A configuração do mestre de IA que o servidor de mentira devolve. `state` é o jeito de a tela não abrir: `unavailable` é
 * de fora da máquina do servidor, `down` é um servidor que não responde e `loading` é uma resposta que não chega.
 * `test` é o resultado do "Testar a conexão", ou `slow` para a conexão que nunca termina de testar.
 */
export interface FakeLlm {
  state?: 'unavailable' | 'down' | 'loading';
  view?: LlmSettingsView;
  test?: LlmTestResult | 'slow';
}

/** Sem nada guardado: a tela de configuração de um servidor que ainda não tem mestre de IA. */
export const LLM_NONE: LlmSettingsView = {
  source: 'none',
  disabled: false,
  base_url: null,
  model: null,
  timeout: null,
  key_set: false,
  description: null,
  key_in_clear: false,
};

/** Responde as rotas de configuração do LLM; `current` guarda o que a tela gravou, para ela mostrar de volta. */
export function llmRoute(
  llm: FakeLlm,
  current: { view: LlmSettingsView },
  method: string,
  url: string,
  body: unknown,
): Observable<HttpEvent<unknown>> | null {
  if (!url.startsWith('/editor/settings/llm')) {
    return null;
  }
  if (llm.state === 'loading') {
    return NEVER;
  }
  if (llm.state === 'unavailable') {
    return fail(404, 'O editor só atende a máquina do servidor.');
  }
  if (llm.state === 'down') {
    return fail(503, 'O servidor não respondeu.');
  }
  if (url === '/editor/settings/llm/test') {
    return llm.test === 'slow'
      ? NEVER
      : reply(llm.test ?? { ok: true, message: 'O modelo respondeu.' });
  }
  if (method === 'PUT') {
    const sent = body as LlmSettingsUpdate;
    current.view = {
      ...current.view,
      source: 'screen',
      base_url: sent.base_url,
      model: sent.model,
      timeout: sent.timeout ?? null,
      key_set: current.view.key_set || (sent.api_key ?? '') !== '',
    };
  } else if (method === 'DELETE') {
    current.view =
      url === '/editor/settings/llm/key' ? { ...current.view, key_set: false } : LLM_NONE;
  }
  return reply(current.view);
}
