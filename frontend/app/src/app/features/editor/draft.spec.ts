import type { Campaign, CampaignDraft } from '@contract/api_responses';
import { hostCampaign } from '../../testing/fixtures';
import { LLM_ON, OK, open, sleep } from './editor.testing';

const IDEA = 'Uma vila de pescadores vive à sombra de um farol que ninguém acende há vinte anos.';
const draftCampaign: Campaign = {
  ...hostCampaign,
  id: 'o-farol-apagado',
  title: 'O Farol Apagado',
  premise: 'Um barco volta sem ninguém a bordo.',
};
const DRAFT: CampaignDraft = {
  campaign: draftCampaign,
  report: {
    ...OK,
    findings: [
      { level: 'aviso', text: 'O NPC Velho Anselmo não está em nenhum local.', about: [] },
    ],
  },
  repaired: false,
};

/** Abre uma campanha nova com mestre de IA e entra na tela do texto. */
async function openText() {
  const app = await open('/c/nova/roteiro', { llm: LLM_ON });
  await app.click('[data-draft-start]');
  return app;
}

describe('Editor de campanhas: começar de um texto (#50)', () => {
  it('numa campanha nova com mestre de IA, oferece "Gerar com a IA"', async () => {
    const { text, root } = await open('/c/nova/roteiro', { llm: LLM_ON });
    expect(text()).toContain('Começar de um texto');
    expect(root().querySelector('[data-draft-start]')?.textContent).toContain('Gerar com a IA');
  });

  it('sem mestre de IA, o cartão explica o motivo e leva à configuração', async () => {
    const { text, root } = await open('/c/nova/roteiro');
    expect(text()).toContain('Antes, configure o mestre de IA');
    expect(root().querySelector('[data-draft-start]')).toBeNull();
    expect(root().querySelector('dv-editor-page a[href="/configuracao"]')?.textContent).toContain(
      'Configurar o mestre de IA',
    );
  });

  it('mestre de IA desligado conta como sem mestre', async () => {
    const { root } = await open('/c/nova/roteiro', { llm: { ...LLM_ON, disabled: true } });
    expect(root().querySelector('[data-draft-start]')).toBeNull();
    expect(root().querySelector('dv-editor-page a[href="/configuracao"]')).not.toBeNull();
  });

  it('se não deu para saber da configuração, o cartão não aparece', async () => {
    const { text } = await open('/c/nova/roteiro', { llm: 'fail' });
    expect(text()).not.toContain('Começar de um texto');
  });

  it('campanha já gravada ou cópia não oferecem o cartão', async () => {
    const saved = await open('/c/c/roteiro', { campaign: { ...hostCampaign, id: 'c' } });
    expect(saved.text()).not.toContain('Começar de um texto');
  });

  it('a tela do texto diz para onde o texto vai e só deixa gerar com texto', async () => {
    const { text, button, type } = await openText();
    expect(text()).toContain('Gerar com a IA');
    expect(text()).toContain('http://localhost:11434/v1');
    expect(text()).toContain('Segredos que você escrever aqui também vão');
    expect(text()).toContain('0 de 4.000 caracteres');
    expect(button('Gerar rascunho')?.getAttribute('aria-disabled')).toBe('true');
    await type('dv-draft-text textarea', '   ');
    expect(button('Gerar rascunho')?.getAttribute('aria-disabled')).toBe('true');
    await type('dv-draft-text textarea', IDEA);
    expect(button('Gerar rascunho')?.getAttribute('aria-disabled')).toBeNull();
    expect(text()).toContain(`${IDEA.length.toLocaleString('pt-BR')} de 4.000 caracteres`);
  });

  it('gerar manda o texto, espera à vista e abre o rascunho no roteiro sem finalizar', async () => {
    const { http, text, root, button, type, settle, answer, validations } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    const request = http.expectOne('/editor/generate');
    expect(request.request.body).toEqual({ idea: IDEA });
    expect(text()).toContain('A IA está montando a campanha');
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.readOnly).toBe(
      true,
    );
    expect(button('Cancelar')).toBeDefined();

    request.flush(DRAFT);
    await settle();
    await answer(DRAFT.report);
    expect(root().querySelector('dv-draft-text')).toBeNull();
    expect(
      root().querySelector<HTMLInputElement>('dv-campaign-form input[type="text"]')?.value,
    ).toBe('O Farol Apagado');
    expect(text()).toContain('Rascunho gerado pela IA');
    expect(text()).toContain('finalize quando estiver pronta');
    expect(text()).toContain('O NPC Velho Anselmo não está em nenhum local.');
    expect(validations.at(-1)?.title).toBe('O Farol Apagado'); // o roteiro confere o rascunho como qualquer edição
    http.expectNone('/editor/campaigns'); // nada é finalizado
    expect(button('Finalizar campanha')).toBeDefined();
  });

  it('erro do modelo lista os problemas, mantém o texto e deixa tentar de novo', async () => {
    const { http, text, root, button, type, settle } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    http.expectOne('/editor/generate').flush(
      {
        error: {
          code: 'draft_invalid',
          message:
            'o modelo não montou uma campanha válida: NPC Irmã Odete: o local torre-norte não existe; marco A ponte cai: fato ponte-fraca não existe',
        },
      },
      { status: 422, statusText: 'x' },
    );
    await settle();
    expect(text()).toContain('A IA devolveu uma campanha com problemas');
    const items = Array.from(root().querySelectorAll('dv-draft-text li')).map((li) =>
      li.textContent?.trim(),
    );
    expect(items).toEqual([
      'NPC Irmã Odete: o local torre-norte não existe.',
      'Marco A ponte cai: fato ponte-fraca não existe.',
    ]);
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.value).toBe(IDEA);
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.readOnly).toBe(
      false,
    );
    expect(button('Tentar de novo')).toBeDefined();
    button('Tentar de novo')?.click();
    await settle();
    http.expectOne('/editor/generate').flush(DRAFT);
  });

  it.each([
    ['draft_busy', 409, 'Já tem uma campanha sendo gerada'],
    ['llm_disabled', 409, 'O mestre de IA não está configurado'],
    ['llm_unavailable', 502, 'O mestre de IA não respondeu'],
  ])('falha %s vira uma frase humana e o texto continua', async (code, status, expected) => {
    const { http, text, button, type, settle } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    http
      .expectOne('/editor/generate')
      .flush({ error: { code, message: 'técnico' } }, { status, statusText: 'x' });
    await settle();
    expect(text()).toContain(expected);
    expect(text()).not.toContain('técnico');
    expect(button('Tentar de novo')).toBeDefined();
  });

  it('cancelar interrompe o pedido e devolve o texto editável', async () => {
    const { http, root, button, type, settle } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    const request = http.expectOne('/editor/generate');
    button('Cancelar')?.click();
    await settle();
    expect(request.cancelled).toBe(true);
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.readOnly).toBe(
      false,
    );
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.value).toBe(IDEA);
    expect(button('Gerar rascunho')).toBeDefined();
  });

  it('"Voltar ao roteiro" leva ao formulário vazio sem perder o texto escrito', async () => {
    const { text, root, button, click, type } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Voltar ao roteiro')?.click();
    await sleep();
    expect(root().querySelector('dv-draft-text')).toBeNull();
    expect(text()).toContain('Começar de um texto');
    await click('[data-draft-start]');
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.value).toBe(IDEA);
  });

  it('"Voltar ao texto" pede confirmação, descarta o rascunho e mantém o texto', async () => {
    const { http, text, root, button, type, settle, answer } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    http.expectOne('/editor/generate').flush(DRAFT);
    await settle();
    await answer();
    button('Voltar ao texto')?.click();
    await settle();
    expect(document.body.textContent).toContain('Descartar o rascunho?');
    (
      Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.includes('Descartar'),
      ) as HTMLElement
    ).click();
    await settle();
    await answer();
    expect(root().querySelector('dv-draft-text')).not.toBeNull();
    expect(root().querySelector<HTMLTextAreaElement>('dv-draft-text textarea')?.value).toBe(IDEA);
    expect(text()).not.toContain('Rascunho gerado pela IA');
  });

  it('o foco acompanha cada troca de tela', async () => {
    const { http, root, button, type, settle, click, answer } = await open('/c/nova/roteiro', {
      llm: LLM_ON,
    });
    const active = () => document.activeElement;
    // o pedido cancelado continua na lista do controlador de testes: vale o que não foi cancelado
    const live = () => http.match('/editor/generate').find((r) => !r.cancelled);
    const text = () => root().querySelector('dv-draft-text textarea');
    await click('[data-draft-start]');
    await settle();
    expect(active()).toBe(text()); // quem chega aqui vai colar o texto
    await type('dv-draft-text textarea', IDEA);

    button('Gerar rascunho')?.click();
    await settle();
    expect(active()).toBe(root().querySelector('[data-draft-cancel]')); // os botões foram trocados
    button('Cancelar')?.click();
    await settle();
    expect(active()).toBe(text());

    button('Gerar rascunho')?.click();
    await settle();
    live()?.flush(
      { error: { code: 'llm_unavailable', message: 'x' } },
      { status: 502, statusText: 'x' },
    );
    await settle();
    expect(active()).toBe(text()); // o erro e o texto ficam à vista

    button('Voltar ao roteiro')?.click();
    await settle();
    expect(active()).toBe(root().querySelector('[data-draft-start]'));

    await click('[data-draft-start]');
    await settle();
    button('Gerar rascunho')?.click();
    await settle();
    live()?.flush(DRAFT);
    await settle();
    await answer();
    expect(active()).toBe(root().querySelector('h1')); // o rascunho abriu no roteiro
  });

  it('lista no máximo cinco problemas e diz quantos ficaram de fora', async () => {
    const { http, root, button, type, settle } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    const many = Array.from({ length: 8 }, (_, i) => `problema ${i + 1}`).join('; ');
    http.expectOne('/editor/generate').flush(
      {
        error: {
          code: 'draft_invalid',
          message: `o modelo não montou uma campanha válida: ${many}`,
        },
      },
      { status: 422, statusText: 'x' },
    );
    await settle();
    const items = Array.from(root().querySelectorAll('dv-draft-text li')).map((li) =>
      li.textContent?.trim(),
    );
    expect(items).toHaveLength(6);
    expect(items.at(-1)).toBe('E mais 3 problemas.');
  });

  it('sair da tela no meio da geração solta o pedido', async () => {
    const { http, button, type, settle, router } = await openText();
    await type('dv-draft-text textarea', IDEA);
    button('Gerar rascunho')?.click();
    await settle();
    const request = http.expectOne('/editor/generate');
    await router.navigateByUrl('/');
    await settle();
    expect(request.cancelled).toBe(true);
  });
});
