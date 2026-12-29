import type { Campaign, Resource, Rule, ValidationReport } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { issue, open } from './editor.testing';
import { allByRole, byRole, openSheet } from '../../testing/query';

/** As escolhas da folha aberta (cada uma se diz pressionada ou não). */
const choicesOpen = (): HTMLButtonElement[] =>
  allByRole(openSheet() as HTMLElement, 'button').filter((b) =>
    b.hasAttribute('aria-pressed'),
  ) as HTMLButtonElement[];

/** O número da linha `n` do roteiro: o cabo dela. */
const lineOf = (section: HTMLElement, n: number): HTMLElement =>
  allByRole(section, 'button').find((b) =>
    new RegExp(`^Linha ${n}(,|$)`).test(b.getAttribute('aria-label') ?? ''),
  ) as HTMLElement;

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
  on: { event: 'resource_changed', resource: 'ESTRESSE', direction: 'up' },
  when: [],
  do: [
    { effect: 'change_resource', target: 'actor', npc_id: null, resource: 'ESTRESSE', by: '-5' },
  ],
  otherwise: [],
  cycle_ack: null,
};

const PHRASE = 'Quando alguém ganhar Estresse, essa pessoa perde 5 de Estresse.';
const campaign: Campaign = { ...hostCampaign, id: 'c', resources: [stress], rules: [estafa] };

/** O que o servidor responde: a frase da Estafa e, se pedido, o ciclo e os erros. */
function report(over: Partial<ValidationReport> = {}): ValidationReport {
  return {
    ok: true,
    errors: [],
    findings: [],
    rules: [{ id: 'estafa', name: 'Estafa', origin: 'campaign', phrase: PHRASE }],
    cycles: [],
    actions: [],
    ...over,
  };
}

/** Abre o roteiro na seção de regras, e com `rule` já na tela da primeira regra. */
async function openRules(
  options: { report?: ValidationReport; rule?: boolean; campaign?: Campaign } = {},
) {
  const app = await open('/c/c/roteiro/regras', {
    campaign: options.campaign ?? campaign,
    report: options.report ?? report(),
  });
  await app.click('a[href="/c/c/roteiro/regras"]');
  if (options.rule) {
    await app.click('a[href="/c/c/roteiro/regras/0"]');
  }
  const section = () => app.root().querySelector('dv-item-page, dv-rules-section') as HTMLElement;
  const last = () => app.validations.at(-1) as Campaign;
  /** Abre a lacuna pelo começo do nome acessível e toca na escolha da folha. */
  const choose = async (blank: string, choice: string) => {
    const button = allByRole(section(), 'button').find((b) =>
      b.getAttribute('aria-label')?.startsWith(blank),
    );
    button?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
    choicesOpen()
      .find((b) => b.querySelector('span')?.textContent?.trim() === choice)
      ?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await app.settle();
    await app.answer();
  };
  /** Escreve uma linha no fim de uma parte ("condição", "efeito"). */
  const add = async (part: string, label: string) => {
    byRole(section(), 'button', `+ ${part}`)?.click();
    await app.settle();
    allByRole(section(), 'option')
      .find((o) => o.textContent?.trim() === label)
      ?.click();
    await app.settle();
    await app.answer();
  };
  /** Mostra os comandos da linha `n` (de 1) e toca num deles. */
  const command = async (n: number, name: string) => {
    lineOf(section(), n).click();
    await app.settle();
    byRole(lineOf(section(), n).closest('li') as HTMLElement, 'button', name)?.click();
    await app.settle();
    await app.answer();
  };
  const labels = () => allByRole(section(), 'button').map((b) => b.getAttribute('aria-label'));
  return { ...app, section, last, choose, labels, add, command };
}

describe('Editor de campanhas: regras', () => {
  it('a lista tem as regras com a frase do servidor e a frase do sistema', async () => {
    const { section, text } = await openRules();
    expect(text()).toContain('Regras');
    expect(section().textContent).toContain('1. Estafa');
    expect(section().textContent).toContain(PHRASE);
    expect(section().textContent).not.toContain('O sistema'); // ele não tem regras: não há o que dizer
    expect(section().textContent).not.toContain('Precisa de atenção');
  });

  it('um ciclo sem confirmar marca a regra na lista', async () => {
    const { section } = await openRules({
      report: report({ ok: false, cycles: [{ rules: ['estafa'], confirmed: false }] }),
    });
    expect(section().textContent).toContain('Precisa de atenção');
  });

  it('um erro com o caminho da regra a marca na lista, mesmo sem citar o id dela', async () => {
    const message = "este gatilho não tem 'essa pessoa' (quem o evento afeta)";
    const { section } = await openRules({
      report: report({ ok: false, errors: [issue('rules.0', message)] }),
    });
    expect(section().textContent).toContain('Precisa de atenção');
  });

  it('um erro de outra regra não marca esta', async () => {
    const { section } = await openRules({
      report: report({
        ok: false,
        errors: [issue('rules.1.do.0', 'fórmula inválida')],
      }),
    });
    expect(section().textContent).not.toContain('Precisa de atenção');
  });

  it('um erro de ciclo na lista diz quem está na roda pelo campo rules, não pela frase', async () => {
    const { text } = await openRules({
      report: report({
        ok: false,
        cycles: [{ rules: ['estafa'], confirmed: false }],
        errors: [
          issue('rules.0', 'qualquer frase', {
            kind: 'rule_cycle',
            rules: ['estafa', 'do-sistema'],
          }),
        ],
      }),
    });
    expect(text()).toContain('Regras em ciclo (“Estafa”)');
    expect(text()).not.toContain('qualquer frase');
  });

  it('uma confirmação velha vira a frase própria, sem depender do texto do servidor', async () => {
    const { text } = await openRules({
      report: report({
        ok: false,
        errors: [issue('rules.0', 'qualquer frase', { kind: 'rule_ack_stale', rules: ['estafa'] })],
      }),
    });
    expect(text()).toContain('A regra confirma um ciclo que não existe mais');
  });

  it('"Nova regra" acrescenta uma regra com efeito e abre a tela dela', async () => {
    const { button, settle, answer, last, section } = await openRules();
    button('Nova regra')?.click();
    await settle();
    await answer();
    expect(last().rules.map((r) => r.id)).toEqual(['estafa', 'nova-regra']);
    expect(last().rules[1]?.do).toHaveLength(1);
    expect(byRole(section(), 'heading', 'Nova regra')).not.toBeNull();
    // O nome nasce selecionado: digitar já o troca.
    const name = document.activeElement as HTMLInputElement;
    expect([name.value, name.selectionEnd]).toEqual(['Nova regra', 10]);
  });

  it('trocar o gatilho para um que não afeta ninguém marca "essa pessoa" com o motivo', async () => {
    const { choose, last, labels, section } = await openRules({ rule: true });
    expect(labels()).toContain('Quem: essa pessoa');
    await choose('Quando:', 'O turno acabar');
    expect(last().rules[0]?.on).toEqual({ event: 'turn_end' });
    const who = allByRole(section(), 'button').find(
      (b) => b.getAttribute('aria-label') === 'Quem: essa pessoa',
    );
    expect(who?.getAttribute('aria-invalid')).toBe('true');
    expect(section().textContent).toContain('este gatilho não afeta ninguém'); // escrito, não só cor
  });

  it('acrescentar uma condição põe a padrão do tipo, e ela se apaga', async () => {
    const { add, last, command } = await openRules({ rule: true });
    await add('condição', 'O turno for tal');
    expect(last().rules[0]?.when).toEqual([{ kind: 'turn_at_least', turn: 1 }]);
    await command(3, 'Apagar');
    expect(last().rules[0]?.when).toEqual([]);
  });

  it('o sentido "perde" mora no sinal, e o quanto se escreve sem ele', async () => {
    const { choose, last, section, settle, answer } = await openRules({ rule: true });
    const amount = section().querySelector('dv-blank-field input') as HTMLInputElement;
    expect(amount.value).toBe('5');
    amount.value = 'FOR + 1';
    amount.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(last().rules[0]?.do[0]).toMatchObject({ by: '-(FOR + 1)' });
    await choose('Sentido', 'ganha');
    expect(last().rules[0]?.do[0]).toMatchObject({ by: 'FOR + 1' });
  });

  it('o erro do servidor sobre o quanto de um efeito fica no próprio campo, e não se repete em cima', async () => {
    const message =
      "regra 'estafa' (campanha), efeito 1: fórmula usa 'XYZ', que não é atributo nem recurso";
    const { section } = await openRules({
      rule: true,
      report: report({
        ok: false,
        errors: [
          issue('rules.0.do.0', message, {
            detail: "fórmula usa 'XYZ', que não é atributo nem recurso",
          }),
        ],
      }),
    });
    const amount = section().querySelector('dv-blank-field input') as HTMLInputElement;
    expect(amount.getAttribute('aria-invalid')).toBe('true');
    const why = section().querySelector(`#${amount.getAttribute('aria-describedby')}`);
    expect(why?.textContent).toBe("fórmula usa 'XYZ', que não é atributo nem recurso");
    expect(section().querySelector('dv-item-problems')?.textContent ?? '').not.toContain(
      'fórmula usa',
    );
  });

  it('o último efeito não sai, e a tela diz por quê', async () => {
    const { section, command, last } = await openRules({ rule: true });
    await command(4, 'Apagar');
    expect(last().rules[0]?.do).toHaveLength(1);
    expect(section().textContent).toContain('Toda regra precisa de um efeito.');
  });

  it('um ciclo pede a confirmação e o motivo, que vão para a regra', async () => {
    const { section, settle, answer, last } = await openRules({
      rule: true,
      report: report({ ok: false, cycles: [{ rules: ['estafa'], confirmed: false }] }),
    });
    expect(section().textContent).toContain('Esta regra dispara a si mesma.');
    const check = section().querySelector('input[type="checkbox"]') as HTMLInputElement;
    check.checked = true;
    check.dispatchEvent(new Event('change'));
    await settle();
    await answer();
    // Sem motivo, a confirmação não vai à regra (o servidor não a aceita): só o campo do motivo abre.
    expect(last().rules[0]?.cycle_ack).toBeNull();
    expect(section().textContent).toContain('Diga por que o ciclo para.');
    const reason = section().querySelector('dv-rule-cycle textarea') as HTMLTextAreaElement;
    reason.value = 'Baixa o Estresse e para.';
    reason.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(last().rules[0]?.cycle_ack).toEqual({
      cycle: ['estafa'],
      reason: 'Baixa o Estresse e para.',
    });
  });

  it('remover a regra volta à lista e dá para desfazer', async () => {
    const { button, root, settle, answer, last, text } = await openRules({ rule: true });
    button('Remover regra')?.click();
    await settle();
    await answer();
    expect(last().rules).toEqual([]);
    expect(text()).toContain('Ainda não há regras.');
    Array.from(root().querySelectorAll<HTMLButtonElement>('dv-notice button'))
      .find((b) => b.textContent?.trim() === 'Desfazer')
      ?.click();
    await settle();
    await answer();
    expect(last().rules.map((r) => r.id)).toEqual(['estafa']);
  });

  it('a confirmação de outro ciclo (as regras mudaram) não deixa a caixa marcada', async () => {
    const stale: Campaign = {
      ...campaign,
      rules: [{ ...estafa, cycle_ack: { cycle: ['estafa'], reason: 'x' } }],
    };
    const { section } = await openRules({
      rule: true,
      campaign: stale,
      report: report({ ok: false, cycles: [{ rules: ['estafa', 'outra'], confirmed: false }] }),
    });
    expect((section().querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(
      false,
    );
    expect(section().textContent).toContain('A confirmação desta regra era de outro ciclo');
  });

  it('um ciclo já confirmado em outra regra diz onde, sem pedir de novo', async () => {
    const outra: Rule = {
      ...estafa,
      id: 'outra',
      name: 'Outra',
      otherwise: [],
      cycle_ack: { cycle: ['estafa', 'outra'], reason: 'para' },
    };
    const { section } = await openRules({
      rule: true,
      campaign: { ...campaign, rules: [estafa, outra] },
      report: report({ cycles: [{ rules: ['estafa', 'outra'], confirmed: true }] }),
    });
    expect(section().textContent).toContain('Estas regras se disparam em roda: esta regra');
    expect(section().textContent).toContain('O ciclo já está confirmado em “Outra”');
    expect(section().querySelector('input[type="checkbox"]')).toBeNull();
  });

  it('sem saber dos ciclos (a estrutura não se leu), a tela não diz que o ciclo sumiu', async () => {
    const acked: Campaign = {
      ...campaign,
      rules: [{ ...estafa, cycle_ack: { cycle: ['estafa'], reason: 'para' } }],
    };
    const { section } = await openRules({
      rule: true,
      campaign: acked,
      report: report({ ok: false, rules: null, cycles: null, actions: null }),
    });
    expect(section().textContent).not.toContain('não existe mais');
  });

  it('uma posição que não existe diz isso e leva de volta', async () => {
    const app = await open('/c/c/roteiro/regras', { campaign, report: report() });
    await app.click('a[href="/c/c/roteiro/regras"]');
    await app.router.navigateByUrl('/c/c/roteiro/regras/9');
    await app.settle();
    expect(app.text()).toContain('Esse item não existe mais.');
    expect(app.root().querySelector('a[href="/c/c/roteiro/regras"]')).not.toBeNull();
  });

  it('"nenhum personagem" e "nem todos" negam a condição de recurso; um NPC começa sem "não"', async () => {
    const { choose, add, last } = await openRules({ rule: true });
    await add('condição', 'Alguém tiver um tanto de um recurso ou atributo');
    await choose('Quem:', 'nenhum personagem');
    expect(last().rules[0]?.when[0]).toMatchObject({
      kind: 'not',
      condition: { kind: 'resource_at_least', who: 'any_character' },
    });
    await choose('Quem:', 'nem todos os personagens');
    expect(last().rules[0]?.when[0]).toMatchObject({
      kind: 'not',
      condition: { who: 'every_character' },
    });
    await choose('Quem:', 'Bram');
    expect(last().rules[0]?.when[0]).toMatchObject({
      kind: 'resource_at_least',
      who: 'npc',
      npc_id: 'ferreiro',
    });
  });

  it('mudar o humor nasce sobre o primeiro NPC', async () => {
    const { add, last } = await openRules({ rule: true });
    await add('efeito', 'Mudar o humor de um NPC');
    expect(last().rules[0]?.do[1]).toEqual({
      effect: 'change_disposition',
      target: 'npc',
      npc_id: 'ferreiro',
      by: '1',
    });
  });

  it('depois de acrescentar, o foco vai à linha nova; depois de apagar, ao lugar dela', async () => {
    const { add, command, section } = await openRules({ rule: true });
    await add('condição', 'O turno for tal');
    expect(lineOf(section(), 3).closest('li')?.contains(document.activeElement)).toBe(true);
    await command(3, 'Apagar');
    expect(document.activeElement).toBe(lineOf(section(), 3));
  });

  it('um "-" digitado no quanto troca o sentido em vez de sumir', async () => {
    const { last, section, settle, answer } = await openRules({ rule: true });
    const amount = section().querySelector('dv-blank-field input') as HTMLInputElement;
    amount.value = '-3';
    amount.dispatchEvent(new Event('input'));
    await settle();
    await answer();
    expect(last().rules[0]?.do[0]).toMatchObject({ by: '3' }); // era "perde 5": vira "ganha 3"
  });

  for (const [name, when, shownAbove] of [
    [
      'dentro de um grupo, a frase de "essa pessoa" fica só na lacuna',
      [
        {
          kind: 'any',
          of: [
            {
              kind: 'resource_at_least',
              who: 'actor',
              npc_id: null,
              resource: 'ESTRESSE',
              value: 1,
            },
          ],
        },
      ],
      false,
    ],
    [
      'num "não" de "não", que a tela não monta, a frase de "essa pessoa" aparece em cima',
      [
        {
          kind: 'not',
          condition: {
            kind: 'not',
            condition: {
              kind: 'resource_at_least',
              who: 'actor',
              npc_id: null,
              resource: 'ESTRESSE',
              value: 1,
            },
          },
        },
      ],
      true,
    ],
  ] as const) {
    it(name, async () => {
      const message =
        "regra 'estafa' (campanha): este gatilho não tem 'essa pessoa' (quem o evento afeta)";
      const { section } = await openRules({
        rule: true,
        campaign: {
          ...campaign,
          rules: [{ ...estafa, on: { event: 'turn_end' }, when: when as unknown as Rule['when'] }],
        },
        report: report({ ok: false, errors: [issue('rules.0', message)] }),
      });
      const above = section().querySelector('dv-item-problems')?.textContent ?? '';
      expect(above.includes("não tem 'essa pessoa'")).toBe(shownAbove);
    });
  }

  it('o gatilho "falar com" tem o NPC e o assunto dele, e trocar o NPC esquece o assunto', async () => {
    const withTopics: Campaign = {
      ...campaign,
      npcs: hostCampaign.npcs.map((n) =>
        n.id === 'ferreiro'
          ? {
              ...n,
              talk: {
                mode: 'lines',
                voice: '',
                topics: [
                  {
                    id: 'oficio',
                    label: 'O ofício',
                    text: 'Forjo.',
                    text_fail: '',
                    when: [],
                    once: true,
                    parley: false,
                    costs_action: false,
                    check: null,
                  },
                ],
              },
            }
          : n,
      ),
    };
    const { choose, labels, last } = await openRules({ rule: true, campaign: withTopics });
    await choose('Quando', 'Alguém falar com um NPC');
    expect(labels()).toContain('NPC: qualquer NPC');
    expect(labels().some((l) => l?.startsWith('Assunto'))).toBe(false);
    await choose('NPC', 'Bram');
    await choose('Assunto', '«O ofício»');
    expect(last().rules[0]?.on).toMatchObject({
      event: 'talk',
      npc_id: 'ferreiro',
      topic_id: 'oficio',
    });
    // O assunto não tem teste: o resultado não é oferecido.
    expect(labels().some((l) => l?.startsWith('Resultado'))).toBe(false);
    await choose('NPC', 'Vael');
    expect(last().rules[0]?.on).toMatchObject({ npc_id: 'monge', topic_id: null });
  });

  it('o resultado do teste só aparece depois de escolher um assunto que tenha teste', async () => {
    const tested: Campaign = {
      ...campaign,
      npcs: hostCampaign.npcs.map((n) =>
        n.id === 'ferreiro'
          ? {
              ...n,
              talk: {
                mode: 'lines',
                voice: '',
                topics: [
                  {
                    id: 'oficio',
                    label: 'O ofício',
                    text: 'Forjo.',
                    text_fail: 'Não.',
                    when: [],
                    once: true,
                    parley: false,
                    costs_action: false,
                    check: { skill: 'persuadir', difficulty: 'normal' },
                  },
                ],
              },
            }
          : n,
      ),
    } as Campaign;
    const { choose, labels, last } = await openRules({ rule: true, campaign: tested });
    await choose('Quando', 'Alguém falar com um NPC');
    // Qualquer NPC ou qualquer assunto: o resultado não tem de quê, e a conferência só reclamaria depois.
    expect(labels().some((l) => l?.startsWith('Resultado'))).toBe(false);
    await choose('NPC', 'Bram');
    expect(labels().some((l) => l?.startsWith('Resultado'))).toBe(false);
    await choose('Assunto', '«O ofício»');
    expect(labels().some((l) => l?.startsWith('Resultado'))).toBe(true);
    await choose('Resultado', 'passando no teste');
    expect(last().rules[0]?.on).toMatchObject({ topic_id: 'oficio', passed: true });
    // Voltar a "qualquer assunto" esquece o resultado: ele não valeria sem o assunto.
    await choose('Assunto', 'sobre qualquer assunto');
    expect(last().rules[0]?.on).toMatchObject({ topic_id: null, passed: null });
    expect(labels().some((l) => l?.startsWith('Resultado'))).toBe(false);
  });

  it('a cada mudança, o motivo de não finalizar fica como estava enquanto confere', async () => {
    const { section, root, settle, answer } = await openRules({
      rule: true,
      report: report({ ok: false, errors: [issue('rules.0', 'algo errado')] }),
    });
    const reason = () =>
      Array.from(root().querySelectorAll('header + p')).find((p) => p.textContent !== '');
    expect(reason()?.textContent).toContain('Corrija o erro');
    const amount = section().querySelector('dv-blank-field input') as HTMLInputElement;
    amount.value = '6';
    amount.dispatchEvent(new Event('input'));
    await settle();
    expect(reason()?.textContent).toContain('Corrija o erro'); // e não "Conferindo…", que sairia logo depois
    await answer(report());
    expect(reason()?.textContent ?? '').not.toContain('Corrija');
  });
});
