import type { Campaign, Resource, ValidationReport } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { allByRole, byRole, openSheet } from '../../testing/query';
import { issue, open } from './editor.testing';

/** Os botões de escolha da folha aberta (cada um se diz pressionado ou não). */
const choicesOpen = (): HTMLButtonElement[] =>
  allByRole(openSheet() as HTMLElement, 'button').filter((b) =>
    b.hasAttribute('aria-pressed'),
  ) as HTMLButtonElement[];

/** A linha `n` do roteiro (de 1), pelo número dela. */
const handle = (script: HTMLElement, n: number): HTMLElement =>
  allByRole(script, 'button').find((b) =>
    new RegExp(`^Linha ${n}(,|$)`).test(b.getAttribute('aria-label') ?? ''),
  ) as HTMLElement;
/** O item de lista de uma linha: o número, a frase e os comandos. */
const row = (script: HTMLElement, n: number): HTMLElement =>
  handle(script, n).closest('li') as HTMLElement;

const resource = (id: string, name: string, visible: Resource['visible_to']): Resource => ({
  id,
  name,
  description: '',
  min: 0,
  max: 10,
  default: 0,
  visible_to: visible,
});

/** Abre os marcos, com o primeiro aberto, e dá as ferramentas para mexer nas lacunas das condições dele. */
async function openBeats(
  campaign: Campaign = { ...hostCampaign, id: 'c' },
  report?: ValidationReport,
) {
  const app = await open('/c/c/roteiro', { campaign, report });
  await app.click('a[href="/c/c/roteiro/marcos"]');
  await app.click('a[href="/c/c/roteiro/marcos/0"]');
  await new Promise((resolve) => setTimeout(resolve));
  await app.settle();
  /** A primeira árvore de condições do primeiro marco ("Condições para começar"). */
  const tree = () => app.root().querySelector('dv-item-page dv-script') as HTMLElement;
  const last = () => app.validations.at(-1) as Campaign;
  const blanks = () => allByRole(tree(), 'button') as HTMLButtonElement[];
  /** Abre a lacuna pelo começo do nome acessível (a `n`-ésima que casar) e toca na escolha da folha. */
  const choose = async (blank: string, choice: string, n = 0) => {
    const matching = blanks().filter((b) => b.getAttribute('aria-label')?.startsWith(blank));
    matching[n]?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
    choicesOpen()
      .find((b) => b.querySelector('span')?.textContent?.trim() === choice)
      ?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
    await app.answer();
  };
  const wait = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
  };
  /** Mostra os comandos da linha `n` e toca num deles. */
  const command = async (n: number, name: string) => {
    if (handle(tree(), n).getAttribute('aria-expanded') !== 'true') {
      handle(tree(), n).click();
      await wait();
    }
    byRole(row(tree(), n), 'button', name)?.click();
    await wait();
    await app.answer();
  };
  const suggestions = () => allByRole(tree(), 'option');
  /** Escreve uma linha: no fim da lista ou, com `below`, embaixo de outra. */
  const add = async (label: string, below = 0) => {
    if (below > 0) {
      await command(below, 'Linha abaixo');
    } else {
      byRole(tree(), 'button', '+ condição')?.click();
      await wait();
    }
    suggestions()
      .find((o) => o.textContent?.trim().startsWith(label))
      ?.click();
    await wait();
    await app.answer();
  };
  /** O que a linha nova oferece no fim da lista, com o motivo do que não dá. */
  const offered = async () => {
    byRole(tree(), 'button', '+ condição')?.click();
    await wait();
    return suggestions().map((o) => ({
      label: o.firstChild?.textContent?.trim(),
      disabled: o.getAttribute('aria-disabled') === 'true',
      hint: o.querySelector('small')?.textContent?.trim(),
    }));
  };
  const sheetChoices = async (blank: string) => {
    blanks()
      .find((b) => b.getAttribute('aria-label')?.startsWith(blank))
      ?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
    const choices = choicesOpen();
    const read = choices.map((c) => ({
      label: c.querySelector('span')?.textContent?.trim(),
      disabled: c.getAttribute('aria-disabled') === 'true',
      hint: c.querySelector('small')?.textContent?.trim(),
    }));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    (document.querySelector('.cdk-overlay-backdrop') as HTMLElement | null)?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
    return read;
  };
  return { ...app, tree, last, choose, sheetChoices, command, add, offered };
}

describe('Editor de campanhas: condições de marcos e fatos', () => {
  it('as condições do marco se montam por lacunas e entram na campanha conferida', async () => {
    const { tree, add, choose, last } = await openBeats();
    expect(tree().textContent).toContain('começa quando');
    expect(tree().textContent).toContain('(junto com a partida)');
    await add('O grupo estiver num lugar');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'at_location', location_id: hostCampaign.locations[0]?.id },
    ]);
    await choose('Lugar', 'Floresta');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'at_location', location_id: 'floresta' },
    ]);
  });

  it('o número do turno se escreve; o que não é inteiro fica marcado e não entra', async () => {
    const { tree, add, last, settle, answer, validations } = await openBeats();
    await add('O turno for tal');
    const turn = tree().querySelector('dv-blank-field input') as HTMLInputElement;
    turn.value = '3';
    turn.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'turn_at_least', turn: 3 }]);
    const count = validations.length;
    turn.value = 'x';
    turn.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(validations.length).toBe(count);
    expect(turn.getAttribute('aria-invalid')).toBe('true');
  });

  it('no marco não há "essa pessoa", e recurso escondido não se escolhe', async () => {
    const { add, sheetChoices } = await openBeats({
      ...hostCampaign,
      id: 'c',
      resources: [resource('FE', 'Fé', 'all'), resource('SEGREDO', 'Segredo', 'host')],
    });
    await add('Alguém tiver um tanto de um recurso');
    const who = await sheetChoices('Quem');
    expect(who.find((w) => w.label === 'essa pessoa')).toMatchObject({ disabled: true });
    const resources = await sheetChoices('Recurso');
    expect(resources.find((r) => r.label === 'Fé')?.disabled).toBe(false);
    expect(resources.find((r) => r.label === 'Segredo')?.disabled).toBe(true);
  });

  it('o marco escolhe o ponto e o "não" numa lacuna só', async () => {
    const { add, choose, last } = await openBeats();
    await add('Um marco estiver em andamento');
    const when = () => last().beats[0]?.activate_when;
    expect(when()).toEqual([{ kind: 'beat_active', beat_id: 'altar' }]);
    await choose('Em que ponto', 'não tiver falhado');
    expect(when()).toEqual([{ kind: 'not', condition: { kind: 'beat_failed', beat_id: 'altar' } }]);
    await choose('Em que ponto', 'estiver concluído');
    expect(when()).toEqual([{ kind: 'beat_done', beat_id: 'altar' }]);
  });

  it('o item vem do kit ou do sistema, com a origem, e "nenhum" nega a condição', async () => {
    const { add, choose, sheetChoices, last } = await openBeats({
      ...hostCampaign,
      id: 'c',
      starting_kit: ['Corda'],
    });
    await add('Alguém carregar um item');
    const items = await sheetChoices('Item');
    expect(items[0]).toEqual({ label: 'Corda', disabled: false, hint: 'do kit inicial' });
    expect(items[1]?.hint).toBe('do sistema');
    await choose('Quem', 'nenhum personagem');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'not', condition: { kind: 'carries_item', who: 'any_character', item: 'Corda' } },
    ]);
  });

  it('um item que só o arquivo da campanha cita continua valendo e aparece', async () => {
    const beats = hostCampaign.beats.map((b) => ({
      ...b,
      activate_when: [
        { kind: 'carries_item' as const, who: 'any_character' as const, item: 'Mapa velho' },
      ],
    }));
    const { tree, sheetChoices } = await openBeats({ ...hostCampaign, id: 'c', beats });
    expect(byRole(tree(), 'button', 'Item: Mapa velho')).not.toBeNull();
    expect((await sheetChoices('Item')).at(-1)?.hint).toBe('fora do sistema e do kit inicial');
  });

  it('o atributo entra com os recursos; de um NPC, a linha diz por que não vale', async () => {
    const { add, choose, sheetChoices, last, tree } = await openBeats({
      ...hostCampaign,
      id: 'c',
      resources: [resource('FE', 'Fé', 'all')],
    });
    await add('Alguém tiver um tanto de um recurso');
    await choose('Recurso ou atributo', 'Força');
    const when = () => last().beats[0]?.activate_when;
    const force = { who: 'any_character', attribute: 'FOR', value: 1 };
    expect(when()).toEqual([{ kind: 'attribute_at_least', ...force }]);
    await choose('Limite', 'de no máximo');
    expect(when()).toEqual([{ kind: 'attribute_at_most', ...force }]);
    await choose('Quem', 'Bram');
    expect(tree().textContent).toContain('os jogadores não veem os atributos dos NPCs');
    const stats = await sheetChoices('Recurso ou atributo');
    expect(stats.find((s) => s.label === 'Força')?.disabled).toBe(true);
    expect(stats.find((s) => s.label === 'Fé')).toMatchObject({ disabled: false, hint: 'recurso' });
    await choose('Quem', 'todos os personagens');
    expect(when()).toEqual([{ kind: 'attribute_at_most', ...force, who: 'every_character' }]);
  });

  it('um atributo que o sistema de agora não tem continua atributo ao mexer no limite', async () => {
    const beats = hostCampaign.beats.map((b) => ({
      ...b,
      activate_when: [
        {
          kind: 'attribute_at_least' as const,
          who: 'any_character' as const,
          attribute: 'DES',
          value: 2,
        },
      ],
    }));
    const { choose, last } = await openBeats({ ...hostCampaign, id: 'c', beats });
    await choose('Limite', 'de no máximo');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'attribute_at_most', who: 'any_character', attribute: 'DES', value: 2 },
    ]);
  });

  it('trocar um NPC por outro conserva o "não"', async () => {
    const faith = {
      kind: 'resource_at_least' as const,
      who: 'npc' as const,
      npc_id: 'ferreiro',
      resource: 'FE',
      value: 2,
    };
    const { choose, last } = await openBeats({
      ...hostCampaign,
      id: 'c',
      resources: [resource('FE', 'Fé', 'all')],
      beats: hostCampaign.beats.map((b) => ({
        ...b,
        activate_when: [{ kind: 'not' as const, condition: faith }],
      })),
    });
    await choose('Quem', 'Vael');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'not', condition: { ...faith, npc_id: 'monge' } },
    ]);
  });

  it('o humor e o fato trocam o verbo com o "não"', async () => {
    const { add, choose, last } = await openBeats();
    await add('Um NPC estiver hostil');
    await add('Um fato já tiver sido revelado');
    await choose('Valer ou não', 'não estiver hostil');
    await choose('Valer ou não', 'ainda não tiver sido revelado', 1);
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'not', condition: { kind: 'npc_hostile', npc_id: 'ferreiro' } },
      {
        kind: 'not',
        condition: { kind: 'fact_revealed', fact_id: hostCampaign.facts[0]?.id },
      },
    ]);
  });

  it('o marco não se oferece como condição de si mesmo', async () => {
    const { add, sheetChoices } = await openBeats();
    await add('Um marco estiver concluído');
    const beats = await sheetChoices('Marco');
    expect(beats.map((b) => b.label)).toEqual(['«O altar»']);
  });

  it('sem NPC, "Um NPC estiver caído" vem desabilitado com o motivo', async () => {
    const { offered } = await openBeats({ ...hostCampaign, id: 'c', npcs: [] });
    const kinds = await offered();
    expect(kinds.find((k) => k.label === 'Um NPC estiver caído')).toEqual({
      label: 'Um NPC estiver caído',
      disabled: true,
      hint: 'Ainda não há NPCs',
    });
  });

  it('um grupo nasce com uma condição; trocar o modo muda o "ou" em "nenhuma"', async () => {
    const { add, choose, last } = await openBeats();
    await add('Um grupo: ao menos uma destas');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'any', of: [{ kind: 'at_location', location_id: 'vila' }] },
    ]);
    await choose('Como se juntam', 'nenhuma destas');
    expect(last().beats[0]?.activate_when).toEqual([
      {
        kind: 'not',
        condition: { kind: 'any', of: [{ kind: 'at_location', location_id: 'vila' }] },
      },
    ]);
  });

  it('dentro do grupo se acrescenta condição e outro grupo, e no segundo nível não cabe outro', async () => {
    const { add, last, tree } = await openBeats();
    await add('Um grupo: todas estas');
    await add('O turno for tal', 3); // embaixo da condição de dentro
    await add('Um grupo: ao menos uma destas', 4);
    expect(last().beats[0]?.activate_when).toEqual([
      {
        kind: 'all',
        of: [
          { kind: 'at_location', location_id: 'vila' },
          { kind: 'turn_at_least', turn: 1 },
          { kind: 'any', of: [{ kind: 'at_location', location_id: 'vila' }] },
        ],
      },
    ]);
    await add('Um grupo: ao menos uma destas', 6); // a tela não o mostraria em linhas
    const refused = allByRole(tree(), 'option').filter((o) => o.textContent?.includes('Um grupo:'));
    expect(refused.map((o) => o.getAttribute('aria-disabled'))).toEqual(Array(4).fill('true'));
    expect(refused[0]?.textContent).toContain('dois níveis');
  });

  it('a última condição de um grupo não sai (apaga-se o grupo), e apagar o grupo tira tudo', async () => {
    const { tree, last, add, command, validations } = await openBeats();
    await add('Um grupo: ao menos uma destas');
    const count = validations.length;
    await command(3, 'Apagar');
    expect(validations.length).toBe(count);
    expect(byRole(row(tree(), 3), 'button', 'Apagar')).toBeNull();
    expect(row(tree(), 3).textContent).toContain('apague o grupo');
    await command(2, 'Apagar');
    expect(last().beats[0]?.activate_when).toEqual([]);
  });

  it('um grupo que veio do arquivo aparece montado e continua igual quando o resto muda', async () => {
    const group = {
      kind: 'any' as const,
      of: [
        { kind: 'npc_down' as const, npc_id: 'ferreiro' },
        { kind: 'turn_at_least' as const, turn: 2 },
      ] as [{ kind: 'npc_down'; npc_id: string }, { kind: 'turn_at_least'; turn: number }],
    };
    const campaign = {
      ...hostCampaign,
      id: 'c',
      beats: hostCampaign.beats.map((b, i) => (i === 0 ? { ...b, activate_when: [group] } : b)),
    };
    const { tree, add, last } = await openBeats(campaign);
    expect(tree().textContent).toContain('ao menos uma destas');
    expect(row(tree(), 3).querySelector('dv-rule-condition')).not.toBeNull();
    await add('O grupo estiver num lugar');
    expect(last().beats[0]?.activate_when[0]).toEqual(group);
  });

  it('o fato também monta as condições de revelar por lacunas', async () => {
    const { root, click, settle, answer, validations } = await open('/c/c/roteiro', {
      campaign: { ...hostCampaign, id: 'c' },
    });
    await click('a[href="/c/c/roteiro/fatos"]');
    await click('a[href="/c/c/roteiro/fatos/0"]');
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    const tree = root().querySelector('dv-item-page dv-script') as HTMLElement;
    expect(tree.textContent).toContain('o grupo descobre quando');
    byRole(tree, 'button', '+ condição')?.click();
    await settle();
    allByRole(tree, 'option')
      .find((o) => o.textContent?.trim() === 'Um NPC estiver caído')
      ?.click();
    await settle();
    await answer();
    expect(validations.at(-1)?.facts[0]?.reveal_when).toEqual([
      { kind: 'npc_down', npc_id: 'ferreiro' },
    ]);
  });

  it('o fato não se oferece como condição de si mesmo', async () => {
    const [only] = hostCampaign.facts;
    const { root, click, settle } = await open('/c/c/roteiro', {
      campaign: { ...hostCampaign, id: 'c', facts: only ? [only] : [] },
    });
    await click('a[href="/c/c/roteiro/fatos"]');
    await click('a[href="/c/c/roteiro/fatos/0"]');
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    const tree = root().querySelector('dv-item-page dv-script') as HTMLElement;
    byRole(tree, 'button', '+ condição')?.click();
    await settle();
    const fact = allByRole(tree, 'option').find((o) => o.textContent?.includes('Um fato já tiver'));
    expect(fact?.getAttribute('aria-disabled')).toBe('true');
    expect(fact?.textContent).toContain('Ainda não há outro fato');
  });

  it('"marco concluído" nasce no outro marco, nunca no próprio', async () => {
    const { add, last } = await openBeats();
    await add('Um marco estiver concluído');
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'beat_done', beat_id: 'altar' }]);
  });

  it('sem outro marco, "marco concluído" vem desabilitado com o motivo', async () => {
    const only = hostCampaign.beats[0] as Campaign['beats'][number];
    const { offered } = await openBeats({ ...hostCampaign, id: 'c', beats: [only] });
    const kinds = await offered();
    expect(kinds.find((k) => k.label === 'Um marco estiver concluído')).toMatchObject({
      disabled: true,
      hint: 'Ainda não há outro marco',
    });
  });

  for (const [name, group, path] of [
    ['ao menos uma destas', 'any', 'beats.0.activate_when.0.of.1'],
    ['nenhuma destas', 'none', 'beats.0.activate_when.0.condition.of.1'],
  ] as const) {
    it(`o erro do servidor numa linha dentro de "${name}" vai à primeira lacuna dela`, async () => {
      const at = { kind: 'at_location' as const, location_id: 'vila' };
      const down = { kind: 'npc_down' as const, npc_id: 'ferreiro' };
      const any = { kind: 'any' as const, of: [at, down] as [typeof at, typeof down] };
      const condition = group === 'any' ? any : { kind: 'not' as const, condition: any };
      const campaign = {
        ...hostCampaign,
        id: 'c',
        beats: hostCampaign.beats.map((b, i) =>
          i === 0 ? { ...b, activate_when: [condition] } : b,
        ),
      } as Campaign;
      const { tree } = await openBeats(campaign, {
        ok: false,
        errors: [
          issue(path, "npc 'ferreiro' não existe", { about: [{ kind: 'npc', id: 'ferreiro' }] }),
        ],
        findings: [],
        rules: [],
        cycles: [],
        actions: [],
      });
      expect(row(tree(), 3).textContent).not.toContain("npc 'ferreiro' não existe");
      expect(row(tree(), 4).textContent).toContain("npc 'ferreiro' não existe");
      expect(row(tree(), 4).querySelector('button[aria-invalid="true"]')).not.toBeNull();
    });
  }

  it('trocar para "nem todas estas" e de volta para "todas estas" mantém as de dentro, e o verbo concorda', async () => {
    const { add, choose, last, tree } = await openBeats();
    await add('Um grupo: ao menos uma destas');
    await add('O turno for tal', 3);
    expect(row(tree(), 2).textContent).toContain('valer:');
    await choose('Como se juntam', 'nem todas estas');
    const inside = [
      { kind: 'at_location', location_id: 'vila' },
      { kind: 'turn_at_least', turn: 1 },
    ];
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'not', condition: { kind: 'all', of: inside } },
    ]);
    expect(row(tree(), 2).textContent).toContain('valerem:');
    await choose('Como se juntam', 'todas estas');
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'all', of: inside }]);
  });

  it('apagar um grupo se desfaz ali mesmo', async () => {
    const { tree, add, command, settle, answer, last } = await openBeats();
    await add('Um grupo: ao menos uma destas');
    await command(2, 'Apagar');
    expect(last().beats[0]?.activate_when).toEqual([]);
    byRole(tree(), 'button', 'Desfazer')?.click();
    await settle();
    await answer();
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'any', of: [{ kind: 'at_location', location_id: 'vila' }] },
    ]);
  });

  it('um grupo mais fundo que a tela monta só se lê, e continua inteiro quando o resto muda', async () => {
    const at = { kind: 'at_location' as const, location_id: 'vila' };
    const deep = {
      kind: 'all' as const,
      of: [at, { kind: 'any' as const, of: [at, { kind: 'any' as const, of: [at] }] }],
    };
    const campaign = {
      ...hostCampaign,
      id: 'c',
      beats: hostCampaign.beats.map((b, i) => (i === 0 ? { ...b, activate_when: [deep] } : b)),
    } as Campaign;
    const { tree, add, last } = await openBeats(campaign);
    expect(tree().textContent).toContain('mais fundo do que a tela monta, com 1 condição');
    expect(handle(tree(), 7)).toBeUndefined(); // o de dentro é uma linha só, sem as condições dele
    await add('O turno for tal');
    expect(last().beats[0]?.activate_when).toEqual([deep, { kind: 'turn_at_least', turn: 1 }]);
  });

  it('um "não" de "não" vindo do arquivo só se lê, fica inteiro, e sai com desfazer', async () => {
    const twice = {
      kind: 'not' as const,
      condition: {
        kind: 'not' as const,
        condition: { kind: 'at_location' as const, location_id: 'vila' },
      },
    };
    const campaign = {
      ...hostCampaign,
      id: 'c',
      beats: hostCampaign.beats.map((b, i) => (i === 0 ? { ...b, activate_when: [twice] } : b)),
    } as Campaign;
    const { tree, add, command, last, settle, answer } = await openBeats(campaign);
    expect(tree().textContent).toContain('um “não” dentro de outro');
    expect(tree().querySelector('dv-rule-condition')).toBeNull();
    await add('O turno for tal');
    expect(last().beats[0]?.activate_when).toEqual([twice, { kind: 'turn_at_least', turn: 1 }]);
    await command(2, 'Apagar');
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'turn_at_least', turn: 1 }]);
    byRole(tree(), 'button', 'Desfazer')?.click();
    await settle();
    await answer();
    expect(last().beats[0]?.activate_when).toEqual([twice, { kind: 'turn_at_least', turn: 1 }]);
  });

  it('apagar a do meio tira só ela e leva o foco à que ocupou o lugar; num grupo, à cabeça dele', async () => {
    const turns = [1, 2, 3].map((turn) => ({ kind: 'turn_at_least' as const, turn }));
    const campaign = {
      ...hostCampaign,
      id: 'c',
      beats: hostCampaign.beats.map((b, i) => (i === 0 ? { ...b, activate_when: turns } : b)),
    } as Campaign;
    const { tree, last, add, command } = await openBeats(campaign);
    await command(3, 'Apagar');
    expect(last().beats[0]?.activate_when).toEqual([turns[0], turns[2]]);
    expect(document.activeElement).toBe(handle(tree(), 3));
    await add('Um grupo: ao menos uma destas');
    await command(3, 'Apagar');
    expect(document.activeElement).toBe(handle(tree(), 3));
    expect(row(tree(), 3).textContent).toContain('ao menos uma destas');
  });

  it('dentro de um grupo, o foco vai à linha nova do grupo, não da lista de fora', async () => {
    const { tree, add } = await openBeats();
    await add('Um grupo: ao menos uma destas');
    await add('O turno for tal', 3);
    expect(row(tree(), 4).contains(document.activeElement)).toBe(true);
    expect(handle(tree(), 4).getAttribute('aria-label')).toBe('Linha 4, dentro da 2');
  });

  it('a lista tem nome para o leitor de tela, e a linha de dentro diz em qual está', async () => {
    const { tree, add } = await openBeats();
    expect(byRole(tree(), 'list', 'Condições para começar')).not.toBeNull();
    await add('Um grupo: nenhuma destas');
    expect(row(tree(), 2).textContent).toContain('nenhuma destas');
    expect(handle(tree(), 3).getAttribute('aria-label')).toBe('Linha 3, dentro da 2');
  });

  it('no fato também não há "essa pessoa"', async () => {
    const { root, click, settle, answer } = await open('/c/c/roteiro', {
      campaign: { ...hostCampaign, id: 'c', resources: [resource('FE', 'Fé', 'all')] },
    });
    await click('a[href="/c/c/roteiro/fatos"]');
    await click('a[href="/c/c/roteiro/fatos/0"]');
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    const tree = root().querySelector('dv-item-page dv-script') as HTMLElement;
    const tap = async (blank: string, choice?: string) => {
      allByRole(tree, 'button')
        .find((b) => b.getAttribute('aria-label')?.startsWith(blank))
        ?.click();
      await new Promise((resolve) => setTimeout(resolve));
      await settle();
      const choices = choicesOpen();
      if (choice !== undefined) {
        choices.find((b) => b.querySelector('span')?.textContent?.trim() === choice)?.click();
        await new Promise((resolve) => setTimeout(resolve));
        await settle();
        await answer();
      }
      return choices;
    };
    byRole(tree, 'button', '+ condição')?.click();
    await settle();
    allByRole(tree, 'option')
      .find((o) => o.textContent?.trim() === 'Alguém tiver um tanto de um recurso ou atributo')
      ?.click();
    await settle();
    await answer();
    const who = await tap('Quem');
    expect(
      who
        .find((c) => c.querySelector('span')?.textContent?.trim() === 'essa pessoa')
        ?.getAttribute('aria-disabled'),
    ).toBe('true');
  });
});
