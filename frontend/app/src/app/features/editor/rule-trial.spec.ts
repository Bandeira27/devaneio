import type { RuleTrialRequest } from '@contract/api_requests';
import type { Campaign, RuleTrialView } from '@contract/api_responses';
import { axeViolations } from '../../testing/axe';
import { allByRole, byRole } from '../../testing/query';
import {
  BRAM_KNOB,
  CHAINED,
  CHAINS,
  FAILS,
  FIRES,
  IMPOSSIBLE,
  ROLLS,
  STRESS_KNOB,
} from '../../testing/workspace/rule-trial';
import { OK, issue, open } from './editor.testing';

const campaign: Campaign = { ...CHAINED, id: 'c' };

/** O elemento com este papel e nome, que tem de existir. */
function find(...query: Parameters<typeof byRole>): HTMLElement {
  const found = byRole(...query);
  if (found === null) {
    throw new Error(`não achei: ${query.slice(1).join(' ')}`);
  }
  return found as HTMLElement;
}

/** Abre a regra "Medo da cripta" com o teste já aberto; `reply` responde ao pedido mais recente. */
async function openTrial(options: Partial<Parameters<typeof open>[1]> & { id?: string } = {}) {
  const id = options.id ?? 'c';
  const app = await open(`/c/${id}/roteiro/regras/2`, {
    campaign: { ...campaign, id },
    ...options,
  });
  const box = () => app.root().querySelector('dv-rule-trial') as HTMLElement;
  const toggle = async () => {
    const details = box().querySelector('details') as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    await app.settle();
  };
  const asks = () => app.http.match('/editor/rule-trial');
  const reply = async (answer: RuleTrialView | 'fail' = FIRES): Promise<RuleTrialRequest[]> => {
    const pending = asks();
    for (const request of pending) {
      if (answer === 'fail') {
        request.flush(
          { error: { code: 'internal', message: 'erro interno' } },
          { status: 500, statusText: 'x' },
        );
      } else {
        request.flush(answer);
      }
    }
    await app.settle();
    return pending.map((request) => request.request.body as RuleTrialRequest);
  };
  const press = async (name: string) => {
    find(box(), 'button', name).click();
    await app.settle();
  };
  return { ...app, box, toggle, asks, reply, press };
}

describe('Editor de campanhas: testar uma regra', () => {
  it('fechado não pede nada; aberto testa a regra como ela está', async () => {
    const { box, toggle, asks, reply } = await openTrial();
    expect(asks()).toHaveLength(0);
    await toggle();
    const [asked] = await reply();
    expect(asked).toMatchObject({ rule_id: 'medo-da-cripta', adjust: {}, seed: 0 });
    expect(asked?.campaign).toMatchObject({ id: 'c' });
    expect(box().textContent).toContain('Dispara');
    expect(box().textContent).toContain('Estresse de Personagem de exemplo: 0 → 1 (+1)');
  });

  it('diz qual condição não valeu e o que foi achado, também dentro de um grupo', async () => {
    const { box, toggle, reply } = await openTrial();
    await toggle();
    await reply(FAILS);
    expect(box().textContent).toContain('Não dispara');
    const inner = Array.from(box().querySelectorAll('li li')).map((li) => li.textContent);
    expect(inner[0]).toContain('não vale: está em 0');
    expect(inner[1]).toContain('não vale: está caído');
  });

  it('um ajuste manda só o que mudou, e voltar ao começo o desfaz', async () => {
    const { box, toggle, reply, press, settle } = await openTrial();
    await toggle();
    await reply();
    const back = () => find(box(), 'button', /Voltar ao começo/);
    expect(back().getAttribute('aria-disabled')).toBe('true');
    await press('Aumentar Estresse do personagem');
    expect(box().querySelector('output')?.textContent).toBe('1'); // sem esperar a resposta
    const [asked] = await reply();
    expect(asked?.adjust).toEqual({ [STRESS_KNOB.id]: 1 });
    const select = box().querySelector('select') as HTMLSelectElement;
    select.value = 'yes';
    select.dispatchEvent(new Event('input'));
    select.dispatchEvent(new Event('change'));
    await settle();
    const bodies = await reply(FAILS);
    expect(box().querySelector('output')?.textContent).toBe('1');
    expect(bodies.at(-1)?.adjust).toEqual({ [STRESS_KNOB.id]: 1, [BRAM_KNOB.id]: 'yes' });
    back().click();
    await settle();
    expect(box().querySelector('output')?.textContent).toBe('0'); // o de partida, sem esperar a resposta
    expect((await reply()).at(-1)?.adjust).toEqual({});
  });

  it('um número de limites largos se digita, e só vale dentro deles', async () => {
    const { box, toggle, reply, asks, settle } = await openTrial();
    await toggle();
    await reply({ ...FIRES, knobs: [{ ...STRESS_KNOB, id: 'turn', label: 'Turno', max: 100 }] });
    const field = box().querySelector('input[type="number"]') as HTMLInputElement;
    field.value = '400';
    field.dispatchEvent(new Event('input'));
    await settle();
    expect(asks()).toHaveLength(0);
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(box().textContent).toContain('Use um número inteiro de 0 a 100.');
    field.dispatchEvent(new Event('blur'));
    await settle();
    expect(field.value).toBe('0');
    expect(field.getAttribute('aria-invalid')).not.toBe('true');
    field.value = '40';
    field.dispatchEvent(new Event('input'));
    await settle();
    expect((await reply())[0]?.adjust).toEqual({ turn: 40 });
  });

  it('só quem rolou dados oferece rolar de novo, com outra semente', async () => {
    const { box, toggle, reply, press } = await openTrial();
    await toggle();
    await reply();
    expect(box().textContent).not.toContain('Rolar de novo');
    await press('Aumentar Estresse do personagem');
    await reply(ROLLS);
    await press('Rolar de novo');
    expect((await reply(ROLLS))[0]?.seed).toBe(1);
  });

  it('as outras regras vêm à parte, com o caminho até elas, e a história também', async () => {
    const { box, toggle, reply } = await openTrial();
    await toggle();
    await reply(CHAINS);
    expect(find(box(), 'link', /No limite dos nervos/).getAttribute('href')).toBe(
      '/c/c/roteiro/regras/3',
    );
    expect(box().textContent).toContain('Depois disso, na história');
  });

  it('um evento que não pode acontecer é explicado, sem veredito', async () => {
    const { box, toggle, reply } = await openTrial();
    await toggle();
    await reply(IMPOSSIBLE);
    expect(box().textContent).toContain('Não acontece');
    expect(box().textContent).toContain('Nenhum caminho leva a Cripta sob o vale.');
    expect(box().textContent).not.toContain('O que muda');
    expect(box().textContent).not.toContain('não consulta nada');
  });

  it('um ajuste novo cancela o pedido do anterior', async () => {
    const { box, toggle, reply, press, asks } = await openTrial();
    await toggle();
    await reply();
    await press('Aumentar Estresse do personagem');
    const [old] = asks();
    await press('Aumentar Estresse do personagem');
    await reply(CHAINS);
    expect(old?.cancelled).toBe(true);
    expect(box().textContent).toContain('No limite dos nervos');
  });

  it('numa falha dá para tentar de novo, com o foco no resultado', async () => {
    const { box, toggle, reply, press } = await openTrial();
    await toggle();
    await reply('fail');
    expect(find(box(), 'alert').textContent).toContain('Não consegui testar a regra agora');
    await press('Tentar de novo');
    expect(document.activeElement?.textContent).toBe('Resultado');
    await reply();
    expect(box().textContent).toContain('Dispara');
  });

  it('mudar a regra testa de novo, depois de a campanha ser conferida', async () => {
    const { root, box, toggle, reply, asks, answer, settle } = await openTrial();
    await toggle();
    await reply();
    const name = root().querySelector('dv-name-field input') as HTMLInputElement;
    name.value = 'Pavor';
    name.dispatchEvent(new Event('input'));
    await settle();
    expect(asks()).toHaveLength(0);
    expect(box().querySelector('[aria-busy="true"]')).not.toBeNull();
    await answer();
    const [asked] = await reply();
    expect((asked?.campaign as unknown as Campaign).rules[2]?.name).toBe('Pavor');
  });

  it('se a conferência falha, conferir de novo leva o foco para o título do teste', async () => {
    const { box, toggle, asks, press, answer } = await openTrial({ report: 'fail' });
    await toggle();
    expect(asks()).toHaveLength(0);
    await press('Conferir de novo');
    await answer(OK);
    expect(document.activeElement).toBe(box().querySelector('summary'));
    expect(asks()).toHaveLength(1);
  });

  it.each(['regras', 'acoes', 'recursos', 'ficha'])(
    'numa campanha só para ler, a lista de %s continua travada',
    async (section) => {
      const app = await open(`/c/com-mesa/roteiro/${section}`, {
        campaign: { ...campaign, id: 'com-mesa' },
      });
      const page = app
        .root()
        .querySelector('dv-rules-section, dv-actions-section, dv-sheet-section, dv-group-page');
      expect(page?.closest('fieldset')?.matches(':disabled')).toBe(true);
    },
  );

  it('com erros na campanha não pede o teste e diz o que fazer', async () => {
    const report = { ...OK, ok: false, errors: [issue('rules.2.do.0', 'fórmula inválida')] };
    const { box, toggle, asks } = await openTrial({ report });
    await toggle();
    expect(asks()).toHaveLength(0);
    expect(box().textContent).toContain('Corrija-os para testar a regra');
  });

  it('numa campanha só para ler o roteiro se trava, mas o teste funciona', async () => {
    const { root, box, toggle, reply, press } = await openTrial({ id: 'com-mesa' });
    await toggle();
    await reply();
    expect(
      root().querySelector('dv-rule-form :disabled, fieldset:disabled dv-rule-form'),
    ).not.toBeNull();
    expect(box().closest('fieldset:disabled')).toBeNull();
    await press('Aumentar Estresse do personagem');
    expect((await reply())[0]?.adjust).toEqual({ [STRESS_KNOB.id]: 1 });
    const remove = allByRole(root(), 'button').find((b) =>
      b.textContent?.includes('Remover regra'),
    );
    expect(remove?.matches(':disabled')).toBe(true);
  });

  it('o leitor de tela ouve o veredito e o que mudou, junto', async () => {
    const { box, toggle, reply } = await openTrial();
    await toggle();
    await reply();
    const spoken = find(box(), 'status').textContent;
    expect(spoken).toBe(
      'Dispara. Estresse de Personagem de exemplo: 0 → 1 (+1) Revelado: Existe um túnel sob a forja.',
    );
  });

  it.each([
    ['em cadeia', CHAINS],
    ['com dados', ROLLS],
    ['impossível', IMPOSSIBLE],
  ])('aberto, o resultado %s passa no axe', async (_, view) => {
    const { box, toggle, reply } = await openTrial();
    await toggle();
    await reply(view);
    expect(await axeViolations(box())).toEqual([]);
  });
});
