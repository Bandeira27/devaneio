import { HttpEvent, HttpResponse, type HttpInterceptorFn } from '@angular/common/http';
import { NEVER, Observable, timer } from 'rxjs';
import { switchMap } from 'rxjs/operators';
import { accountsRoute, type FakeAccounts } from './fake-accounts';
import { rulesView } from './fixtures';
import { fail, reply } from './fake-http';
import { LLM_NONE, llmRoute, type FakeLlm } from './fake-llm';
import type {
  BookView,
  ArchivedLog,
  ArchivedTable,
  CampaignDraft,
  ConversationView,
  EditorCampaign,
  PreviewView,
  DraftSummary,
  RuleTrialView,
  SavedDraft,
  EditorTable,
  SystemInfo,
  ValidationReport,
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
  /** A vida que a prévia do personagem mostra (`null` é a vida que se sorteia ao criar). */
  maxHp?: number | null;
  /** O motivo de gravar o personagem (qualquer comando) ser recusado. */
  commandError?: string;
}

export interface FakeServer {
  tables: Record<string, FakeTable>;
  /** A mesa que não chega: `loading` fica esperando para sempre; `down` responde que o servidor não atende. */
  mode?: 'loading' | 'down';
  campaigns?: CampaignSummary[];
  /** As campanhas da pasta como o editor as lista (`writable` é falso se já há mesa), e cada uma por inteiro, pelo id. */
  editorCampaigns?: EditorCampaign[];
  fullCampaigns?: Record<string, Campaign>;
  /** Os sistemas de regras que o editor oferece e o do sistema que a campanha usa. */
  systems?: SystemInfo[];
  systemRules?: RulesView;
  /** A prévia do roteiro (`error` é o servidor que não a monta). */
  preview?: PreviewView | 'error';
  /** O que gerar a campanha com a IA responde: o rascunho, `slow` (nunca termina) ou um erro com a mensagem e o código dele. */
  generate?: CampaignDraft | 'slow' | { message: string; code?: string };
  /** A vida de um NPC no editor: a fórmula do sistema padrão (o padrão), `{ max_hp: null }` (sorteada) ou `error`. */
  npcLife?: 'formula' | 'error' | { max_hp: number | null };
  /** O que testar uma regra responde: o resultado, `slow` (nunca termina) ou `error`. */
  ruleTrial?: RuleTrialView | 'slow' | 'error';
  /** Os rascunhos de campanha guardados, com o que cada um traz; `error` é o servidor que não os lista. */
  drafts?: SavedDraft[] | 'error';
  /** Salvar um rascunho: dá certo (o padrão), falha, ou esbarra em outra aba. */
  draftSave?: 'error' | 'conflict';
  /** O que a conferência do editor responde (sem erros e sem avisos, se faltar). */
  report?: ValidationReport;
  /** As mesas de cada campanha que o servidor tem (o que só quem hospeda a máquina vê), pelo id da campanha. */
  editorTables?: Record<string, EditorTable[]>;
  /** As mesas arquivadas de cada campanha, pelo id da campanha. */
  archivedTables?: Record<string, ArchivedTable[]>;
  /** O histórico de cada mesa arquivada, pelo id da mesa. */
  histories?: Record<string, ArchivedLog>;
  /** O motivo de criar mesa ser recusado; `sign_in` é a falta de conta, que oferece o caminho para entrar. */
  createError?: string | 'sign_in';
  /** A configuração do mestre de IA, que só a máquina do servidor abre. */
  llm?: FakeLlm;
  /** As contas do servidor: quem está logado e o que a conta tem; sem isto, ninguém está logado. */
  accounts?: FakeAccounts;
  /** O editor atende este navegador? Só a máquina do servidor o tem; por padrão, não. */
  editor?: boolean | 'gone' | 'loading';
}

/** A resposta de gravar uma campanha: ela como a lista do editor a mostra. */
function saved(body: unknown): Observable<HttpEvent<unknown>> {
  const campaign = (body as { campaign: Campaign }).campaign;
  return reply<EditorCampaign>({
    id: campaign.id,
    title: campaign.title,
    writable: true,
    version: 'v1',
  });
}

/** As rotas dos rascunhos: a lista, um inteiro, salvar (com a hora de agora) e apagar. Nada fica guardado. */
function draftRoute(
  server: FakeServer,
  url: string,
  method: string,
  body: unknown,
): Observable<HttpEvent<unknown>> {
  if (server.drafts === 'error') {
    return fail(500, 'O servidor não respondeu direito.');
  }
  const drafts = server.drafts ?? [];
  const id = url.split('/')[3];
  const found = drafts.find((one) => one.draft.id === id);
  if (method === 'GET') {
    return id === undefined
      ? reply(drafts.map((one) => one.draft))
      : found
        ? reply(found)
        : fail(404, 'Esse rascunho não existe mais.', 'draft_not_found');
  }
  if (method === 'DELETE') {
    return reply({ id });
  }
  if (server.draftSave) {
    return server.draftSave === 'conflict'
      ? fail(409, 'O rascunho mudou em outra aba.', 'draft_changed')
      : fail(503, 'O servidor não respondeu.');
  }
  const { campaign, campaign_id, revision } = body as {
    campaign: Campaign;
    campaign_id?: string;
    revision?: number;
  };
  return reply<DraftSummary>({
    id: id ?? 'rascunho-novo',
    campaign_id: found?.draft.campaign_id ?? campaign_id ?? null,
    base_version: null,
    title: campaign.title,
    errors: 0,
    state: 'ready',
    revision: (revision ?? 0) + 1,
    updated_at: Date.now() / 1000,
  });
}

/** As rotas do editor que as telas da campanha leem: só existem quando o servidor atende o editor (a máquina dele). */
function editorRoute(
  server: FakeServer,
  url: string,
  method: string,
  body: unknown,
): Observable<HttpEvent<unknown>> | null {
  if (server.editor === 'gone') {
    return fail(404, 'O editor só atende a máquina do servidor.');
  }
  if (server.editor === 'loading') {
    return NEVER;
  }
  if (url === '/editor/campaigns') {
    return method === 'POST' ? saved(body) : reply(server.editorCampaigns ?? []);
  }
  if (url === '/editor/drafts' || url.startsWith('/editor/drafts/')) {
    return draftRoute(server, url, method, body);
  }
  if (url === '/editor/systems') {
    return reply(server.systems ?? [{ id: 'default', name: 'Devaneio Básico' }]);
  }
  if (url.startsWith('/editor/systems/')) {
    return reply(server.systemRules ?? rulesView());
  }
  if (url === '/editor/preview') {
    return server.preview && server.preview !== 'error'
      ? reply(server.preview)
      : fail(500, 'Não consegui montar a prévia.');
  }
  if (url === '/editor/rule-trial') {
    const trial = server.ruleTrial ?? 'error';
    return trial === 'slow'
      ? NEVER
      : trial === 'error'
        ? fail(500, 'O servidor não respondeu direito.')
        : reply(trial);
  }
  if (url === '/editor/generate') {
    const generated = server.generate;
    if (generated === 'slow') {
      return NEVER;
    }
    if (generated && 'message' in generated) {
      return fail(502, generated.message, generated.code);
    }
    return generated ? reply(generated) : fail(503, 'O mestre de IA não está configurado.');
  }
  if (url === '/editor/npc-life') {
    // A fórmula do sistema padrão (6 + FOR * 2) com o padrão de FOR do `rulesView()`; `npcLife` troca o que a vida responde.
    const { attributes } = body as { attributes: Record<string, number> };
    const life = server.npcLife ?? 'formula';
    return life === 'error'
      ? fail(422, 'A campanha tem erros.', 'campaign_invalid')
      : reply({ max_hp: life === 'formula' ? 6 + (attributes['FOR'] ?? 2) * 2 : life.max_hp });
  }
  if (url === '/editor/validate') {
    return reply(
      server.report ?? { ok: true, errors: [], findings: [], rules: [], cycles: [], actions: [] },
    );
  }
  const route = /^\/editor\/(campaigns|archived-tables)\/([^/]+)(\/[a-z-]+)?$/.exec(url);
  const id = route?.[2] ?? '';
  switch (`${route?.[1]}${route?.[3] ?? ''}`) {
    case 'campaigns':
      if (method === 'PUT') {
        return saved(body);
      }
      return server.fullCampaigns?.[id]
        ? reply(server.fullCampaigns[id])
        : fail(404, 'Não encontrei esta campanha.');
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

/**
 * O servidor do Devaneio de mentira, para as stories das telas: responde o que a tela lê (mesa, regras, campanha, fluxo
 * ao vivo, catálogo) com os dados que a story deu, e recusa o resto como um servidor sem aquela rota faria. O fluxo ao
 * vivo (`/events?wait=`) segura o pedido até o próximo momento da mesa chegar, então o que acontece "depois" acontece de verdade
 * na tela, no tempo certo, e nada chega antes disso.
 */
export function fakeBackend(server: FakeServer): HttpInterceptorFn {
  let opened = 0;
  const llmView = { view: server.llm?.view ?? LLM_NONE };
  const signed = { in: server.accounts?.state === 'signed' };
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
      const editor = editorRoute(server, url, request.method, request.body);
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
    const llm = server.llm
      ? llmRoute(server.llm, llmView, request.method, url, request.body)
      : null;
    if (llm) {
      return llm;
    }
    if (url.startsWith('/editor/')) {
      return fail(403, 'O editor só atende a máquina do servidor.');
    }
    if (url.startsWith('/accounts')) {
      return accountsRoute(server.accounts, signed, request.method, url);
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
      case '/character-preview':
        return reply({ max_hp: data.maxHp ?? null });
      case '/commands':
        return data.commandError
          ? fail(409, data.commandError)
          : fail(404, 'Esta ação não existe na mesa de mentira.');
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
