import type { HttpEvent } from '@angular/common/http';
import type { Observable } from 'rxjs';
import { NEVER } from 'rxjs';
import type {
  AccountView,
  FriendsList,
  InviteView,
  LibraryCharacterView,
  LibraryFit,
  MyTable,
  SessionView,
} from '@contract/api_responses';
import { fail, reply } from './fake-http';

/**
 * O que o servidor de mentira diz da conta de quem abre a tela. `state` é como o servidor responde a "quem sou eu?":
 * `anonymous` é sem sessão, `signed` é logado, `insecure` é sem HTTPS, `unavailable` é um servidor sem contas, `down` é
 * um servidor que não responde e `loading` é uma resposta que não chega.
 */
export interface FakeAccounts {
  state: 'anonymous' | 'signed' | 'insecure' | 'unavailable' | 'down' | 'loading';
  account?: AccountView;
  tables?: MyTable[];
  sessions?: SessionView[];
  friends?: FriendsList;
  invites?: InviteView[];
  characters?: LibraryCharacterView[];
  /** O que cada personagem da biblioteca vira numa mesa (o que coube e o que ficou de fora), pelo id dele. */
  fits?: Record<string, LibraryFit>;
  /** Recusa entrar, criar a conta e recuperar o acesso com esta mensagem (um 401 do servidor). */
  refuse?: string;
  /** Criar conta neste acesso pede convite de cadastro (de fora da máquina do servidor). */
  requiresInvite?: boolean;
  /** O código de recuperação que criar a conta devolve, e que a tela mostra uma vez. */
  recoveryCode?: string;
}

const NOBODY: AccountView = { id: 'acc-lia', handle: 'lia', display_name: 'Lia' };
const NO_FRIENDS: FriendsList = { friends: [], incoming: [], outgoing: [] };

/**
 * Responde as rotas de `/accounts` da tela de conta. `signed` lembra, entre um pedido e outro, se entrar já deu certo,
 * para as listas da conta só abrirem depois de entrar.
 */
export function accountsRoute(
  accounts: FakeAccounts | undefined,
  signed: { in: boolean },
  method: string,
  url: string,
): Observable<HttpEvent<unknown>> {
  const state = accounts?.state ?? 'anonymous';
  const account = accounts?.account ?? NOBODY;
  if (url === '/accounts/me' && method === 'GET') {
    switch (state) {
      case 'loading':
        return NEVER;
      case 'down':
        return fail(503, 'O servidor não respondeu.');
      case 'unavailable':
        return fail(404, 'Este servidor não tem contas.');
      case 'insecure':
        return fail(403, 'Contas só em HTTPS.', 'https_required');
      default:
        return signed.in ? reply(account) : fail(401, 'Sem sessão.');
    }
  }
  if (url === '/accounts/signup-policy' && method === 'GET') {
    return reply({ requires_invite: accounts?.requiresInvite ?? false });
  }
  if (method === 'POST' && ['/accounts', '/accounts/login', '/accounts/recover'].includes(url)) {
    if (accounts?.refuse) {
      return fail(401, accounts.refuse);
    }
    signed.in = true;
    return reply({
      account,
      recovery_code: url === '/accounts/login' ? null : (accounts?.recoveryCode ?? null),
    });
  }
  if (!signed.in) {
    return fail(401, 'Sem sessão.');
  }
  const fit = /^\/accounts\/me\/characters\/([^/]+)\/fit$/.exec(url)?.[1];
  if (fit !== undefined && method === 'POST') {
    const fitted = accounts?.fits?.[fit];
    return fitted ? reply(fitted) : fail(404, 'Este personagem não está na sua biblioteca.');
  }
  switch (url) {
    case '/accounts/me/tables':
      return reply(accounts?.tables ?? []);
    case '/accounts/me/sessions':
      return reply(accounts?.sessions ?? []);
    case '/accounts/me/friends':
      return reply(accounts?.friends ?? NO_FRIENDS);
    case '/accounts/me/invites':
      return reply(accounts?.invites ?? []);
    case '/accounts/me/characters':
      return reply(accounts?.characters ?? []);
    default:
      return fail(404, 'Não encontrei isto neste servidor.');
  }
}
