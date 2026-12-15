import {
  HttpErrorResponse,
  HttpEvent,
  HttpResponse,
  type HttpInterceptorFn,
} from '@angular/common/http';
import { NEVER, Observable, of, throwError, timer } from 'rxjs';
import { delay, switchMap } from 'rxjs/operators';
import type {
  BookView,
  ArchivedLog,
  ArchivedTable,
  ConversationView,
  EditorTable,
  InvitePreview,
  TableJoined,
  Campaign,
  CampaignSummary,
  CampaignView,
  EventsView,
  RulesView,
  TableView,
} from '@contract/api_responses';

/** Um momento da mesa depois de aberta: chega pelo fluxo ao vivo, como se o servidor o tivesse mandado. */
export interface FakeMoment {
  /** Quando chega, em ms depois de a mesa abrir (o primeiro pedido). */
  at: number;
  /** O que o fluxo ao vivo entrega: texto novo do feed, do mestre ou do chat. */
  events?: EventsView;
  /** O fluxo ao vivo cai (a rede some): a tela mostra a mesa sem conexão e fica assim. */
  drop?: boolean;
  /** A mesa depois do momento: a próxima leitura da foto já a traz (turno, vida, quem agiu). */
  table?: TableView;
}

/** Tudo o que o servidor de mentira sabe de uma mesa. */
export interface FakeTable {
  table: TableView;
  rules: RulesView;
  campaign: CampaignView | Campaign;
  /** O histórico que vem na abertura da mesa. */
  events: EventsView;
  /** O que acontece depois, na ordem. */
  moments?: FakeMoment[];
  book?: BookView;
  /** A conversa do grupo com cada NPC (os tópicos abertos e o histórico), pelo id do NPC. */
  conversations?: Record<string, ConversationView>;
  /** A prévia do convite: o nome da mesa, ou `'invalid'` para o convite recusado (vencido ou errado). */
  preview?: InvitePreview | 'invalid';
  /** O motivo de a entrada ser recusada (mesa cheia, nome em uso); sem ele, entrar dá certo. */
  joinError?: string;
}

export interface FakeServer {
  tables: Record<string, FakeTable>;
  /** A mesa que não chega: `loading` fica esperando para sempre; `down` responde que o servidor não atende. */
  mode?: 'loading' | 'down';
  campaigns?: CampaignSummary[];
  /** As mesas de cada campanha que o servidor tem (o que só quem hospeda a máquina vê), pelo id da campanha. */
  editorTables?: Record<string, EditorTable[]>;
  /** As mesas arquivadas de cada campanha, pelo id da campanha. */
  archivedTables?: Record<string, ArchivedTable[]>;
  /** O histórico de cada mesa arquivada, pelo id da mesa. */
  histories?: Record<string, ArchivedLog>;
  /** O motivo de criar mesa ser recusado; `sign_in` é a falta de conta, que oferece o caminho para entrar. */
  createError?: string | 'sign_in';
  /** O editor atende este navegador? Só a máquina do servidor o tem; por padrão, não. */
  editor?: boolean;
}

function fail(status: number, detail: string, code = 'fake'): Observable<never> {
  return throwError(
    () =>
      new HttpErrorResponse({
        status,
        statusText: detail,
        error: { error: { code, message: detail } },
      }),
  );
}

/** As rotas do editor que as telas da campanha leem: só existem quando o servidor atende o editor (a máquina dele). */
function editorRoute(server: FakeServer, url: string): Observable<HttpEvent<unknown>> | null {
  if (url === '/editor/campaigns') {
    return reply([]);
  }
  const route = /^\/editor\/(campaigns|archived-tables)\/([^/]+)(\/[a-z-]+)?$/.exec(url);
  const id = route?.[2] ?? '';
  switch (`${route?.[1]}${route?.[3] ?? ''}`) {
    case 'campaigns/tables':
      return reply(server.editorTables?.[id] ?? []);
    case 'campaigns/archived-tables':
      return reply(server.archivedTables?.[id] ?? []);
    case 'archived-tables/log': {
      const log = server.histories?.[id];
      return log ? reply(log) : fail(404, 'Sem histórico guardado desta mesa.');
    }
    default:
      return null;
  }
}

/** Uma resposta que só sai depois de `ms` (zero é já), como a rede. */
function reply<T>(body: T, ms = 0): Observable<HttpResponse<T>> {
  const response = of(new HttpResponse({ status: 200, body }));
  return ms > 0 ? response.pipe(delay(ms)) : response;
}

/**
 * O servidor do Devaneio de mentira, para as stories das telas: responde o que a tela lê (mesa, regras, campanha, fluxo
 * ao vivo, catálogo) com os dados que a story deu, e recusa o resto como um servidor sem aquela rota faria. O fluxo ao
 * vivo (`/events?wait=`) segura o pedido até o próximo momento da mesa chegar, então o que acontece "depois" acontece de verdade
 * na tela, no tempo certo, e nada chega antes disso.
 */
export function fakeBackend(server: FakeServer): HttpInterceptorFn {
  let opened = 0;
  const cursor = { next: 0 };
  return (request) => {
    const url = request.url;
    const now = performance.now();
    if (url === '/campaigns') {
      if (server.mode === 'loading') {
        return NEVER;
      }
      return server.mode === 'down'
        ? fail(503, 'O servidor não respondeu.')
        : reply(server.campaigns ?? []);
    }
    if (server.editor) {
      const editor = editorRoute(server, url);
      if (editor) {
        return editor;
      }
    }
    if (url === '/tables' && request.method === 'POST') {
      if (server.createError === 'sign_in') {
        return fail(401, 'Entre numa conta para criar mesas neste servidor.', 'sign_in_required');
      }
      return server.createError ? fail(409, server.createError) : fail(404, 'Sem mesa para criar.');
    }
    if (url.startsWith('/editor/')) {
      return fail(403, 'O editor só atende a máquina do servidor.');
    }
    if (url.startsWith('/accounts/')) {
      return fail(401, 'Sem sessão.');
    }
    const match = /^\/tables\/([^/]+)(\/.+)?$/.exec(url);
    const data = server.tables[match?.[1] ?? ''];
    if (!match || !data) {
      return fail(404, 'Não encontrei isto neste servidor.');
    }
    if (server.mode === 'loading') {
      return NEVER;
    }
    if (server.mode === 'down') {
      return fail(503, 'O servidor não respondeu.');
    }
    if (opened === 0) {
      opened = now;
    }
    const elapsed = now - opened;
    const arrived = (data.moments ?? []).filter((moment: FakeMoment) => moment.at <= elapsed);
    switch (match[2]) {
      case undefined:
        return reply(
          arrived.filter((moment: FakeMoment) => moment.table).at(-1)?.table ?? data.table,
        );
      case '/preview':
        return data.preview === 'invalid'
          ? fail(401, 'Este convite não vale mais.')
          : reply(data.preview ?? { title: data.table.campaign.title });
      case '/players':
        return data.joinError
          ? fail(409, data.joinError)
          : reply<TableJoined>({ player_id: 'p9', token: 'token-de-mentira', table: data.table });
      case '/rules':
        return reply(data.rules);
      case '/campaign':
        return reply(data.campaign);
      case '/book':
        return data.book ? reply(data.book) : fail(404, 'Sem Livro nesta mesa.');
      case '/events':
        return events(data, cursor, request.params.get('wait'), elapsed);
      default: {
        const npc = /^\/npcs\/([^/]+)\/conversation$/.exec(match[2] ?? '')?.[1];
        const talk = npc === undefined ? undefined : data.conversations?.[npc];
        return talk ? reply(talk) : fail(404, 'Esta ação não existe na mesa de mentira.');
      }
    }
  };
}

/**
 * A abertura devolve o histórico; depois, cada pedido do fluxo ao vivo espera o próximo momento que mexe nele (texto novo
 * ou queda) e o entrega, na ordem. Sem mais momentos, o pedido fica preso, como o de um servidor quieto.
 */
function events(
  data: FakeTable,
  cursor: { next: number },
  wait: string | null,
  elapsed: number,
): Observable<HttpResponse<EventsView>> {
  const moments = (data.moments ?? []).filter((moment: FakeMoment) => moment.events || moment.drop);
  if (wait === '0' || wait === null) {
    return reply(data.events);
  }
  const next = moments[cursor.next];
  if (!next) {
    return NEVER;
  }
  cursor.next++;
  return timer(Math.max(0, next.at - elapsed)).pipe(
    switchMap(() => (next.drop ? fail(503, 'Sem conexão.') : reply(next.events as EventsView))),
  );
}
