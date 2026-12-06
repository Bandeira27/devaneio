import type { NpcTalk, Topic } from '@contract/api_responses';
import { slugify, uniqueId } from './names';

/**
 * A conversa de um NPC montada pelo editor, como funções puras. Quem confere de verdade é o servidor; aqui só se evita
 * montar o que ele recusaria (modo com falas escritas e nenhum assunto) e se mantêm os ids dos assuntos, que as regras citam.
 */

/** O modo de conversa de um NPC; `none` é "não conversa" (sem `talk` no arquivo). */
export type TalkChoice = 'none' | NpcTalk['mode'];

/** O teto de assuntos por NPC (o do servidor). */
export const MAX_TOPICS = 20;

/** O nome de um assunto recém-criado. */
export const NEW_TOPIC = 'Novo assunto';

/** O assunto padrão: uma vez só, de graça, com a fala vazia (o autor a escreve). O id é único entre os do NPC. */
export function newTopic(taken: readonly string[]): Topic {
  const id = uniqueId(slugify(NEW_TOPIC, 'assunto'), taken);
  const n = /-(\d+)$/.exec(id)?.[1];
  return {
    id,
    label: n === undefined ? NEW_TOPIC : `${NEW_TOPIC} ${n}`,
    text: '',
    text_fail: '',
    when: [],
    once: true,
    parley: false,
    costs_action: false,
    check: null,
  };
}

/** O modo de um NPC, como a lista de escolha o lê. */
export function choiceOf(talk: NpcTalk | null): TalkChoice {
  return talk === null ? 'none' : talk.mode;
}

/**
 * Troca o modo. `none` tira a conversa; sair de `none` cria uma com a voz vazia. Os modos com falas escritas pedem ao
 * menos um assunto, então ganham um quando não há nenhum. Os assuntos e a voz que já existem ficam.
 */
export function withChoice(talk: NpcTalk | null, choice: TalkChoice): NpcTalk | null {
  if (choice === 'none') {
    return null;
  }
  const base: NpcTalk = talk ?? { mode: choice, voice: '', topics: [] };
  const topics = choice !== 'free' && base.topics.length === 0 ? [newTopic([])] : base.topics;
  return { ...base, mode: choice, topics };
}

/** O teste de um assunto: ligar põe a primeira habilidade e a primeira dificuldade; desligar apaga a fala de falha. */
export function withCheck(topic: Topic, skill: string, difficulty: string): Topic {
  if (skill === '') {
    return { ...topic, check: null, text_fail: '' };
  }
  return { ...topic, check: { skill, difficulty: topic.check?.difficulty ?? difficulty } };
}
