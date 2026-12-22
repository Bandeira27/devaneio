/**
 * Parâmetros do long-poll de eventos: de onde ler, a partir de qual fala e de qual mensagem do chat, quem a tela sabe
 * estar falando com o mestre (vazio se ninguém) e quanto esperar (segundos).
 */
export interface EventsQuery {
  since: number;
  sinceTalk: number;
  sinceChat: number;
  sinceSpeaking: string;
  /** O `draft_seq` já visto: a espera acorda quando a narração em escrita muda. */
  sinceDraft: number;
  wait: number;
}
