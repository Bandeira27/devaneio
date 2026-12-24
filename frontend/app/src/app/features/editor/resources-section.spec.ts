import type { Campaign, Resource, Rule } from '@contract/api_responses';
import { hostCampaign, rulesView } from '../../testing/fixtures';
import { issue, open } from './editor.testing';

const stress: Resource = {
  id: 'ESTRESSE',
  name: 'Estresse',
  description: '',
  min: 0,
  max: 10,
  default: 0,
  visible_to: 'all',
};

const estafa: Rule = {
  id: 'estafa',
  name: 'Estafa',
  description: '',
  on: { event: 'turn_end' },
  when: [],
  do: [
    {
      effect: 'change_resource',
      target: 'each_character',
      npc_id: null,
      resource: 'ESTRESSE',
      by: '-ESTRESSE / 2',
    },
  ],
  cycle_ack: null,
};

const withStress: Campaign = { ...hostCampaign, id: 'c', resources: [stress], rules: [estafa] };

/** Abre o roteiro na seção de Recursos, com o primeiro recurso aberto se houver. */
async function openResources(campaign: Campaign = withStress) {
  const app = await open('/c/c/roteiro/recursos', { campaign });
  await app.click('a[href="/c/c/roteiro/recursos"]');
  const summary = app.root().querySelector<HTMLElement>('dv-resources-section summary');
  summary?.click();
  await app.settle();
  const section = () => app.root().querySelector('dv-resources-section') as HTMLElement;
  const field = <T extends Element>(selector: string, n = 0): T =>
    section().querySelectorAll<T & Element>(selector)[n] as T;
  /** Escreve num campo e espera a conferência. */
  const write = async (input: HTMLInputElement, value: string, event = 'input') => {
    input.value = value;
    input.dispatchEvent(new Event(event));
    await app.settle();
    await app.answer();
  };
  return { ...app, section, field, write, last: () => app.validations.at(-1) as Campaign };
}

describe('Editor de campanhas: recursos', () => {
  it('o menu tem Recursos; um recurso novo ganha o nome nas fórmulas a partir do nome', async () => {
    const { section, button, settle, answer, field, write, last } = await openResources({
      ...hostCampaign,
      id: 'c',
    });
    expect(section().textContent).toContain('O sistema Devaneio Básico não tem recursos');
    expect(section().textContent).toContain('Ainda não há recursos nesta campanha.');
    button('Acrescentar recurso')?.click();
    await settle();
    await answer();
    expect(last().resources).toEqual([{ ...stress, id: 'NOVO_RECURSO', name: 'Novo recurso' }]);
    await write(field<HTMLInputElement>('input[type="text"]'), 'Pontos de Fé');
    expect(last().resources[0]).toMatchObject({ id: 'PONTOS_DE_FE', name: 'Pontos de Fé' });
  });

  it('acrescentar dois seguidos não cria nomes repetidos, e o foco vai ao nome do novo', async () => {
    const { button, settle, answer, validations } = await open('/c/c/roteiro/recursos', {
      campaign: { ...hostCampaign, id: 'c' },
    });
    button('Acrescentar recurso')?.focus();
    button('Acrescentar recurso')?.click();
    await settle();
    expect((document.activeElement as HTMLInputElement).value).toBe('Novo recurso');
    button('Acrescentar recurso')?.click();
    await settle();
    await answer();
    expect(validations.at(-1)?.resources.map((r) => r.name)).toEqual([
      'Novo recurso',
      'Novo recurso 2',
    ]);
  });

  it('um nome que já é de um atributo do sistema não é tomado: ganha _2', async () => {
    const { button, settle, answer, field, write, last } = await openResources({
      ...hostCampaign,
      id: 'c',
    });
    button('Acrescentar recurso')?.click();
    await settle();
    await answer();
    await write(field<HTMLInputElement>('input[type="text"]'), 'For');
    expect(last().resources[0]?.id).toBe('FOR_2'); // FOR é atributo do sistema
  });

  it('mínimo, máximo e começo vão para a campanha; começo fora do intervalo diz o problema na hora', async () => {
    const { field, write, last, section, validations, settle } = await openResources();
    const start = () => field<HTMLInputElement>('input[type="number"]', 2);
    await write(field<HTMLInputElement>('input[type="number"]', 1), '5');
    expect(last().resources[0]).toMatchObject({ min: 0, max: 5 });
    await write(field<HTMLInputElement>('input[type="number"]', 2), '7');
    expect(last().resources[0]?.default).toBe(7);
    expect(start().closest('dv-field')?.textContent).toContain('Fora de 0 a 5.');
    expect(section().textContent).toContain('Acerte os números acima para ver como fica.');
    const count = validations.length;
    await write(start(), '');
    await write(start(), '2.5');
    expect(validations.length).toBe(count); // vazio e não inteiro não mudam nada
    start().dispatchEvent(new Event('blur'));
    await settle();
    expect(start().value).toBe('7'); // ao sair, o campo mostra o valor guardado
  });

  it('esconder um recurso que uma regra usa avisa o que vai dar erro', async () => {
    const { field, section, settle, answer, last } = await openResources();
    expect(section().textContent).toContain('Regra Estafa');
    const owner = field<HTMLInputElement>('input[type="radio"]', 1);
    owner.click();
    await settle();
    await answer();
    expect(last().resources[0]?.visible_to).toBe('owner');
    expect(section().querySelector('dv-notice')?.textContent).toContain(
      'Usam Estresse: regra Estafa',
    );
    expect(section().textContent).toContain('Só o jogador de cada personagem e você veem o valor.');
  });

  it('trocar o nome nas fórmulas à mão confere o formato e o sistema, e leva as regras junto', async () => {
    const { field, write, section, last, validations } = await openResources();
    const id = field<HTMLInputElement>('input[type="text"]', 1);
    const count = validations.length;
    await write(id, 'tensão', 'change');
    expect(section().textContent).toContain('Use letras maiúsculas sem acento');
    expect(id.value).toBe('ESTRESSE');
    await write(id, 'FOR', 'change');
    expect(section().textContent).toContain('Esse nome já é de um atributo ou recurso do sistema.');
    expect(validations.length).toBe(count); // recusado não muda a campanha
    await write(id, 'TENSAO', 'change');
    expect(last().resources[0]?.id).toBe('TENSAO');
    expect(last().rules[0]?.do[0]).toMatchObject({ resource: 'TENSAO', by: '-TENSAO / 2' });
  });

  it('as frases do servidor sobre o recurso aparecem dentro dele', async () => {
    const message = "resources: id duplicado 'ESTRESSE' (2 vezes)";
    const hidden =
      "regra 'estafa' (campanha), efeito 1: fórmula usa 'ESTRESSE', que nem todos veem; o resultado o revelaria";
    const { section, field, settle, answer } = await openResources();
    const description = field<HTMLTextAreaElement>('textarea');
    description.value = 'O peso do que o grupo viu.';
    description.dispatchEvent(new Event('input')); // uma edição qualquer pede a conferência
    await settle();
    const collision = "resources: id 'ESTRESSE' é também um atributo do sistema";
    const other = "regra 'x' (campanha): recurso 'ESTRESSE_2' não existe";
    await answer({
      rules: [],
      cycles: [],
      actions: [],
      ok: false,
      errors: [
        issue('', message, { about: [{ kind: 'resource', id: 'ESTRESSE' }] }),
        issue('', collision, { about: [{ kind: 'resource', id: 'ESTRESSE' }] }),
        issue('rules.1', other),
        issue('rules.0.do.0', hidden, {
          about: [
            { kind: 'resource', id: 'ESTRESSE' },
            { kind: 'rule', id: 'estafa' },
          ],
        }),
      ],
      findings: [],
    });
    expect(section().textContent).toContain(message);
    expect(section().textContent).not.toContain(hidden); // o aviso da tela já diz isso em palavras
    expect(section().textContent).toContain(collision);
    expect(section().textContent).not.toContain(other); // é de outro recurso
  });

  it('um recurso só com valor inicial de NPC pode ser escondido sem aviso', async () => {
    const { field, section, settle, answer } = await openResources({
      ...hostCampaign,
      id: 'c',
      resources: [stress],
      npcs: hostCampaign.npcs.map((n, i) => (i === 0 ? { ...n, resources: { ESTRESSE: 2 } } : n)),
    });
    field<HTMLInputElement>('input[type="radio"]', 1).click();
    await settle();
    await answer();
    expect(section().textContent).toContain('Valor inicial de Bram');
    expect(section().textContent).not.toContain('Usam Estresse');
  });

  it('remover um recurso que só regras usam não fala de NPCs', async () => {
    const { section, settle, answer, text } = await openResources();
    (section().querySelector('button[aria-label^="Remover"]') as HTMLButtonElement).click();
    await settle();
    await answer();
    expect(text()).toContain('As regras e condições que o usam ficam com erro');
    expect(text()).not.toContain('Os valores iniciais dos NPCs saem junto.');
  });

  it('remover diz o que some junto e dá para desfazer', async () => {
    const campaign = {
      ...withStress,
      npcs: withStress.npcs.map((n, i) => (i === 0 ? { ...n, resources: { ESTRESSE: 2 } } : n)),
    };
    const { root, section, settle, answer, last, text } = await openResources(campaign);
    (section().querySelector('button[aria-label^="Remover"]') as HTMLButtonElement).click();
    await settle();
    await answer();
    expect(last().resources).toEqual([]);
    expect(last().npcs[0]?.resources).toEqual({});
    expect(text()).toContain('Os valores iniciais dos NPCs saem junto.');
    expect(text()).toContain('As regras e condições que o usam ficam com erro');
    Array.from(root().querySelectorAll<HTMLButtonElement>('dv-notice button'))
      .find((b) => b.textContent?.trim() === 'Desfazer')
      ?.click();
    await settle();
    await answer();
    expect(last().resources).toEqual([stress]);
  });

  it('a ficha do NPC dá o valor inicial de cada recurso; vazio volta ao padrão', async () => {
    const { root, click, settle, answer, validations } = await open('/c/c/roteiro', {
      campaign: withStress,
    });
    await click('a[href="/c/c/roteiro/npcs"]');
    await click('a[href="/c/c/roteiro/npcs/0"]');
    await settle();
    expect(root().querySelector('dv-item-page')?.textContent).toContain('Vazio: começa em 0.');
    const start = root().querySelector<HTMLInputElement>(
      'dv-item-page input[type="number"]',
    ) as HTMLInputElement;
    start.value = '3';
    start.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(validations.at(-1)?.npcs[0]?.resources).toEqual({ ESTRESSE: 3 });
    const count = validations.length;
    start.value = '1.5';
    start.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(validations.length).toBe(count); // não inteiro não muda nada
    start.value = '';
    start.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(validations.at(-1)?.npcs[0]?.resources).toEqual({});
  });

  it('na ficha do NPC, os recursos do sistema vêm antes dos da campanha, com o padrão do sistema', async () => {
    const rules = {
      ...rulesView(),
      resources: [
        { id: 'MANA', name: 'Mana', description: '', min: 0, max: 5, visible_to: 'all' as const },
      ],
    };
    const { root, click, settle } = await open('/c/c/roteiro', { campaign: withStress, rules });
    await click('a[href="/c/c/roteiro/npcs"]');
    await click('a[href="/c/c/roteiro/npcs/0"]');
    await settle();
    const npcs = root().querySelector('dv-item-page') as HTMLElement;
    const labels = Array.from(npcs.querySelector('.starts')?.querySelectorAll('label') ?? []).map(
      (l) => l.textContent?.trim(),
    );
    expect(labels).toEqual(['Mana (de 0 a 5)', 'Estresse (de 0 a 10)']);
    expect(npcs.textContent).toContain('Vazio: começa no padrão do sistema.');
  });

  it('as frases do servidor sobre um NPC aparecem dentro dele', async () => {
    const message = "npc 'ferreiro': ESTRESSE = 12 fora de [0, 10]";
    const { root, click, settle, answer } = await open('/c/c/roteiro', {
      campaign: withStress,
      report: {
        rules: [],
        cycles: [],
        actions: [],
        ok: false,
        errors: [issue('', message, { about: [{ kind: 'npc', id: 'ferreiro' }] })],
        findings: [],
      },
    });
    await click('a[href="/c/c/roteiro/npcs"]');
    await click('a[href="/c/c/roteiro/npcs/0"]');
    await settle();
    await answer();
    expect(root().querySelector('dv-item-page')?.textContent).toContain(message);
  });

  it('a regra que só muda o recurso continua valendo com ele escondido: sem aviso', async () => {
    const onlyChanges: Rule = {
      ...estafa,
      do: [{ ...estafa.do[0], by: '1' } as Rule['do'][number]],
    } as Rule;
    const { field, section, settle, answer } = await openResources({
      ...withStress,
      rules: [onlyChanges],
    });
    field<HTMLInputElement>('input[type="radio"]', 1).click();
    await settle();
    await answer();
    expect(section().textContent).toContain('Regra Estafa');
    expect(section().textContent).not.toContain('Usam Estresse');
  });

  it('na ficha do NPC: fora dos limites diz na hora, e o valor que não vale volta ao sair', async () => {
    const campaign = {
      ...withStress,
      npcs: withStress.npcs.map((n, i) => (i === 0 ? { ...n, resources: { ESTRESSE: 3 } } : n)),
    };
    const { root, click, settle, answer } = await open('/c/c/roteiro', { campaign });
    await click('a[href="/c/c/roteiro/npcs"]');
    await click('a[href="/c/c/roteiro/npcs/0"]');
    await settle();
    const start = root().querySelector<HTMLInputElement>(
      'dv-item-page input[type="number"]',
    ) as HTMLInputElement;
    start.value = '1.5';
    start.dispatchEvent(new Event('input'));
    start.dispatchEvent(new Event('blur'));
    await settle();
    expect(start.value).toBe('3');
    start.value = '12';
    start.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(start.closest('dv-field')?.textContent).toContain('Fora de 0 a 10.');
  });

  it('o valor de um recurso que não existe mais aparece no NPC e dá para tirar', async () => {
    const campaign = {
      ...withStress,
      npcs: withStress.npcs.map((n, i) =>
        i === 0 ? { ...n, resources: { ESTRESSE: 3, FE: 1 } } : n,
      ),
    };
    const { root, click, settle, answer, validations } = await open('/c/c/roteiro', { campaign });
    await click('a[href="/c/c/roteiro/npcs"]');
    await click('a[href="/c/c/roteiro/npcs/0"]');
    await settle();
    expect(root().querySelector('dv-item-page')?.textContent).toContain(
      'FE = 1: esse recurso não existe mais nesta campanha.',
    );
    root().querySelector<HTMLButtonElement>('button[aria-label="Tirar o valor de FE"]')?.click();
    await settle();
    await answer();
    expect(validations.at(-1)?.npcs[0]?.resources).toEqual({ ESTRESSE: 3 });
  });
});
