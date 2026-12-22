import type { Campaign, Resource, ValidationReport } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { accessibleName, allByRole, byRole, openSheet } from '../../testing/query';
import { issue, open } from './editor.testing';

/** Os botões de escolha da folha aberta (cada um se diz pressionado ou não). */
const choicesOpen = (): HTMLButtonElement[] =>
  allByRole(openSheet() as HTMLElement, 'button').filter((b) =>
    b.hasAttribute('aria-pressed'),
  ) as HTMLButtonElement[];

/** Os grupos nomeados da árvore: o primeiro é a lista, os seguintes são os grupos de condições. */
const groupsOf = (tree: HTMLElement): HTMLElement[] => allByRole(tree, 'group');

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
  (app.root().querySelectorAll('dv-beats-section summary')[0] as HTMLElement).click();
  await new Promise((resolve) => setTimeout(resolve));
  await app.settle();
  /** A primeira árvore de condições do primeiro marco ("Condições para começar"). */
  const tree = () => app.root().querySelector('dv-beats-section dv-condition-tree') as HTMLElement;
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
  return { ...app, tree, last, choose, blanks, sheetChoices };
}

describe('Editor de campanhas: condições de marcos e fatos', () => {
  it('as condições do marco se montam por lacunas e entram na campanha conferida', async () => {
    const { tree, choose, last } = await openBeats();
    expect(tree().textContent).toContain('Condições para começar');
    expect(tree().textContent).toContain('Nenhuma condição.');
    await choose('Acrescentar condição', 'O grupo estiver num lugar');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'at_location', location_id: hostCampaign.locations[0]?.id },
    ]);
    await choose('Lugar', 'Floresta');
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'at_location', location_id: 'floresta' },
    ]);
  });

  it('o número do turno se escreve; o que não é inteiro fica marcado e não entra', async () => {
    const { tree, choose, last, settle, answer, validations } = await openBeats();
    await choose('Acrescentar condição', 'O turno for tal');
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
    const { choose, sheetChoices } = await openBeats({
      ...hostCampaign,
      id: 'c',
      resources: [resource('FE', 'Fé', 'all'), resource('SEGREDO', 'Segredo', 'host')],
    });
    await choose('Acrescentar condição', 'Alguém tiver um tanto de um recurso');
    const who = await sheetChoices('Quem');
    expect(who.find((w) => w.label === 'essa pessoa')).toMatchObject({ disabled: true });
    const resources = await sheetChoices('Recurso');
    expect(resources.find((r) => r.label === 'Fé')?.disabled).toBe(false);
    expect(resources.find((r) => r.label === 'Segredo')?.disabled).toBe(true);
  });

  it('o marco não se oferece como condição de si mesmo', async () => {
    const { choose, sheetChoices } = await openBeats();
    await choose('Acrescentar condição', 'Um marco estiver concluído');
    const beats = await sheetChoices('Marco');
    expect(beats.map((b) => b.label)).toEqual(['«O altar»']);
  });

  it('sem NPC, "Um NPC estiver caído" vem desabilitado com o motivo', async () => {
    const { sheetChoices } = await openBeats({ ...hostCampaign, id: 'c', npcs: [] });
    const kinds = await sheetChoices('Acrescentar condição');
    expect(kinds.find((k) => k.label === 'Um NPC estiver caído')).toEqual({
      label: 'Um NPC estiver caído',
      disabled: true,
      hint: 'Ainda não há NPCs',
    });
  });

  it('um grupo nasce com uma condição; trocar o modo muda o "ou" em "nenhuma"', async () => {
    const { choose, last } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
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

  it('dentro do grupo se acrescenta condição e outro grupo, e no segundo nível não há "+ grupo"', async () => {
    const { choose, last, tree } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “todas estas”');
    await choose('Acrescentar condição', 'O turno for tal'); // a de dentro do grupo vem primeiro na página
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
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
    const groupAdds = groupsOf(tree())
      .slice(2)
      .flatMap((group) => allByRole(group, 'button', 'Acrescentar grupo'));
    expect(groupAdds.length).toBe(0);
  });

  it('a última condição de um grupo não sai (tira-se o grupo), e o × do grupo tira tudo', async () => {
    const { tree, last, settle, answer, choose } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
    const inner = byRole(groupsOf(tree())[1] as HTMLElement, 'button', 'Tirar a condição 1');
    expect(inner?.getAttribute('aria-disabled')).toBe('true');
    expect(tree().textContent).toContain('Para tirar esta, tire o grupo.');
    const note = tree().querySelector(`#${inner?.getAttribute('aria-describedby')}`);
    expect(note?.textContent).toContain('tire o grupo');
    byRole(tree(), 'button', 'Tirar o grupo 1')?.click();
    await settle();
    await answer();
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
    const { tree, choose, last } = await openBeats(campaign);
    expect(tree().textContent).toContain('ao menos uma destas');
    expect(groupsOf(tree())[1]?.querySelector('dv-rule-condition')).not.toBeNull();
    await choose('Acrescentar condição', 'O grupo estiver num lugar', 1);
    expect(last().beats[0]?.activate_when[0]).toEqual(group);
  });

  it('o fato também monta as condições de revelar por lacunas', async () => {
    const { root, click, settle, answer, validations } = await open('/c/c/roteiro', {
      campaign: { ...hostCampaign, id: 'c' },
    });
    await click('a[href="/c/c/roteiro/fatos"]');
    (root().querySelectorAll('dv-facts-section summary')[0] as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    const tree = root().querySelector('dv-facts-section dv-condition-tree') as HTMLElement;
    expect(tree.textContent).toContain('Condições para revelar');
    byRole(tree, 'button', 'Acrescentar condição')?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    choicesOpen()
      .find((b) => b.querySelector('span')?.textContent?.trim() === 'Um NPC estiver caído')
      ?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    await answer();
    expect(validations.at(-1)?.facts[0]?.reveal_when).toEqual([
      { kind: 'npc_down', npc_id: 'ferreiro' },
    ]);
  });

  it('"marco concluído" nasce no outro marco, nunca no próprio', async () => {
    const { choose, last } = await openBeats();
    await choose('Acrescentar condição', 'Um marco estiver concluído');
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'beat_done', beat_id: 'altar' }]);
  });

  it('sem outro marco, "marco concluído" vem desabilitado com o motivo', async () => {
    const only = hostCampaign.beats[0] as Campaign['beats'][number];
    const { sheetChoices } = await openBeats({ ...hostCampaign, id: 'c', beats: [only] });
    const kinds = await sheetChoices('Acrescentar condição');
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
      const lines = (groupsOf(tree())[1] as HTMLElement).querySelectorAll('dv-rule-condition');
      expect(lines[0]?.textContent).not.toContain("npc 'ferreiro' não existe");
      expect(lines[1]?.textContent).toContain("npc 'ferreiro' não existe");
      expect(lines[1]?.querySelector('button[aria-invalid="true"]')).not.toBeNull();
    });
  }

  it('trocar para "nem todas estas" e de volta para "todas estas" mantém as de dentro, e o verbo concorda', async () => {
    const { choose, last, tree } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
    await choose('Acrescentar condição', 'O turno for tal');
    expect(accessibleName(groupsOf(tree())[1] as HTMLElement)).toContain('valer:');
    await choose('Como se juntam', 'nem todas estas');
    const inside = [
      { kind: 'at_location', location_id: 'vila' },
      { kind: 'turn_at_least', turn: 1 },
    ];
    expect(last().beats[0]?.activate_when).toEqual([
      { kind: 'not', condition: { kind: 'all', of: inside } },
    ]);
    expect(accessibleName(groupsOf(tree())[1] as HTMLElement)).toContain('valerem:');
    await choose('Como se juntam', 'todas estas');
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'all', of: inside }]);
  });

  it('tocar no × bloqueado da última condição do grupo não muda nada', async () => {
    const { tree, choose, settle, answer, validations } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
    const count = validations.length;
    byRole(groupsOf(tree())[1] as HTMLElement, 'button', 'Tirar a condição 1')?.click();
    await settle();
    await answer();
    expect(validations.length).toBe(count);
  });

  it('tirar um grupo oferece desfazer, e desfazer o põe de volta', async () => {
    const { tree, choose, settle, answer, last, root, text } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
    byRole(tree(), 'button', 'Tirar o grupo 1')?.click();
    await settle();
    await answer();
    expect(last().beats[0]?.activate_when).toEqual([]);
    expect(text()).toContain('Grupo tirado, com a condição dele.');
    Array.from(root().querySelectorAll<HTMLButtonElement>('dv-notice button'))
      .find((b) => b.textContent?.trim() === 'Desfazer')
      ?.click();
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
    const { tree, choose, last } = await openBeats(campaign);
    expect(tree().textContent).toContain('mais fundo do que a tela monta, com 1 condição');
    expect(groupsOf(tree()).length).toBeLessThanOrEqual(3); // a lista, o grupo e um só grupo dentro dele
    await choose('Acrescentar condição', 'O turno for tal', 2); // a lista de fora vem por último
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
    const { tree, choose, last, settle, answer, text } = await openBeats(campaign);
    expect(tree().textContent).toContain('um “não” dentro de outro');
    expect(tree().querySelector('dv-rule-condition')).toBeNull();
    await choose('Acrescentar condição', 'O turno for tal');
    expect(last().beats[0]?.activate_when).toEqual([twice, { kind: 'turn_at_least', turn: 1 }]);
    (tree().querySelector('button[aria-label="Tirar a condição 1"]') as HTMLButtonElement).click();
    await settle();
    await answer();
    expect(last().beats[0]?.activate_when).toEqual([{ kind: 'turn_at_least', turn: 1 }]);
    expect(text()).toContain('Combinação tirada.');
  });

  it('tirar a do meio tira só ela e leva o foco ao × da que ocupou o lugar; num grupo, ao × da cabeça dele', async () => {
    const turns = [1, 2, 3].map((turn) => ({ kind: 'turn_at_least' as const, turn }));
    const campaign = {
      ...hostCampaign,
      id: 'c',
      beats: hostCampaign.beats.map((b, i) => (i === 0 ? { ...b, activate_when: turns } : b)),
    } as Campaign;
    const { tree, settle, answer, last, choose } = await openBeats(campaign);
    (tree().querySelector('button[aria-label="Tirar a condição 2"]') as HTMLButtonElement).click();
    await settle();
    await answer();
    await settle();
    expect(last().beats[0]?.activate_when).toEqual([turns[0], turns[2]]);
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Tirar a condição 2');
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
    (tree().querySelector('button[aria-label="Tirar a condição 2"]') as HTMLButtonElement).click();
    await settle();
    await answer();
    await settle();
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Tirar o grupo 2');
  });

  it('dentro de um grupo, o foco vai à linha nova do grupo, não da lista de fora', async () => {
    const { tree, choose, settle } = await openBeats();
    await choose('Acrescentar grupo', 'Um grupo de “ao menos uma destas”');
    await choose('Acrescentar condição', 'O turno for tal');
    await settle();
    const rows = (groupsOf(tree())[1] as HTMLElement).querySelectorAll('dv-rule-condition');
    expect(rows[1]?.contains(document.activeElement)).toBe(true);
  });

  it('a lista e cada grupo são grupos com nome para o leitor de tela', async () => {
    const { tree, choose } = await openBeats();
    const list = tree().querySelector('[role="group"]');
    const name = tree().querySelector(`#${list?.getAttribute('aria-labelledby')}`);
    expect(name?.textContent).toBe('Condições para começar');
    await choose('Acrescentar grupo', 'Um grupo de “nenhuma destas”');
    const group = groupsOf(tree())[1];
    const head = tree().querySelector(`#${group?.getAttribute('aria-labelledby')}`);
    expect(head?.textContent).toContain('nenhuma destas');
  });

  it('no fato também não há "essa pessoa"', async () => {
    const { root, click, settle, answer } = await open('/c/c/roteiro', {
      campaign: { ...hostCampaign, id: 'c', resources: [resource('FE', 'Fé', 'all')] },
    });
    await click('a[href="/c/c/roteiro/fatos"]');
    (root().querySelectorAll('dv-facts-section summary')[0] as HTMLElement).click();
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    const tree = root().querySelector('dv-facts-section dv-condition-tree') as HTMLElement;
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
    await tap('Acrescentar condição', 'Alguém tiver um tanto de um recurso');
    const who = await tap('Quem');
    expect(
      who
        .find((c) => c.querySelector('span')?.textContent?.trim() === 'essa pessoa')
        ?.getAttribute('aria-disabled'),
    ).toBe('true');
  });
});
