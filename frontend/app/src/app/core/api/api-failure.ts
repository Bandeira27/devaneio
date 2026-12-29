import { HttpErrorResponse } from '@angular/common/http';

/**
 * Falha da API como o cliente a enxerga: `code` é o código estável do servidor (`stale_revision`,
 * `copilot_busy`...) e `message` já vem em português. Falha de rede (status 0) vira o código `network`.
 */
export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiFailure';
  }

  /** Vale tentar de novo depois: rede fora, tempo esgotado, limite de ritmo ou erro do servidor. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }

  static from(response: HttpErrorResponse): ApiFailure {
    if (response.status === 0) {
      return new ApiFailure(0, 'network', 'Sem conexão com o servidor.');
    }
    const body: unknown = response.error;
    if (typeof body === 'object' && body !== null && 'error' in body) {
      const error: unknown = body.error;
      if (typeof error === 'object' && error !== null && 'code' in error && 'message' in error) {
        const { code, message } = error;
        if (typeof code === 'string' && typeof message === 'string') {
          return new ApiFailure(response.status, code, message);
        }
      }
    }
    return new ApiFailure(response.status, 'unknown', 'O servidor respondeu algo inesperado.');
  }
}

/**
 * Mensagem humana por código de erro do servidor: o que aconteceu e, quando há, o que fazer. Os códigos são estáveis;
 * a mensagem do servidor é técnica (minúscula, sem ponto, com ids) e só serve de reserva.
 */
const FRIENDLY: Readonly<Record<string, string>> = {
  network: 'Sem conexão com o servidor. Confira a rede e tente de novo.',
  invalid_invite: 'Esse convite não vale: confira o código ou peça um novo a quem convidou.',
  unauthorized: 'Sua sessão nesta mesa expirou. Volte ao início e entre de novo pelo convite.',
  table_not_found: 'Essa mesa não existe mais no servidor.',
  already_acted: 'Você já agiu neste turno. Espere o grupo.',
  character_limit: 'Você já tem o máximo de personagens nesta mesa.',
  game_over: 'A partida terminou: não dá mais para agir.',
  not_started: 'A partida ainda não começou. Espere o anfitrião iniciar.',
  paused: 'A partida está pausada pelo anfitrião.',
  ended: 'A partida foi encerrada.',
  table_ended: 'Essa partida já foi encerrada: não dá mais para entrar.',
  no_characters: 'Crie ao menos um personagem antes de iniciar.',
  invalid_transition: 'Isso não dá para fazer na fase em que a partida está.',
  table_full: 'A mesa está cheia.',
  sign_in_required: 'Para criar uma mesa neste servidor, entre numa conta.',
  account_table_limit:
    'Você já hospeda o máximo de mesas desta conta. Encerre ou arquive uma para criar outra.',
  table_limit:
    'O servidor já tem o máximo de mesas. Arquive ou apague outra mesa, ou tente mais tarde.',
  stale_revision: 'A mesa mudou enquanto você agia. Tente de novo.',
  no_character: 'Você ainda não tem personagem nesta mesa. Crie um para agir.',
  say_rate_limited: 'Calma: espere um instante antes de falar de novo.',
  say_busy: 'O mestre ainda está respondendo. Espere um instante.',
  copilot_busy: 'O copiloto ainda está respondendo. Espere um instante.',
  copilot_rate_limited: 'O copiloto precisa de um instante antes da próxima pergunta.',
  llm_budget_exhausted:
    'O mestre já atendeu o máximo de pedidos de hoje. O jogo segue pelos comandos, e ele volta amanhã.',
  llm_unavailable: 'O mestre de IA não respondeu. Tente de novo.',
  context_too_large: 'A campanha é grande demais para o copiloto responder.',
  campaign_not_found: 'Essa campanha não está mais no servidor. Escolha outra.',
  draft_busy: 'Já tem uma campanha sendo gerada. Espere terminar e tente de novo.',
  draft_not_found: 'Esse rascunho não existe mais: ele foi finalizado ou apagado.',
  draft_unreadable:
    'Não consegui ler esse rascunho. Apague-o em Rascunhos para abrir a campanha sem ele.',
  draft_limit: 'Você já tem o máximo de rascunhos (50). Apague algum em Rascunhos, no menu.',
  llm_disabled: 'Esta mesa não tem mestre de IA ligado.',
  forbidden: 'Isso é só do anfitrião da mesa.',
  name_taken: 'Já existe alguém com esse nome na mesa. Escolha outro.',
  payload_too_large: 'O texto é grande demais.',
  request_timeout: 'A conexão demorou demais. Tente de novo.',
  https_required:
    'Contas só funcionam em conexão segura (HTTPS) ou neste computador. Você pode jogar como convidado.',
  csrf: 'O pedido não saiu deste app. Recarregue a página e tente de novo.',
  origin_not_allowed: 'O pedido veio de outro endereço. Abra o app pelo endereço do servidor.',
  invalid_credentials: 'Usuário ou senha incorretos.',
  rate_limited: 'Muitas tentativas. Espere um pouco antes de tentar de novo.',
  bad_handle: 'O usuário precisa ter de 3 a 24 letras minúsculas, números, hífen ou sublinhado.',
  bad_display_name: 'Escolha um nome para mostrar, com até 40 caracteres.',
  bad_password: 'A senha precisa ter de 8 a 128 caracteres.',
  handle_taken: 'Esse usuário já existe. Escolha outro.',
  accounts_full: 'Este servidor não aceita mais contas.',
  invite_required:
    'Para criar conta de fora deste computador, digite o código de convite de cadastro.',
  account_already_seated: 'Sua conta já tem outro assento nesta mesa.',
  session_not_found: 'Esse aparelho já não está conectado.',
  account_not_found: 'Não encontrei ninguém com esse usuário. Confira como ele se escreve.',
  friend_self: 'Esse é o seu próprio usuário.',
  already_friends: 'Vocês já são amigos.',
  request_pending: 'Você já pediu amizade a essa pessoa. Ela precisa aceitar.',
  too_many_friends: 'O limite de amigos foi atingido (100).',
  too_many_requests: 'Você já tem pedidos demais esperando resposta (20). Cancele algum ou espere.',
  not_a_friend: 'Só dá para convidar quem é seu amigo na conta.',
  already_seated: 'Essa pessoa já está na mesa.',
  invite_pending: 'Essa pessoa já foi convidada e ainda não respondeu.',
  too_many_invites: 'Essa pessoa não pode receber mais convites agora.',
  account_required: 'Para convidar amigos, entre na sua conta e guarde esta mesa nela.',
  library_full: 'A biblioteca está cheia (30 personagens). Apague algum antes de guardar outro.',
  library_not_found: 'Esse personagem já não está na sua biblioteca.',
  character_not_found: 'Esse personagem não é seu nessa mesa.',
  invite_not_found: 'Esse convite já não existe. Pode ter sido cancelado.',
  friendship_not_found: 'Esse pedido ou essa amizade já não existe.',
  busy: 'O servidor está ocupado. Tente de novo em instantes.',
  internal: 'O servidor falhou. Tente de novo em instantes.',
};

/**
 * Vale tentar de novo depois? Falha da API diz por `retryable` (rede, tempo, servidor); mesa que sumiu (404) e sessão
 * vencida (401) não melhoram tentando. O que não é falha da API (um erro de programação) deixa tentar, por falta de
 * melhor saída.
 */
export function isRetryable(error: unknown): boolean {
  return !(error instanceof ApiFailure) || error.retryable;
}

/** "regra quebrada" → "Regra quebrada." (a frase do servidor, apresentável). */
function sentence(text: string): string {
  const trimmed = text.trim();
  if (trimmed === '') {
    return 'Algo deu errado. Tente de novo.';
  }
  const capital = trimmed.charAt(0).toUpperCase() + trimmed.slice(1);
  return /[.!?…]$/.test(capital) ? capital : `${capital}.`;
}

/**
 * Texto de erro para a tela. Código conhecido vira a mensagem humana; `command_refused` mantém a explicação do servidor
 * (é ela que diz por que a regra recusou); o resto usa a frase do servidor, só ajeitada. O que não é falha da API
 * ganha uma frase genérica.
 */
export function messageOf(error: unknown): string {
  if (!(error instanceof ApiFailure)) {
    return 'Algo deu errado. Tente de novo.';
  }
  if (error.code === 'command_refused') {
    return sentence(error.message);
  }
  return FRIENDLY[error.code] ?? sentence(error.message);
}
