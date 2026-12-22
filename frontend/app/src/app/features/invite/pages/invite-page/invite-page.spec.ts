import { INVITE, TABLE_ID } from '../../../../testing/fixtures';
import { setup } from '../../../../testing/setup';
import { semanticProblems } from '../../../../testing/semantics';

describe('Convite do anfitrião', () => {
  async function host() {
    const app = await setup('/');
    app.http.expectOne('/campaigns').flush([]);
    app.session.save(TABLE_ID, {
      token: 't',
      playerId: 'p1',
      role: 'host',
      title: 'A Sombra do Vale',
      invite: INVITE,
      savedAt: 1,
    });
    await app.harness.navigateByUrl(`/mesa/${TABLE_ID}/convite`);
    await app.settle();
    return app;
  }

  it('a tela tem estrutura semântica: main, um h1, títulos em ordem e nome em tudo que se opera', async () => {
    expect(semanticProblems((await host()).root())).toEqual([]);
  });

  it('mostra o link com a mesa e o código, e avisa que localhost só serve neste aparelho', async () => {
    const { root } = await host();
    const input = root().querySelector('input[readonly]') as HTMLInputElement;
    expect(input.value).toBe(`${location.origin}/#/entrar/${TABLE_ID}/${INVITE}`);
    expect(root().textContent).toContain('só deste aparelho');
    expect(root().textContent).toContain(`Código do convite: ${INVITE}`);
  });

  it('o aviso de endereço só deste aparelho fica à vista, fora de "Opções avançadas"', async () => {
    const { root } = await host();
    const notice = Array.from(root().querySelectorAll('dv-notice')).find((n) =>
      n.textContent?.includes('só deste aparelho'),
    ) as HTMLElement;
    expect(notice).toBeDefined();
    expect(notice.closest('dv-disclosure')).toBeNull();
  });

  it('o link com "Copiar" é o centro; endereço e código ficam em "Opções avançadas", abertas quando o endereço é só local', async () => {
    const { root } = await host();
    expect(root().querySelector('dv-copy-field')).not.toBeNull();
    const advanced = root().querySelector('dv-disclosure') as HTMLElement;
    expect(advanced.textContent).toContain('Opções avançadas');
    expect(advanced.querySelector('input:not([readonly])')).not.toBeNull();
    // O endereço é localhost: o conserto (trocar pelo IP) já vem à vista, junto do aviso.
    expect(advanced.querySelector('details')?.hasAttribute('open')).toBe(true);
  });

  it('ao digitar o IP, as opções avançadas continuam abertas (não fecham sozinhas)', async () => {
    const { root, type } = await host();
    await type('input:not([readonly])', '192.168.0.5:8765');
    expect(root().querySelector('dv-disclosure details')?.hasAttribute('open')).toBe(true);
  });

  it('troca o endereço e o aviso some', async () => {
    const { root, type } = await host();
    await type('input:not([readonly])', '192.168.0.5:8765');
    expect((root().querySelector('input[readonly]') as HTMLInputElement).value).toBe(
      `http://192.168.0.5:8765/#/entrar/${TABLE_ID}/${INVITE}`,
    );
    expect(root().textContent).not.toContain('só deste aparelho');
  });

  it('um endereço inválido mostra o erro e esconde o link', async () => {
    const { root, type } = await host();
    await type('input:not([readonly])', 'javascript:alert(1)');
    expect(root().querySelector('input[readonly]')).toBeNull();
    expect(root().querySelector('[role="alert"]')?.textContent).toContain('Escreva um endereço');
  });

  it('o único caminho é voltar para a mesa', async () => {
    const { root } = await host();
    const links = Array.from(root().querySelectorAll('a[dvbutton]')).map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toEqual([`/mesa/${TABLE_ID}`]);
  });

  it('quem não é anfitrião vai para o personagem', async () => {
    const app = await setup('/');
    app.http.expectOne('/campaigns').flush([]);
    app.session.save(TABLE_ID, {
      token: 't',
      playerId: 'p2',
      role: 'player',
      title: 'x',
      savedAt: 1,
    });
    await app.harness.navigateByUrl(`/mesa/${TABLE_ID}/convite`);
    await app.settle();
    app.http.match(() => true).forEach((r) => r.flush({}, { status: 500, statusText: 'x' }));
    await vi.waitFor(() => expect(app.router.url).toBe(`/mesa/${TABLE_ID}/personagem`));
  });
});
