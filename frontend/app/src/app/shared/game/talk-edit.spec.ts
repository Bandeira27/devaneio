import type { NpcTalk } from '@contract/api_responses';
import { choiceOf, newTopic, withCheck, withChoice } from './talk-edit';

describe('talk-edit', () => {
  it('o assunto novo tem id único entre os do NPC e valores padrão', () => {
    expect(newTopic([]).id).toBe('novo-assunto');
    expect(newTopic(['novo-assunto']).id).toBe('novo-assunto-2');
    expect(newTopic(['novo-assunto']).label).toBe('Novo assunto 2'); // rótulos distintos na lista e nas regras
    expect(newTopic([])).toMatchObject({
      once: true,
      parley: false,
      costs_action: false,
      check: null,
    });
  });

  it('sair de "não conversa" nos modos com falas escritas já traz um assunto', () => {
    expect(withChoice(null, 'lines')?.topics).toHaveLength(1);
    expect(withChoice(null, 'both')?.topics).toHaveLength(1);
    expect(withChoice(null, 'free')?.topics).toEqual([]);
  });

  it('trocar o modo guarda a voz e os assuntos; "não conversa" apaga tudo', () => {
    const talk: NpcTalk = { mode: 'both', voice: 'Seco.', topics: [newTopic([])] };
    expect(withChoice(talk, 'free')).toEqual({ ...talk, mode: 'free' });
    expect(withChoice(talk, 'none')).toBeNull();
    expect(choiceOf(talk)).toBe('both');
    expect(choiceOf(null)).toBe('none');
  });

  it('ligar o teste usa a dificuldade dada; trocar a habilidade a mantém; desligar apaga a falha', () => {
    const on = withCheck(newTopic([]), 'persuadir', 'normal');
    expect(on.check).toEqual({ skill: 'persuadir', difficulty: 'normal' });
    const other = withCheck(
      { ...on, check: { skill: 'persuadir', difficulty: 'dificil' } },
      'blefar',
      'normal',
    );
    expect(other.check).toEqual({ skill: 'blefar', difficulty: 'dificil' });
    expect(withCheck({ ...on, text_fail: 'Nem pensar.' }, '', 'normal')).toMatchObject({
      check: null,
      text_fail: '',
    });
  });
});
