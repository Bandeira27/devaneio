import { Location } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import type { DraftCreate, DraftSave, SaveRequest } from '@contract/api_requests';
import type { Campaign, DraftSummary, SavedDraft } from '@contract/api_responses';
import { hostCampaign, rulesView } from '../../testing/fixtures';
import { byRole, openSheet, sheetButton } from '../../testing/query';
import { DRAFT_DELAY } from './editor-autosave';
import { setup } from '../../testing/setup';
import { CAMPAIGNS, LIST, OK, issue, open, sleep } from './editor.testing';

const campaign: Campaign = { ...hostCampaign, id: 'c', title: 'Vale' };
const TITLE = 'dv-campaign-form input[type="text"]';

const summary = (over: Partial<DraftSummary> = {}): DraftSummary => ({
  id: 'd1',
  campaign_id: 'c',
  base_version: 'v1',
  title: 'Vale',
  errors: 0,
  state: 'ready',
  revision: 1,
  updated_at: Date.now() / 1000,
  ...over,
});
const saved = (over: Partial<DraftSummary> = {}, title = 'Vale em rascunho'): SavedDraft => ({
  draft: summary({ title, ...over }),
  campaign: { ...campaign, title },
});

/** O editor com o salvamento automático na mão do teste: `delay` em ms (por padrão, nunca chega sozinho). */
async function editor(url = '/c/c/roteiro', options: Parameters<typeof open>[1] = {}, delay = 1e6) {
  TestBed.overrideProvider(DRAFT_DELAY, { useValue: delay });
  // Com rascunho, ou numa campanha nova, a campanha finalizada nem é lida.
  const alone = options.drafts === undefined && !url.includes('/nova/');
  const app = await open(url, { ...(alone ? { campaign } : {}), ...options });
  const press = async (name: string) => {
    byRole(app.root(), 'button', name)?.click();
    await sleep();
    app.harness.detectChanges();
  };
  const refuse = (code: string, status = 409) =>
    [{ error: { code, message: 'recusado' } }, { status, statusText: 'x' }] as const;
  /** Espera a tela dizer algo, sem depender de os pedidos no ar terminarem. */
  const until = async (done: () => boolean) => {
    for (let tries = 0; tries < 50 && !done(); tries++) {
      await sleep();
      app.harness.detectChanges();
    }
    expect(done()).toBe(true);
  };
  /** O pedido de salvar que sai da tela, assim que sair (o guarda da rota só roda depois de carregar o destino). */
  const sent = async (url: string) => {
    let found = app.http.match(url);
    await until(() => {
      found = found.length > 0 ? found : app.http.match(url);
      return found.length > 0;
    });
    return found[0] as (typeof found)[number];
  };
  return { ...app, press, refuse, until, sent };
}

describe('Editor de campanhas: rascunho', () => {
  it('uma campanha com rascunho abre nele, sem perguntar', async () => {
    const { root, text, validations } = await editor('/c/c/roteiro', { drafts: [saved()] });
    expect(root().querySelector('h1')?.textContent).toContain('Vale em rascunho');
    expect(text()).toContain('Rascunho salvo às');
    expect(validations[0]?.title).toBe('Vale em rascunho');
    expect(openSheet()).toBeNull();
  });

  it('um rascunho de antes de um campo existir abre mesmo assim', async () => {
    const old = saved();
    const without = Object.fromEntries(
      Object.entries(old.campaign).filter(([field]) => field !== 'rules'),
    );
    const { validations } = await editor('/c/c/roteiro', {
      drafts: [{ ...old, campaign: without }],
    });
    expect(validations[0]?.rules).toEqual([]);
  });

  it('espera uma pausa: cada mudança recomeça a conta', async () => {
    const { http, type } = await editor('/c/c/roteiro', {}, 300);
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    await type(TITLE, 'M');
    await wait(180);
    await type(TITLE, 'Mu');
    await wait(180);
    http.expectNone('/editor/drafts'); // já passou da primeira pausa, não da segunda
    await wait(200);
    const [request, ...others] = http.match('/editor/drafts');
    expect(others).toEqual([]);
    expect((request?.request.body as DraftCreate).campaign).toMatchObject({ title: 'Mu' });
  });

  it('salva sozinho, e a vez seguinte leva a revisão que voltou', async () => {
    const { http, type, until, text, harness } = await editor('/c/c/roteiro', {}, 0);
    await type(TITLE, 'Mudei');
    await sleep();
    const first = http.expectOne('/editor/drafts');
    expect(first.request.method).toBe('POST');
    const body = first.request.body as DraftCreate;
    expect(body).toMatchObject({ campaign_id: 'c', base_version: 'v1' });
    expect(body.campaign).toMatchObject({ title: 'Mudei' });
    first.flush(summary({ revision: 1 }));
    await until(() => text().includes('Rascunho salvo às'));
    await type(TITLE, 'Mudei de novo');
    await sleep();
    harness.detectChanges();
    const second = http.expectOne('/editor/drafts/d1');
    expect((second.request.body as DraftSave).revision).toBe(1);
    second.flush(summary({ revision: 2 }));
  });

  it('o rascunho se salva com erros que impedem de finalizar', async () => {
    const report = { ...OK, ok: false, errors: [issue('title', 'falta algo')] };
    const { http, type, button, press, answer } = await editor('/c/c/roteiro', { report });
    await type(TITLE, 'Mudei');
    await answer(report);
    expect(button('Finalizar campanha')?.getAttribute('aria-disabled')).toBe('true');
    await press('Salvar rascunho');
    http.expectOne('/editor/drafts').flush(summary());
  });

  it('o que se escreve durante um salvamento vai no próximo, nunca ao mesmo tempo', async () => {
    const { http, press, until, root, harness } = await editor('/c/c/roteiro', {
      drafts: [saved({ revision: 4 })],
    });
    const write = (value: string) => {
      const title = root().querySelector(TITLE) as HTMLInputElement;
      title.value = value;
      title.dispatchEvent(new Event('input'));
      harness.detectChanges();
    };
    write('Um');
    await press('Salvar rascunho');
    const first = http.expectOne('/editor/drafts/d1');
    write('Dois');
    await press('Salvar rascunho');
    http.expectNone('/editor/drafts/d1');
    first.flush(summary({ revision: 5 }));
    let bodies: DraftSave[] = [];
    await until(() => {
      const found = http.match('/editor/drafts/d1');
      bodies = [...bodies, ...found.map((one) => one.request.body as DraftSave)];
      found.forEach((one) => one.flush(summary({ revision: 6 })));
      return bodies.length > 0;
    });
    expect(bodies[0]?.revision).toBe(5);
    expect(bodies[0]?.campaign).toMatchObject({ title: 'Dois' });
  });

  it('se não salvou, o aviso fica até dar certo, mesmo que a pessoa continue a escrever', async () => {
    const { http, type, press, text, refuse, until } = await editor();
    await type(TITLE, 'Mudei');
    await press('Salvar rascunho');
    http.expectOne('/editor/drafts').flush(...refuse('internal', 500));
    await until(() => text().includes('Não consegui salvar o rascunho'));
    await type(TITLE, 'Mudei mais');
    expect(text()).toContain('Não consegui salvar o rascunho');
    await press('Tentar de novo');
    http.expectOne('/editor/drafts').flush(summary());
    await until(() => !text().includes('Não consegui salvar o rascunho'));
    expect(document.activeElement?.tagName).toBe('H1');
  });

  it('um rascunho apagado em outra aba não leva o que está escrito aqui', async () => {
    const { http, type, press, refuse } = await editor('/c/c/roteiro', { drafts: [saved()] });
    await type(TITLE, 'Continuo aqui');
    await press('Salvar rascunho');
    http.expectOne('/editor/drafts/d1').flush(...refuse('draft_not_found', 404));
    await sleep();
    const again = http.expectOne('/editor/drafts');
    expect((again.request.body as DraftCreate).campaign).toMatchObject({ title: 'Continuo aqui' });
    again.flush(summary({ id: 'd2' }));
  });

  describe('quando outra aba salvou o mesmo rascunho', () => {
    async function conflict() {
      const app = await editor('/c/c/roteiro', { drafts: [saved()] });
      await app.type(TITLE, 'Desta aba');
      await app.press('Salvar rascunho');
      app.http.expectOne('/editor/drafts/d1').flush(...app.refuse('draft_changed'));
      await app.until(() => app.text().includes('foi salvo em outra aba'));
      return app;
    }

    it('"Ficar com esta" salva por cima da última revisão', async () => {
      const { http, press, text, until } = await conflict();
      await press('Ficar com esta');
      http.expectOne('/editor/drafts').flush([summary({ revision: 7 })]);
      await sleep();
      const request = http.expectOne('/editor/drafts/d1');
      expect((request.request.body as DraftSave).revision).toBe(7);
      request.flush(summary({ revision: 8 }));
      await until(() => !text().includes('foi salvo em outra aba'));
    });

    it('"Abrir a da outra aba" relê o rascunho', async () => {
      const { http, press, root, until } = await conflict();
      await press('Abrir a da outra aba');
      http.expectOne('/editor/drafts').flush([summary({ revision: 7 })]);
      await sleep();
      http.expectOne('/editor/systems').flush([]);
      http.expectOne('/editor/campaigns').flush(LIST);
      await sleep();
      http.expectOne('/editor/drafts/d1').flush(saved({ revision: 7 }, 'Da outra aba'));
      await sleep();
      http.match((r) => r.url.startsWith('/editor/systems/')).forEach((r) => r.flush(rulesView()));
      await until(() => root().querySelector('h1')?.textContent?.includes('Da outra aba') === true);
      await until(() => document.activeElement?.tagName === 'H1');
    });

    it('se a outra versão já não existe, fica com a desta aba em vez de perder as duas', async () => {
      const { http, press, root, text, until } = await conflict();
      await press('Abrir a da outra aba');
      http.expectOne('/editor/drafts').flush([]);
      await sleep();
      const request = http.expectOne((r) => r.method === 'POST' && r.url === '/editor/drafts');
      expect((request.request.body as DraftCreate).campaign).toMatchObject({ title: 'Desta aba' });
      request.flush(summary({ id: 'd2' }));
      await until(() => !text().includes('foi salvo em outra aba'));
      expect(root().querySelector('h1')?.textContent).toContain('Desta aba');
    });
  });

  it('"Ficar com esta" salva mesmo que nada tenha mudado aqui: o servidor tem a outra versão', async () => {
    const { http, press, refuse, until, text } = await editor('/c/c/roteiro', {
      drafts: [saved()],
    });
    await press('Finalizar campanha');
    http.expectOne('/editor/campaigns/c').flush(...refuse('draft_changed'));
    await until(() => text().includes('foi salvo em outra aba'));
    await press('Ficar com esta');
    http.expectOne('/editor/drafts').flush([summary({ revision: 7 })]);
    await sleep();
    const request = http.expectOne('/editor/drafts/d1');
    expect((request.request.body as DraftSave).revision).toBe(7);
    request.flush(summary({ revision: 8 }));
  });

  it('desfeita com o pedido no ar, a edição não deixa um rascunho para trás', async () => {
    const { http, press, root, harness } = await editor();
    const write = (value: string) => {
      const title = root().querySelector(TITLE) as HTMLInputElement;
      title.value = value;
      title.dispatchEvent(new Event('input'));
      harness.detectChanges();
    };
    write('Mudei');
    await press('Salvar rascunho');
    const post = http.expectOne('/editor/drafts');
    write('Vale');
    post.flush(summary());
    await sleep();
    const request = http.expectOne((r) => r.method === 'DELETE');
    expect(request.request.url).toBe('/editor/drafts/d1');
    request.flush({ id: 'd1' });
  });

  it('aberta pelo endereço da rede, sem `randomUUID`, a página ainda diz onde o editor abre', async () => {
    const spy = vi.spyOn(crypto, 'randomUUID').mockImplementation(() => {
      throw new TypeError('crypto.randomUUID is not a function');
    });
    try {
      const app = await setup('/c/nova/roteiro');
      const gone = { error: { code: 'not_found', message: 'x' } };
      const refuse = (url: string) =>
        app.http.match(url).forEach((one) => one.flush(gone, { status: 404, statusText: 'x' }));
      app.http.expectOne('/campaigns').flush(CAMPAIGNS);
      refuse('/editor/campaigns');
      await app.settle();
      refuse('/editor/systems');
      refuse('/editor/campaigns');
      refuse('/editor/settings/llm');
      await app.settle();
      expect(app.root().textContent).toContain('só abre no computador que roda o Devaneio');
    } finally {
      spy.mockRestore();
    }
  });

  it('desfazer a edição não apaga o rascunho que outra aba salvou no meio', async () => {
    const { http, type, press, refuse, until, text } = await editor();
    await type(TITLE, 'Mudei');
    await press('Salvar rascunho');
    http.expectOne('/editor/drafts').flush(summary());
    await until(() => text().includes('Rascunho salvo às'));
    await type(TITLE, 'Mudei mais');
    await press('Salvar rascunho');
    http.expectOne('/editor/drafts/d1').flush(...refuse('draft_changed'));
    await until(() => text().includes('foi salvo em outra aba'));
    await type(TITLE, 'Vale');
    await sleep();
    http.expectNone((r) => r.method === 'DELETE');
  });

  describe('quando a resposta de um salvamento se perde', () => {
    it('a criação se repete com o mesmo id, para não virar dois rascunhos', async () => {
      const { http, type, press, text, until } = await editor('/c/nova/roteiro');
      await type(TITLE, 'Ideia');
      await press('Salvar rascunho');
      const first = http.expectOne('/editor/drafts');
      first.error(new ProgressEvent('error'), { status: 0, statusText: '' });
      await until(() => text().includes('Não consegui salvar o rascunho'));
      await type(TITLE, 'Ideia, com mais');
      await press('Tentar de novo');
      const again = http.expectOne('/editor/drafts');
      const idOf = (one: typeof first) => (one.request.body as DraftCreate).id;
      expect(idOf(first)).toMatch(/^[a-f0-9]{32}$/);
      expect(idOf(again)).toBe(idOf(first));
      again.flush(summary({ id: idOf(first) ?? '', campaign_id: null, revision: 2 }));
    });

    it('finalizar resolve antes o que ficou em dúvida, para o rascunho não sobrar', async () => {
      const { http, type, press, text, until, answer } = await editor();
      await type(TITLE, 'Mudei');
      await answer();
      await press('Salvar rascunho');
      http.expectOne('/editor/drafts').error(new ProgressEvent('error'), { status: 0 });
      await until(() => text().includes('Não consegui salvar o rascunho'));
      await press('Finalizar campanha');
      http.expectNone('/editor/campaigns/c');
      http.expectOne('/editor/drafts').flush(summary());
      await sleep();
      const request = http.expectOne('/editor/campaigns/c');
      expect((request.request.body as SaveRequest).draft).toEqual({ id: 'd1', revision: 1 });
      request.flush({ id: 'c', title: 'Mudei', writable: true, version: 'v2' });
    });

    it('sem nada mais por salvar, "Tentar de novo" tira o aviso e apaga o que pode ter ficado', async () => {
      const { http, type, press, text, until } = await editor();
      await type(TITLE, 'Mudei');
      await press('Salvar rascunho');
      http.expectOne('/editor/drafts').error(new ProgressEvent('error'), { status: 0 });
      await until(() => text().includes('Não consegui salvar o rascunho'));
      await type(TITLE, 'Vale'); // desfez
      await sleep();
      http.expectOne((r) => r.method === 'DELETE').flush({ id: 'x' });
      await until(() => !text().includes('Não consegui salvar o rascunho'));
    });

    it('se o servidor já tinha guardado, não culpa outra aba: segue da revisão dele', async () => {
      const { http, type, press, refuse, until, text } = await editor('/c/c/roteiro', {
        drafts: [saved()],
      });
      await type(TITLE, 'Um');
      await press('Salvar rascunho');
      const lost = http.expectOne('/editor/drafts/d1');
      const stored = (lost.request.body as DraftSave).campaign;
      lost.error(new ProgressEvent('error'), { status: 0, statusText: '' });
      await until(() => text().includes('Não consegui salvar o rascunho'));
      await type(TITLE, 'Dois');
      await press('Tentar de novo');
      http.expectOne('/editor/drafts/d1').flush(...refuse('draft_changed'));
      await sleep();
      http
        .expectOne('/editor/drafts/d1')
        .flush({ draft: summary({ revision: 2 }), campaign: stored });
      await sleep();
      const next = http.expectOne('/editor/drafts/d1');
      expect(next.request.body).toMatchObject({ revision: 2, campaign: { title: 'Dois' } });
      next.flush(summary({ revision: 3 }));
      await until(() => !text().includes('Não consegui salvar'));
      expect(text()).not.toContain('outra aba');
    });
  });

  it('um rascunho que não existe mais diz isso, e não que o editor está em outra máquina', async () => {
    TestBed.overrideProvider(DRAFT_DELAY, { useValue: 1e6 });
    const app = await setup('/c/nova/roteiro?rascunho=sumiu');
    app.http.expectOne('/campaigns').flush(CAMPAIGNS);
    app.http.expectOne('/editor/campaigns').flush(LIST);
    await app.settle();
    app.http.expectOne('/editor/systems').flush([]);
    app.http.expectOne('/editor/campaigns').flush(LIST);
    await app.settle();
    app.http
      .expectOne('/editor/drafts/sumiu')
      .flush(
        { error: { code: 'draft_not_found', message: 'x' } },
        { status: 404, statusText: 'x' },
      );
    await app.settle();
    expect(app.root().textContent).toContain('Esse rascunho não existe mais');
    expect(app.root().textContent).not.toContain('localhost');
  });

  describe('finalizar', () => {
    it('com o pedido no ar, nada se salva no meio, nem um segundo clique finaliza de novo', async () => {
      const { http, press, button } = await editor('/c/c/roteiro', { drafts: [saved()] });
      await press('Finalizar campanha');
      expect(button('Salvar rascunho')?.getAttribute('aria-disabled')).toBe('true');
      await press('Salvar rascunho');
      await press('Finalizar campanha');
      http.expectNone('/editor/drafts/d1');
      http
        .expectOne('/editor/campaigns/c')
        .flush({ id: 'c', title: 'Vale', writable: true, version: 'v2' });
    });

    it('se a campanha muda enquanto se espera um salvamento, diz que não finalizou', async () => {
      const { http, type, press, until, text, root, answer } = await editor('/c/c/roteiro', {
        drafts: [saved()],
      });
      await type(TITLE, 'Um');
      await answer();
      await press('Salvar rascunho');
      const slow = http.expectOne('/editor/drafts/d1');
      await press('Finalizar campanha');
      const title = root().querySelector(TITLE) as HTMLInputElement;
      title.value = 'Dois';
      title.dispatchEvent(new Event('input'));
      slow.flush(summary({ revision: 2 }));
      await until(() => text().includes('mudou enquanto eu finalizava'));
      http.expectNone('/editor/campaigns/c');
    });

    it('leva a versão e o rascunho de que partiu, e depois não há mais rascunho', async () => {
      const { http, press, text, until, root } = await editor('/c/c/roteiro', {
        drafts: [saved({ revision: 3 })],
      });
      expect(byRole(root(), 'link', 'Rascunhos (1)')).not.toBeNull();
      await press('Finalizar campanha');
      const request = http.expectOne('/editor/campaigns/c');
      const body = request.request.body as SaveRequest;
      expect(body).toMatchObject({
        base_version: 'v1',
        draft: { id: 'd1', revision: 3 },
        replace_newer: false,
      });
      request.flush({ id: 'c', title: 'Vale', writable: true, version: 'v2' });
      await until(() => text().includes('Finalizada'));
      expect(text()).not.toContain('Rascunho salvo');
      expect(byRole(root(), 'link', 'Rascunhos')).not.toBeNull(); // a barra lateral acompanha
      http.expectNone('/editor/drafts/d1'); // o servidor já o apagou
    });

    it('se outra aba finalizou depois, só substitui com a confirmação', async () => {
      const { http, press, until, refuse } = await editor('/c/c/roteiro', { drafts: [saved()] });
      await press('Finalizar campanha');
      http.expectOne('/editor/campaigns/c').flush(...refuse('campaign_overtaken'));
      await until(() => openSheet()?.textContent?.includes('finalizada de novo') === true);
      sheetButton('Voltar')?.click();
      await sleep();
      http.expectNone('/editor/campaigns/c');
      await press('Finalizar campanha');
      http.expectOne('/editor/campaigns/c').flush(...refuse('campaign_overtaken'));
      await until(() => openSheet() !== null);
      sheetButton('Substituir')?.click();
      await sleep();
      const request = http.expectOne('/editor/campaigns/c');
      expect((request.request.body as SaveRequest).replace_newer).toBe(true);
      request.flush({ id: 'c', title: 'Vale', writable: true, version: 'v3' });
    });

    it('uma campanha nova não diz que está finalizada antes de estar', async () => {
      const { text } = await editor('/c/nova/roteiro');
      expect(text()).not.toContain('Finalizada');
    });
  });

  it('o rascunho de uma campanha que ganhou mesa continua numa cópia', async () => {
    const locked = { campaign_id: 'c', state: 'locked' } as const;
    const first = await editor('/c/nova/roteiro?rascunho=d1', { drafts: [saved(locked)] });
    expect(first.validations[0]).toMatchObject({
      id: 'c-copia',
      title: 'Vale em rascunho (cópia)',
    });
    expect(first.text()).toContain('Esta é uma cópia');
  });

  it('reaberto depois de virar cópia, não vira cópia da cópia', async () => {
    const copy = saved({ campaign_id: null, base_version: null });
    const { validations } = await editor('/c/nova/roteiro?rascunho=d1', {
      drafts: [{ ...copy, campaign: { ...copy.campaign, id: 'c-copia', title: 'Vale (cópia)' } }],
    });
    expect(validations[0]).toMatchObject({ id: 'c-copia', title: 'Vale (cópia)' });
  });

  it('voltar ao que estava finalizado apaga o rascunho, que não guarda mais nada', async () => {
    const { http, type, press, until, text } = await editor();
    await type(TITLE, 'Mudei');
    await press('Salvar rascunho');
    http.expectOne('/editor/drafts').flush(summary());
    await until(() => text().includes('Rascunho salvo às'));
    await type(TITLE, 'Vale');
    await sleep();
    const request = http.expectOne((r) => r.url === '/editor/drafts/d1');
    expect(request.request.method).toBe('DELETE');
    expect(request.request.params.get('revision')).toBe('1'); // o que outra aba salvou depois fica
    request.flush({ id: 'd1' });
  });

  describe('recarregar a página de uma campanha nova', () => {
    const address = () => TestBed.inject(Location).path();

    it('o endereço passa a dizer o rascunho, e continua dizendo ao trocar de item', async () => {
      const { type, press, sent, until, click, router } = await editor('/c/nova/roteiro');
      expect(address()).toBe('/c/nova/roteiro');
      await type(TITLE, 'Ideia');
      await press('Salvar rascunho');
      (await sent('/editor/drafts')).flush(summary({ id: 'novo', campaign_id: null }));
      await until(() => address() === '/c/nova/roteiro?rascunho=novo');
      await click('a[href="/c/nova/roteiro/locais"]');
      await until(() => address() === '/c/nova/roteiro/locais?rascunho=novo');
      expect(router.url).toBe('/c/nova/roteiro/locais'); // só o que o navegador mostra
    });

    it('o endereço com o rascunho abre nele, na mesma seção', async () => {
      const { validations } = await editor('/c/nova/roteiro/locais?rascunho=d1', {
        drafts: [saved({ campaign_id: null }, 'Ideia')],
      });
      expect(validations[0]?.title).toBe('Ideia');
      expect(address()).toBe('/c/nova/roteiro/locais?rascunho=d1');
    });

    it('sair pelo Voltar não troca o endereço da página para onde se vai', async () => {
      const { type, sent, until, router } = await editor('/c/nova/roteiro');
      await type(TITLE, 'Ideia');
      const location = TestBed.inject(Location);
      location.replaceState('/'); // o navegador muda o endereço antes de o roteador decidir
      const leaving = router.navigateByUrl('/', { skipLocationChange: true });
      (await sent('/editor/drafts')).flush(summary({ id: 'novo', campaign_id: null }));
      await leaving;
      await until(() => router.url === '/');
      expect(address()).not.toContain('rascunho');
    });

    it('uma campanha já finalizada não precisa: ela abre no rascunho dela', async () => {
      const { type, press, sent, text, until } = await editor();
      await type(TITLE, 'Mudei');
      await press('Salvar rascunho');
      (await sent('/editor/drafts')).flush(summary());
      await until(() => text().includes('Rascunho salvo às'));
      expect(address()).toBe('/c/c/roteiro');
    });
  });

  describe('sair da página', () => {
    it('salva antes o que falta e sai sem perguntar', async () => {
      const { type, router, sent } = await editor();
      await type(TITLE, 'Mudei');
      const leaving = router.navigateByUrl('/');
      (await sent('/editor/drafts')).flush(summary());
      expect(await leaving).toBe(true);
      expect(openSheet()).toBeNull();
    });

    it('se não deu para salvar, pergunta, e "Continuar aqui" fica', async () => {
      const { type, router, refuse, until, sent } = await editor();
      await type(TITLE, 'Mudei');
      const leaving = router.navigateByUrl('/');
      (await sent('/editor/drafts')).flush(...refuse('internal', 500));
      await until(() => openSheet()?.textContent?.includes('Sair sem salvar?') === true);
      sheetButton('Continuar aqui')?.click();
      expect(await leaving).toBe(false);
      expect(router.url).toBe('/c/c/roteiro');
    });
  });
});
