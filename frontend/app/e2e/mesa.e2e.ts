import { expect, type Page, test } from '@playwright/test';

/** Abre o menu "Ações" da barra de ações (as ações do turno moram nele), se ainda estiver fechado. */
async function openActions(page: Page): Promise<void> {
  const toggle = page.getByRole('button', { name: 'Ações', exact: true });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') {
    await toggle.click();
  }
}

/** Do início até a sala de espera: cria a mesa da campanha de exemplo e o personagem do anfitrião. */
async function createTable(page: Page, host: string, character: string): Promise<void> {
  // Direto ao formulário (rotas por hash): as mesas dos outros testes já moram neste servidor, e a visão geral muda com elas.
  await page.goto('/#/c/sombra-do-vale/nova-mesa');
  await page.getByLabel('Seu nome').fill(host);
  await page.getByRole('button', { name: 'Criar mesa' }).click();
  await page.getByLabel('Nome do personagem').fill(character);
  await page.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await expect(page.getByRole('heading', { name: 'Sala de espera' })).toBeVisible();
}

test('o anfitrião cria a mesa e o personagem, inicia a campanha e joga', async ({ page }) => {
  await createTable(page, 'Ana', 'Mira');
  await expect(page.getByText('anfitrião', { exact: true })).toBeVisible();
  await expect(page.getByText('Mira')).toBeVisible();

  await page.getByRole('button', { name: 'Iniciar campanha' }).click();

  const story = page.getByRole('region', { name: 'A história' });
  await expect(story).toContainText('A partida começou.');
  await expect(page.getByRole('heading', { name: 'Vila de Pedra Alta' })).toBeVisible();

  await page.getByRole('button', { name: 'Ir', exact: true }).click();
  await page.getByRole('button', { name: 'Ir para Floresta Cinzenta' }).click();
  await expect(story).toContainText('O grupo vai de Vila de Pedra Alta para Floresta Cinzenta.');
  // O cartão da cena espera a história terminar de aparecer (`table.reveal.ts`), por isso o prazo maior.
  await expect(page.getByRole('heading', { name: 'Floresta Cinzenta' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(page.getByRole('heading', { name: 'Vila de Pedra Alta' })).toBeHidden();
});

test('um convidado entra pelo link, cria o personagem e joga junto', async ({ page, browser }) => {
  await createTable(page, 'Ana', 'Mira');
  const link = await page.getByLabel('Link do convite').inputValue();
  expect(link).toContain('/entrar/');

  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await expect(guest.getByText('Você foi convidado para')).toBeVisible();
  await guest.getByLabel('Seu nome').fill('Bia');
  await guest.getByRole('button', { name: 'Entrar' }).click();
  await guest.getByLabel('Nome do personagem').fill('Tato');
  await guest.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await expect(guest.getByText('Esperando o anfitrião iniciar a campanha')).toBeVisible();

  // O anfitrião vê o grupo crescer sem recarregar a página.
  await expect(page.getByText('Tato')).toBeVisible();

  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await expect(guest.getByRole('region', { name: 'A história' })).toContainText(
    'A partida começou.',
  );
  await expect(guest.getByRole('heading', { name: 'Vila de Pedra Alta' })).toBeVisible();
  await guestContext.close();
});

test('o anfitrião pausa, retoma e encerra a partida, e o convidado acompanha', async ({
  page,
  browser,
}) => {
  await createTable(page, 'Ana', 'Mira');
  const link = await page.getByLabel('Link do convite').inputValue();
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await guest.getByLabel('Seu nome').fill('Bia');
  await guest.getByRole('button', { name: 'Entrar' }).click();
  await guest.getByLabel('Nome do personagem').fill('Tato');
  await guest.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await expect(page.getByText('Tato')).toBeVisible();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await expect(page.getByRole('region', { name: 'A história' })).toBeVisible();
  await openActions(guest);
  await expect(guest.getByRole('button', { name: 'Testar habilidade' })).toBeEnabled();

  await page.getByRole('button', { name: 'Anfitrião' }).click();
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect(guest.getByText('Partida pausada pelo anfitrião.')).toBeVisible();
  await expect(guest.getByRole('button', { name: 'Testar habilidade' })).toBeDisabled();

  await page.getByRole('button', { name: 'Retomar' }).click();
  await expect(guest.getByText('Partida pausada pelo anfitrião.')).toBeHidden();
  await expect(guest.getByRole('button', { name: 'Testar habilidade' })).toBeEnabled();

  await page.getByRole('button', { name: 'Encerrar a partida' }).click();
  await page
    .getByRole('dialog', { name: 'Encerrar a partida' })
    .getByRole('button', { name: 'Encerrar', exact: true })
    .click();
  await expect(guest.getByRole('heading', { name: 'Partida encerrada.' })).toBeVisible();
  await guestContext.close();
});

test('um código de convite errado não deixa entrar na mesa', async ({ page, browser }) => {
  await createTable(page, 'Ana', 'Mira');
  const link = await page.getByLabel('Link do convite').inputValue();
  const tableId = /\/entrar\/([^/]+)\//.exec(link)?.[1] ?? '';

  // Outro navegador: o do anfitrião já tem acesso à mesa e iria direto a ela.
  const context = await browser.newContext();
  const stranger = await context.newPage();
  await stranger.goto(`/#/entrar/${tableId}/codigo-errado`);
  await stranger.getByLabel('Seu nome').fill('Intruso');
  await stranger.getByRole('button', { name: 'Entrar' }).click();
  await expect(stranger.getByRole('alert')).toBeVisible();
  await expect(stranger.getByLabel('Nome do personagem')).toBeHidden();
  await context.close();
});

test('quem entra com a campanha já iniciada cai direto no jogo', async ({ page, browser }) => {
  await createTable(page, 'Ana', 'Mira');
  const link = await page.getByLabel('Link do convite').inputValue();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await expect(page.getByRole('region', { name: 'A história' })).toBeVisible();

  const context = await browser.newContext();
  const late = await context.newPage();
  await late.goto(link);
  await late.getByLabel('Seu nome').fill('Bia');
  await late.getByRole('button', { name: 'Entrar' }).click();
  await late.getByLabel('Nome do personagem').fill('Tato');
  await late.getByRole('button', { name: 'Salvar e ir para a sala' }).click();

  await expect(late.getByRole('region', { name: 'A história' })).toBeVisible();
  await openActions(late);
  await expect(late.getByRole('button', { name: 'Testar habilidade' })).toBeEnabled();
  await context.close();
});

test('o anfitrião conversa com um NPC por um assunto do autor, sem LLM, e o grupo lê a resposta', async ({
  page,
  browser,
}) => {
  await createTable(page, 'Ana', 'Mira');
  const link = await page.getByLabel('Link do convite').inputValue();
  const guestContext = await browser.newContext();
  const guest = await guestContext.newPage();
  await guest.goto(link);
  await guest.getByLabel('Seu nome').fill('Bia');
  await guest.getByRole('button', { name: 'Entrar' }).click();
  await guest.getByLabel('Nome do personagem').fill('Tato');
  await guest.getByRole('button', { name: 'Salvar e ir para a sala' }).click();
  await expect(page.getByText('Tato')).toBeVisible();
  await page.getByRole('button', { name: 'Iniciar campanha' }).click();
  await expect(page.getByRole('region', { name: 'A história' })).toContainText(
    'A partida começou.',
  );

  // Bram começa na vila: sem LLM só os assuntos do autor aparecem (nada de campo livre).
  await openActions(page);
  await page.getByRole('button', { name: 'Conversar', exact: true }).click();
  const topics = page.getByRole('group', { name: 'Assuntos com Bram' });
  await expect(topics).toBeVisible();
  await expect(page.getByLabel('Dizer algo a Bram')).toBeHidden();
  await topics.getByText('Perguntar do ofício').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Conversar', exact: true }).click();

  // A fala do autor chega ao feed dos dois.
  for (const who of [page, guest]) {
    await expect(who.getByRole('region', { name: 'A história' })).toContainText(
      'Forjo o que a vila precisa',
      {
        timeout: 20_000,
      },
    );
  }
  await guestContext.close();
});
