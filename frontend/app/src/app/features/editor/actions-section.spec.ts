import type { Action, Campaign, ValidationReport } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { issue, open } from './editor.testing';
import { allByRole, openSheet } from '../../testing/query';

/** As escolhas da folha aberta (cada uma se diz pressionada ou não). */
const choicesOpen = (): HTMLButtonElement[] =>
  allByRole(openSheet() as HTMLElement, 'button').filter((b) =>
    b.hasAttribute('aria-pressed'),
  ) as HTMLButtonElement[];

const feitico: Action = {
  id: 'feitico',
  name: 'Lançar feitiço',
  description: '',
  role: 'action',
  llm: true,
  param: 'npc',
  steps: [
    {
      effect: 'check',
      skill: 'investigar',
      difficulty: 'normal',
      on_pass: [{ effect: 'damage', target: 'param', npc_id: null, amount: '2', source: 'regra' }],
      on_fail: [],
    },
  ],
};

const PHRASE =
  'Lançar feitiço (alvo: um NPC daqui): testa Investigar (Normal); se passar, o alvo escolhido sofre 2 de dano.';
const campaign: Campaign = { ...hostCampaign, id: 'c', actions: [feitico] };

function report(over: Partial<ValidationReport> = {}): ValidationReport {
  return {
    ok: true,
    errors: [],
    findings: [],
    rules: [],
    cycles: [],
    actions: [{ id: 'feitico', name: 'Lançar feitiço', origin: 'campaign', phrase: PHRASE }],
    ...over,
  };
}

/** Abre o roteiro na seção de ações, e com `action` já na tela da primeira ação. */
async function openActions(options: { report?: ValidationReport; action?: boolean } = {}) {
  const app = await open('/c/c/roteiro/acoes', { campaign, report: options.report ?? report() });
  await app.click('a[href="/c/c/roteiro/acoes"]');
  if (options.action) {
    await app.click('a[href="/c/c/roteiro/acoes/0"]');
  }
  const section = () =>
    app.root().querySelector('dv-action-section, dv-actions-section') as HTMLElement;
  const last = () => app.validations.at(-1) as Campaign;
  const pick = async (blank: string, choice: string) => {
    const button = allByRole(section(), 'button').find(
      (b) => b.getAttribute('aria-label') === blank,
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
  return { ...app, section, last, pick };
}

describe('Editor de campanhas: ações', () => {
  it('a lista mostra a ação com quem a usa e a frase do servidor', async () => {
    const { section } = await openActions();
    expect(section().textContent).toContain('Lançar feitiço');
    expect(section().textContent).toContain('o mestre de IA pode propor');
    expect(section().textContent).toContain(PHRASE);
    expect(section().textContent).toContain('não tem ações');
  });

  it('um erro no caminho da ação a marca na lista', async () => {
    const { section } = await openActions({
      report: report({ ok: false, errors: [issue('actions.0.steps.0', 'passo 1: falta algo')] }),
    });
    expect(section().textContent).toContain('Precisa de atenção');
  });

  it('a tela da ação mostra os passos, os ramos e a frase', async () => {
    const { section } = await openActions({ action: true });
    expect(section().textContent).toContain('Ação: Lançar feitiço');
    expect(section().textContent).toContain('Passo 1:');
    expect(section().textContent).toContain('Se passar');
    expect(section().textContent).toContain('Se falhar');
    expect(section().textContent).toContain('Usados: 2');
    expect(section().textContent).toContain(PHRASE);
  });

  it('o erro de um passo aparece na lacuna dele e o da ação, no aviso', async () => {
    const { section } = await openActions({
      action: true,
      report: report({
        ok: false,
        errors: [
          issue('actions.0', 'uma ação do anfitrião não pode ser proposta pelo mestre de IA'),
          issue('actions.0.steps.0', 'passo 1: habilidade não existe', {
            detail: 'passo 1: habilidade não existe',
          }),
        ],
      }),
    });
    expect(section().textContent).toContain('Antes de gravar, resolva');
    expect(section().textContent).toContain('não pode ser proposta pelo mestre de IA');
  });

  it('"Nova ação" acrescenta uma ação e abre a tela dela', async () => {
    const { section, last, settle, answer } = await openActions();
    const create = Array.from(section().querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Nova ação'),
    );
    expect(create).toBeDefined();
    create?.click();
    await new Promise((resolve) => setTimeout(resolve));
    await settle();
    await answer();
    expect(last().actions.map((a) => a.name)).toContain('Nova ação');
  });

  it('trocar quem pode usar para o anfitrião desmarca o mestre de IA', async () => {
    const { section, last, answer, settle } = await openActions({ action: true });
    const host = Array.from(
      section().querySelectorAll<HTMLInputElement>('input[type="radio"]'),
    ).find((r) => r.value === 'host');
    host?.click();
    await settle();
    await answer();
    expect(last().actions[0]?.role).toBe('host');
    expect(last().actions[0]?.llm).toBe(false);
  });

  it('acrescentar um passo põe o passo na ação', async () => {
    const { last, pick, section } = await openActions({ action: true });
    expect(allByRole(section(), 'button', /^Acrescentar passo/).length).toBeGreaterThan(0);
    await pick('Acrescentar passo', 'Mover o grupo');
    expect(last().actions[0]?.steps.map((s) => s.effect)).toEqual(['check', 'move']);
  });

  it('tirar o último passo de uma ação não é possível', async () => {
    const { section, last } = await openActions({ action: true });
    const remove = section().querySelector<HTMLButtonElement>(
      'button[aria-label="Tirar o passo 1"]',
    );
    expect(remove?.getAttribute('aria-disabled') ?? String(remove?.disabled)).toBeTruthy();
    remove?.click();
    expect(last().actions[0]?.steps).toHaveLength(1);
  });
});
