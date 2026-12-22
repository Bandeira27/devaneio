import type { EventView, FallenView, TalkView } from '@contract/api_responses';
import type { BadgeTone } from '../ui/badge/badge';
import type { IconName } from '../ui/icon/icon';

/**
 * Piso de opacidade do texto de leitura que já passou: o desbotado nunca tira a leitura (`--dv-fade-floor-text`;
 * tools/tokens.spec.ts confere que é o mesmo no CSS).
 */
export const FADE_FLOOR = 0.65;
/** O quanto cada turno de idade desbota. */
export const FADE_PER_TURN = 0.1;

/** O selo de desfecho de um evento: texto, tom e ícone (o desfecho nunca vai só na cor). */
export interface FeedSeal {
  label: string;
  tone: BadgeTone;
  icon: IconName;
}

/** O desfecho que o servidor entrega (`EventView.outcome`), sem o `null`. */
export type FeedOutcome = NonNullable<EventView['outcome']>;

const GOOD: Pick<FeedSeal, 'tone' | 'icon'> = { tone: 'ok', icon: 'ok' };
const BAD: Pick<FeedSeal, 'tone' | 'icon'> = { tone: 'danger', icon: 'danger' };

/** O selo de cada desfecho: teste, ataque, dano e cura. */
export const SEALS: Record<FeedOutcome, FeedSeal> = {
  critical_success: { label: 'Sucesso crítico', ...GOOD },
  success: { label: 'Sucesso', ...GOOD },
  failure: { label: 'Falha', ...BAD },
  critical_failure: { label: 'Falha crítica', ...BAD },
  critical_hit: { label: 'Acertou em cheio', ...GOOD },
  hit: { label: 'Acertou', ...GOOD },
  miss: { label: 'Errou', ...BAD },
  critical_miss: { label: 'Errou feio', ...BAD },
  damage: { label: 'Ferido', ...BAD },
  incapacitated: { label: 'Fora de combate', ...BAD },
  heal: { label: 'Curado', ...GOOD },
};

/**
 * A narração que o mestre ainda está escrevendo, antes de virar evento da história: os pedaços (frases) já recebidos,
 * na ordem. `interrupted` quando o texto parcial não vai valer (o mestre falhou ou a mesa mudou no meio).
 */
export interface FeedDraft {
  pieces: readonly string[];
  interrupted: boolean;
}

/** O marcador de início de um turno. */
export interface FeedTurn {
  type: 'turn';
  key: string;
  turn: number;
  current: boolean;
}

/** Um evento do log, com a narração, a nota mecânica e o quanto já desbotou pela idade. */
export interface FeedEvent {
  type: 'event';
  key: string;
  index: number;
  turn: number;
  kind: string;
  /** O parágrafo do LLM se houver, senão a prosa da gramática. */
  narration: string;
  /** A linha mecânica, como nota de margem (o servidor já tirou dela o desfecho que o selo diz). */
  note: string;
  /** O desfecho em selo, ou `null` onde o evento não tem um. */
  seal: FeedSeal | null;
  /** A face do d20 de um teste (`EventView.d20`), para a mesa encenar a rolagem; `null` onde não há. */
  d20: number | null;
  /** As faces dos dois d6 de um teste de 2d6 (`EventView.d6`), para a mesma encenação; `null` onde não há. */
  d6: readonly [number, number] | null;
  /** Quem caiu num dano que derrubou o alvo (`EventView.fallen`), para a mesa encenar a queda; `null` nos demais eventos. */
  fallen: FallenView | null;
  /** De 0 (agora) a 1 (o mais antigo): cada papel do texto desbota até o seu piso (feed-list.css). */
  fade: number;
}

/** Uma fala do mestre ou de um NPC. */
export interface FeedTalk {
  type: 'talk';
  key: string;
  seq: number;
  text: string;
  /** De 0 (agora) a 1 (o mais antigo). */
  fade: number;
}

/** Um item do feed: marcador de turno, evento ou fala. */
export type FeedItem = FeedTurn | FeedEvent | FeedTalk;

/** Opacidade por idade em turnos: 1 na cena atual, cai `FADE_PER_TURN` por turno, nunca abaixo do piso. */
export function ageOpacity(age: number, floor = FADE_FLOOR): number {
  if (age <= 0) {
    return 1;
  }
  return Math.max(floor, Math.round((1 - age * FADE_PER_TURN) * 100) / 100);
}

/** O quanto já desbotou, de 0 (agora) a 1 (no piso): a opacidade que `ageOpacity` dá, reescalada pelo piso. */
export function ageFade(age: number): number {
  return Math.round(((1 - ageOpacity(age)) / (1 - FADE_FLOOR)) * 100) / 100;
}

/**
 * Eventos e falas do mestre num fluxo só: ordem dos eventos, cada fala logo depois do evento que a precedeu
 * (`after` é a revisão da mesa na hora), divisor a cada mudança de turno, e idade em turnos virando opacidade.
 */
export function buildFeed(
  events: readonly EventView[],
  talk: readonly TalkView[],
  currentTurn: number,
): FeedItem[] {
  const ordered = [...events].sort((a, b) => a.index - b.index);
  const talks = [...talk].sort((a, b) => a.after - b.after || a.seq - b.seq);
  const items: FeedItem[] = [];
  let talkAt = 0;
  let lastTurn: number | null = null;
  let lastEventTurn = currentTurn;

  const flushTalk = (before: number): void => {
    while (talks[talkAt] !== undefined && (talks[talkAt]?.after ?? 0) <= before) {
      const t = talks[talkAt] as TalkView;
      items.push({
        type: 'talk',
        key: `talk-${t.seq}`,
        seq: t.seq,
        text: t.text,
        fade: ageFade(currentTurn - lastEventTurn),
      });
      talkAt++;
    }
  };

  for (const event of ordered) {
    // Falas anteriores ao evento (after < índice) ficam no turno de antes; as ditas junto com a ação deste
    // evento (after == índice) vêm depois do divisor, no turno a que pertencem.
    flushTalk(event.index - 1);
    if (event.turn !== lastTurn) {
      items.push({
        type: 'turn',
        key: `turn-${event.turn}-${event.index}`,
        turn: event.turn,
        current: event.turn === currentTurn,
      });
      lastTurn = event.turn;
    }
    flushTalk(event.index);
    lastEventTurn = event.turn;
    const outcome = event.outcome ?? null;
    const narration = event.narration ?? event.prose;
    items.push({
      type: 'event',
      key: `event-${event.index}`,
      index: event.index,
      turn: event.turn,
      kind: event.kind,
      narration,
      // A linha mecânica só aparece quando diz algo além da prosa (o início, a pausa e o fim da partida não têm outra).
      // Na conversa com um NPC ela só repete quem falou e a resposta, que a prosa já conta: o teste do assunto é um
      // evento à parte, com o próprio selo.
      note: event.kind === 'talk' || event.text === narration ? '' : event.text,
      seal: outcome === null ? null : SEALS[outcome],
      d20: event.d20 ?? null,
      d6: event.d6 ?? null,
      fallen: event.fallen ?? null,
      fade: ageFade(currentTurn - event.turn),
    });
  }
  flushTalk(Number.POSITIVE_INFINITY);
  return items;
}

/**
 * A cena de quem caiu, com o nome de cada um da mesma leva: a vela de quem está a 0 de vida (`down`, dá para salvar) ou a
 * caveira de quem morreu de verdade (`dead`: NPC com a marca do autor ou o grupo inteiro na derrota).
 */
export interface FallScene {
  /** A chave do item de feed do último que caiu (`defeat` na derrota): uma cena nova com outra chave recomeça a camada. */
  key: string;
  kind: 'down' | 'dead';
  names: readonly string[];
}

/** A cena do dado de uma rolagem: o d20 ou o par de d6 que a mesa encena quando chega a vez do evento. */
export interface RollScene {
  /** A chave do item de feed da rolagem. */
  key: string;
  d20: number | null;
  d6: readonly [number, number] | null;
}
