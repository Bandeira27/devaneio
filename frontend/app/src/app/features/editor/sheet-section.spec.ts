import type { Campaign, SheetField } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { byRole } from '../../testing/query';
import { issue, open } from './editor.testing';

const classe: SheetField = {
  id: 'classe',
  name: 'Classe',
  description: '',
  kind: 'choice',
  options: ['Guerreiro', 'Ladino'],
  max_length: null,
  visible_to: 'all',
};

const base: Campaign = { ...hostCampaign, id: 'c' };
const withClasse: Campaign = { ...base, sheet: [classe], starting_kit: ['corda'] };

/** Abre o roteiro na Ficha, já na página do primeiro campo se houver; com `kit`, fica na página dela. */
async function openSheet(
  campaign: Campaign = withClasse,
  report?: Parameters<typeof open>[1],
  kit = false,
) {
  const app = await open('/c/c/roteiro/ficha', { campaign, ...report });
  await app.click('a[href="/c/c/roteiro/ficha"]');
  if (campaign.sheet.length > 0 && !kit) {
    await app.click('a[href="/c/c/roteiro/ficha/0"]');
  }
  const section = () => app.root().querySelector('dv-item-page, dv-sheet-section') as HTMLElement;
  const field = <T extends Element>(selector: string, n = 0): T =>
    section().querySelectorAll<T & Element>(selector)[n] as T;
  const write = async (input: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
    await app.settle();
    await app.answer();
  };
  return { ...app, section, field, write, last: () => app.validations.at(-1) as Campaign };
}

describe('Editor de campanhas: ficha do personagem', () => {
  it('o menu tem a Ficha; sem campos a seção explica e o kit começa vazio', async () => {
    const { section, root } = await openSheet(base);
    expect(root().querySelector('a[href="/c/c/roteiro/ficha"]')?.textContent).toContain('Ficha');
    expect(section().textContent).toContain('Ainda não há campos');
    expect(section().querySelector('textarea')?.value).toBe('');
  });

  it('um campo novo nasce como texto curto que todos veem, com id a partir do nome', async () => {
    const { button, settle, answer, field, write, last } = await openSheet(base);
    button('Criar campo')?.click();
    await settle();
    await answer();
    expect(last().sheet).toEqual([
      {
        id: 'novo-campo',
        name: 'Novo campo',
        description: '',
        kind: 'text',
        options: [],
        max_length: null,
        visible_to: 'all',
      },
    ]);
    await write(field<HTMLInputElement>('input[type="text"]'), 'Alcunha');
    expect(last().sheet[0]).toMatchObject({ id: 'alcunha', name: 'Alcunha' });
  });

  it('virar escolha pede as opções, uma por linha, e sair da escolha as larga', async () => {
    const { section, field, write, last, click, answer } = await openSheet({
      ...base,
      sheet: [{ ...classe, kind: 'text', options: [] }],
    });
    await click('input[type="radio"][value="choice"]');
    await answer();
    await vi.waitFor(() => expect(section().textContent).toContain('Opções'));
    await write(field<HTMLTextAreaElement>('textarea', 1), 'Guerreiro\nLadino');
    // Ao lado, o campo como o jogador o preenche.
    expect(byRole(section(), 'complementary', 'Como o jogador vê')?.textContent).toContain(
      'Ladino',
    );
    expect(last().sheet[0]).toMatchObject({ kind: 'choice', options: ['Guerreiro', 'Ladino'] });
    await click('input[type="radio"][value="note"]');
    await answer();
    expect(last().sheet[0]).toMatchObject({ kind: 'note', options: [] });
  });

  it('o tamanho vale só em texto e o vazio volta ao máximo do tipo', async () => {
    const { section, field, write, last } = await openSheet({
      ...base,
      sheet: [{ ...classe, kind: 'note', options: [] }],
    });
    expect(section().textContent).toContain('1000');
    await write(field<HTMLInputElement>('input[type="number"]'), '300');
    expect(last().sheet[0]?.max_length).toBe(300);
    await write(field<HTMLInputElement>('input[type="number"]'), '');
    expect(last().sheet[0]?.max_length).toBeNull();
  });

  it('quem lê o valor muda a visibilidade do campo', async () => {
    const { click, answer, last, section } = await openSheet();
    expect(section().textContent).toContain('Quem lê o valor');
    await click('input[type="radio"][value="owner"]');
    await answer();
    expect(last().sheet[0]?.visible_to).toBe('owner');
  });

  it('o kit são linhas e vai para a campanha; as armas do sistema entram pelo id', async () => {
    const { section, write, last, button, settle, answer } = await openSheet(withClasse, {}, true);
    const kit = () =>
      Array.from(section().querySelectorAll('textarea')).at(-1) as HTMLTextAreaElement;
    await write(kit(), 'corda\ntocha');
    expect(last().starting_kit).toEqual(['corda', 'tocha']);
    button('Acrescentar Punhos')?.click();
    await settle();
    await answer();
    expect(last().starting_kit).toEqual(['corda', 'tocha', 'punhos']);
  });

  it('o servidor aponta o campo com problema, e o erro do kit leva à seção', async () => {
    const { section } = await openSheet(withClasse, {
      report: {
        rules: [],
        cycles: [],
        actions: [],
        ok: false,
        errors: [issue('sheet.0.options', 'um campo de escolha precisa de opções')],
        findings: [],
      },
    });
    expect(section().textContent).toContain('um campo de escolha precisa de opções');
  });

  it('remover um campo oferece desfazer', async () => {
    const { button, settle, answer, last, root } = await openSheet();
    button('Remover campo')?.click();
    await settle();
    await answer();
    expect(last().sheet).toEqual([]);
    expect(root().textContent).toContain('Campo "Classe" removido');
  });
});
