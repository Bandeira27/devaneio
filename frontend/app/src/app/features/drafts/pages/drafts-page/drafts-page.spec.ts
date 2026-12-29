import type { DraftSummary } from '@contract/api_responses';
import { allByRole, byRole, openSheet, sheetButton } from '../../../../testing/query';
import { semanticProblems } from '../../../../testing/semantics';
import { setup } from '../../../../testing/setup';

const draft = (id: string, over: Partial<DraftSummary> = {}): DraftSummary => ({
  id,
  campaign_id: null,
  base_version: null,
  title: `Rascunho ${id}`,
  errors: 0,
  state: 'ready',
  revision: 1,
  updated_at: Date.now() / 1000,
  ...over,
});
const main = (root: HTMLElement) => byRole(root, 'main') as HTMLElement;
const list = (root: HTMLElement) => byRole(main(root), 'list', 'Rascunhos') as HTMLElement;
const links = (root: HTMLElement) =>
  allByRole(list(root), 'link').map((link) => link.getAttribute('href'));

/** Abre a tela Rascunhos com estes no servidor; sem `editor`, de fora da máquina dele. */
async function open(drafts: DraftSummary[], editor = true) {
  const app = await setup('/rascunhos', drafts);
  app.http.expectOne('/campaigns').flush([]);
  const probe = app.http.expectOne('/editor/campaigns');
  if (editor) {
    probe.flush([]);
  } else {
    const gone = { error: { code: 'not_found', message: 'x' } };
    probe.flush(gone, { status: 404, statusText: 'x' });
  }
  await app.settle();
  await app.settle(); // os rascunhos só se leem depois de saber que o editor atende
  const press = async (name: string) => {
    byRole(app.root(), 'button', name)?.click();
    await app.settle();
  };
  const confirm = async (name: string) => {
    sheetButton(name)?.click();
    await app.settle();
  };
  return { ...app, press, confirm };
}

describe('Rascunhos', () => {
  it('cada um abre no lugar certo: na campanha dele, ou como nova pelo id', async () => {
    const { root } = await open([
      draft('a', { campaign_id: 'outra', errors: 2 }),
      draft('b', { campaign_id: 'outra', state: 'locked' }),
      draft('c', { title: '' }),
    ]);
    expect(links(root())).toEqual([
      '/c/outra/roteiro',
      '/c/nova/roteiro?rascunho=b',
      '/c/nova/roteiro?rascunho=c',
    ]);
    expect(list(root()).textContent).toContain('2 erros');
    expect(list(root()).textContent).toContain('o rascunho continua numa cópia');
    expect(byRole(root(), 'link', 'Continuar o rascunho de Campanha sem título')).not.toBeNull();
    expect(semanticProblems(root())).toEqual([]);
  });

  it('é uma tela só deles, com o item próprio marcado na barra lateral', async () => {
    const { root } = await open([draft('a'), draft('b')]);
    expect(root().querySelector('h1')?.textContent).toBe('Rascunhos');
    const item = byRole(root(), 'link', 'Rascunhos (2)');
    expect(item?.getAttribute('href')).toBe('/rascunhos');
    expect(item?.getAttribute('aria-current')).toBe('page');
    expect(byRole(root(), 'link', 'Campanhas')?.getAttribute('aria-current')).toBeNull();
  });

  it('sem nenhum, diz de onde eles vêm e oferece começar uma campanha', async () => {
    const { root } = await open([]);
    expect(main(root()).textContent).toContain('Nenhum rascunho por aqui');
    expect(byRole(main(root()), 'link', 'Nova campanha')?.getAttribute('href')).toBe(
      '/c/nova/roteiro',
    );
    expect(semanticProblems(root())).toEqual([]);
  });

  it('fora da máquina do servidor, explica e dá a saída, sem mostrar nenhum', async () => {
    const { root } = await open([draft('a')], false);
    expect(main(root()).textContent).toContain('só abrem no computador que roda o Devaneio');
    expect(byRole(main(root()), 'link', 'Voltar às campanhas')).not.toBeNull();
    expect(list(root())).toBeNull();
  });

  it('apagar pede confirmação; voltar não apaga nada', async () => {
    const { root, http, press, confirm } = await open([draft('a'), draft('b')]);
    await press('Apagar o rascunho de Rascunho a');
    expect(openSheet()?.textContent).toContain('apaga a campanha inteira');
    await confirm('Voltar');
    http.expectNone('/editor/drafts/a');
    await press('Apagar o rascunho de Rascunho a');
    await confirm('Apagar');
    const request = http.expectOne('/editor/drafts/a');
    expect(request.request.method).toBe('DELETE');
    request.flush({ id: 'a' });
    await confirm('');
    expect(links(root())).toEqual(['/c/nova/roteiro?rascunho=b']);
    expect(byRole(root(), 'link', 'Rascunhos (1)')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Rascunhos');
  });

  it('se apagar falha, o rascunho continua na lista e a tela diz por quê', async () => {
    const { root, http, press, confirm } = await open([draft('a')]);
    await press('Apagar o rascunho de Rascunho a');
    await confirm('Apagar');
    http
      .expectOne('/editor/drafts/a')
      .flush({ error: { code: 'internal', message: 'x' } }, { status: 500, statusText: 'x' });
    await confirm('');
    expect(links(root())).toHaveLength(1);
    expect(main(root()).textContent).toContain('Não consegui apagar o rascunho');
  });
});
