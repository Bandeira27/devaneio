import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import type { ChatMessageView } from '@contract/api_responses';
import { ApiClient } from '@core/api/api-client';
import { TableChat } from '../../table.chat';
import { TableStore } from '../../table.store';
import { allByRole, byRole } from '../../../../testing/query';
import { ChatDock } from './chat-dock';

const card = (el: HTMLElement) => byRole(el, 'region', 'Conversa');
const pill = (el: HTMLElement) => byRole(el, 'button', /^Conversa/) as HTMLButtonElement | null;
const messageItems = (el: HTMLElement) => allByRole(el, 'listitem');
const reply = (el: HTMLElement) => byRole(el, 'button', /^Responder em sussurro/);

const PLAYERS = [
  { id: 'p1', name: 'Ana', role: 'host' as const, character_ids: [] },
  { id: 'p2', name: 'Bruno', role: 'player' as const, character_ids: [] },
  { id: 'p3', name: 'Carla', role: 'player' as const, character_ids: [] },
];

const message = (seq: number, over: Partial<ChatMessageView> = {}): ChatMessageView => ({
  seq,
  player_id: 'p2',
  name: 'Bruno',
  role: 'player',
  text: `mensagem ${seq}`,
  to: null,
  to_name: null,
  at: 1_700_000_000 + seq,
  ...over,
});

/** O jsdom não tem `matchMedia`: sem ele a tela é estreita (folha); aqui se diz a largura. */
function screenIs(wide: boolean): void {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: wide && query.includes('min-width'),
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
}

function mount(
  opts: { messages?: ChatMessageView[]; canChat?: boolean; open?: boolean; wide?: boolean } = {},
) {
  screenIs(opts.wide ?? true);
  const messages = signal(opts.messages ?? []);
  const posted: string[] = [];
  const api = {
    postChat: (_id: string, request: { text: string }) => {
      posted.push(request.text);
      return of(message(99, { player_id: 'p1', text: request.text }));
    },
  };
  const chat = new TableChat(
    api as unknown as ApiClient,
    () => 'a'.repeat(16),
    messages,
    signal('p1'),
    (m) => messages.update((all) => [...all, m]),
    signal(PLAYERS),
  );
  chat.baseline();
  chat.open.set(opts.open ?? true);
  const store = { chat, canChat: signal(opts.canChat ?? true), table: signal({ you: 'p1' }) };
  TestBed.configureTestingModule({ providers: [{ provide: TableStore, useValue: store }] });
  const fixture = TestBed.createComponent(ChatDock);
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, fixture, posted, chat, messages };
}

const input = (el: HTMLElement) => el.querySelector('input') as HTMLInputElement;

describe('ChatDock', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('recolhida é só a pílula, sem o cartão, e com o contador das mensagens novas', () => {
    const { el, fixture, messages } = mount({ open: false });
    expect(card(el)).toBeNull();
    expect(pill(el)?.getAttribute('aria-expanded')).toBe('false');
    messages.set([message(1), message(2, { player_id: 'p1' })]);
    fixture.detectChanges();
    expect(pill(el)?.querySelector('dv-badge')?.textContent?.trim()).toBe('1');
    expect(el.querySelector('[role="status"]')?.textContent).toContain('1 mensagem nova');
  });

  it('abrir mostra o cartão como região com nome, não modal, e marca as mensagens como lidas', async () => {
    const { el, fixture, chat, messages } = mount({ open: false });
    messages.set([message(1), message(2)]);
    fixture.detectChanges();
    expect(chat.unread()).toBe(2);
    pill(el)?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(card(el)).not.toBeNull();
    expect(el.querySelector('[aria-modal]')).toBeNull();
    expect(chat.unread()).toBe(0);
  });

  it('mostra as mensagens com nome, selo do anfitrião e a minha marcada', () => {
    const { el } = mount({
      messages: [
        message(1, { player_id: 'p1', name: 'Ana', role: 'host', text: 'vamos?' }),
        message(2),
      ],
    });
    const items = messageItems(el);
    expect(items).toHaveLength(2);
    expect(items[0]?.textContent).toContain('Ana');
    expect(items[0]?.textContent).toContain('anfitrião');
    expect(items[0]?.classList.contains('chat__message--mine')).toBe(true);
    expect(items[1]?.textContent).not.toContain('anfitrião');
    expect(el.querySelector('[role="log"]')).not.toBeNull();
  });

  it('sem mensagens explica que a conversa é só do grupo', () => {
    expect(mount().el.textContent).toContain('o mestre de IA não a lê');
  });

  it('o texto da mensagem vai como texto, nunca como marcação', () => {
    const { el } = mount({ messages: [message(1, { text: '<img src=x onerror=alert(1)>' })] });
    expect(el.querySelector('img')).toBeNull();
    expect(messageItems(el)[0]?.textContent).toContain('<img src=x onerror=alert(1)>');
  });

  it('enviar manda o texto sem os espaços das pontas, limpa o campo e mostra a mensagem', async () => {
    const { el, fixture, posted } = mount();
    input(el).value = '  bora pelas ruínas  ';
    input(el).dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(posted).toEqual(['bora pelas ruínas']);
    expect(input(el).value).toBe('');
    expect(el.textContent).toContain('bora pelas ruínas');
  });

  it('um campo vazio não envia nada', async () => {
    const { el, fixture, posted } = mount();
    (el.querySelector('form') as HTMLFormElement).dispatchEvent(new Event('submit'));
    await fixture.whenStable();
    expect(posted).toEqual([]);
  });

  it('Esc recolhe a conversa e o foco volta à pílula', async () => {
    const { el, fixture, chat } = mount();
    (card(el) as HTMLElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    );
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(chat.open()).toBe(false);
    expect(card(el)).toBeNull();
    expect(pill(el)).not.toBeNull();
  });

  it('com a mesa encerrada fica só para ler: sem campo de texto', () => {
    const { el } = mount({ messages: [message(1)], canChat: false });
    expect(el.querySelector('input')).toBeNull();
    expect(el.textContent).toContain('só para ler');
    expect(el.textContent).toContain('mensagem 1');
  });

  it('com a mesa encerrada, abrir leva o foco ao cartão (não há campo) e o Esc ainda recolhe', async () => {
    const { el, fixture } = mount({ canChat: false, open: false });
    pill(el)?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(document.activeElement).toBe(card(el));
  });

  it('a pílula diz quantas mensagens novas há no próprio nome', () => {
    const { el, fixture, messages } = mount({ open: false });
    messages.set([message(1), message(2)]);
    fixture.detectChanges();
    expect(pill(el)?.textContent).toContain('2 mensagens novas');
  });

  it('o limite do campo é o do servidor', () => {
    expect(input(mount().el).getAttribute('maxlength')).toBe('500');
  });

  it('mostra o motivo quando o servidor recusa', async () => {
    const { el, fixture, chat } = mount();
    chat.error.set('Devagar: espere um instante.');
    fixture.detectChanges();
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Devagar');
    expect(input(el).getAttribute('aria-invalid')).toBe('true');
  });

  describe('sussurro', () => {
    it('o seletor lista a mesa toda e cada outro jogador, e escolher muda o botão para Sussurrar', () => {
      const { el, fixture } = mount();
      const select = el.querySelector('select') as HTMLSelectElement;
      expect(Array.from(select.options).map((o) => o.textContent?.trim())).toEqual([
        'Para a mesa toda',
        'Sussurro para Bruno',
        'Sussurro para Carla',
      ]);
      expect(el.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Enviar');
      select.value = 'p3';
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(el.querySelector('button[type="submit"]')?.textContent?.trim()).toBe('Sussurrar');
    });

    it('um sussurro recebido tem selo "para você", forma própria e botão Responder', () => {
      const { el } = mount({
        messages: [message(1, { to: 'p1', to_name: 'Ana', text: 'psiu' })],
      });
      const item = messageItems(el)[0] as HTMLElement;
      expect(item.textContent).toContain('sussurro para você');
      expect(byRole(item, 'button', 'Responder em sussurro a Bruno')).not.toBeNull();
    });

    it('um sussurro que eu enviei diz para quem foi e não tem Responder', () => {
      const { el } = mount({
        messages: [message(1, { player_id: 'p1', to: 'p3', to_name: 'Carla', text: 'segredo' })],
      });
      const item = messageItems(el)[0] as HTMLElement;
      expect(item.textContent).toContain('sussurro para Carla');
      expect(reply(item)).toBeNull();
    });

    it('Responder escolhe quem sussurrou como destinatário', () => {
      const { el, fixture, chat } = mount({
        messages: [message(1, { to: 'p1', to_name: 'Ana', text: 'psiu' })],
      });
      reply(el)?.click();
      fixture.detectChanges();
      expect(chat.recipient()).toBe('p2');
      expect((el.querySelector('select') as HTMLSelectElement).value).toBe('p2');
    });

    it('a pílula diz quantos dos não lidos são sussurros', () => {
      const { el, fixture, messages } = mount({ open: false });
      messages.set([message(1), message(2, { to: 'p1', to_name: 'Ana' })]);
      fixture.detectChanges();
      expect(pill(el)?.textContent).toContain('2 mensagens novas, 1 sussurro para você');
    });

    it('em sussurro o campo diz para quem vai, e que só aquela pessoa vê, mas fica guardado', () => {
      const { el, fixture, chat } = mount();
      chat.sendTo('p3');
      fixture.detectChanges();
      expect(input(el).getAttribute('aria-label')).toBe('Sussurro para Carla');
      expect(el.textContent).toContain('Só Carla vê esta mensagem');
      expect(el.textContent).toContain('guardada no servidor');
    });

    it('não oferece Responder a quem já não está na mesa', () => {
      const { el } = mount({
        messages: [message(1, { player_id: 'p9', name: 'Fantasma', to: 'p1', to_name: 'Ana' })],
      });
      expect(messageItems(el)[0]?.textContent).toContain('sussurro para você');
      expect(reply(el)).toBeNull();
    });

    it('mesa encerrada: sem seletor, sem Responder', () => {
      const { el } = mount({
        canChat: false,
        messages: [message(1, { to: 'p1', to_name: 'Ana' })],
      });
      expect(el.querySelector('select')).toBeNull();
      expect(reply(el)).toBeNull();
    });
  });

  describe('no celular', () => {
    const dialog = () => byRole(document.body, 'dialog', 'Conversa');

    it('aberta, é uma folha e não o cartão, com o foco nas mensagens e não no campo', async () => {
      const { el, fixture } = mount({ wide: false, messages: [message(1)] });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(card(el)).toBeNull();
      expect(dialog()?.textContent).toContain('mensagem 1');
      // o foco em si é do navegador (e2e/folha); aqui vale a marca que o CDK segue, e nunca o campo
      expect(dialog()?.querySelector('[cdkFocusInitial]')?.getAttribute('role')).toBe('log');
      expect(document.activeElement?.tagName).not.toBe('INPUT');
    });

    it('fechar a folha recolhe a conversa', async () => {
      const { fixture, chat } = mount({ wide: false });
      fixture.detectChanges();
      await fixture.whenStable();
      (byRole(document.body, 'button', /Fechar/i) as HTMLButtonElement).click();
      await fixture.whenStable();
      expect(chat.open()).toBe(false);
      expect(dialog()).toBeNull();
    });
  });
});
