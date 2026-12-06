import { TestBed } from '@angular/core/testing';
import type { ConversationView } from '@contract/api_responses';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { TalkSheet, type TalkSheetData } from './talk-sheet';

const view = (over: Partial<ConversationView> = {}): ConversationView => ({
  npc_id: 'ferreiro',
  npc_name: 'Bram',
  mode: 'lines',
  here: true,
  open_topics: [
    { id: 'oficio', label: 'Perguntar do ofício', check: false, costs_action: false },
    { id: 'irmao', label: 'Falar do irmão', check: true, costs_action: true },
  ],
  exchanges: [],
  ...over,
});

async function mount(base: Omit<TalkSheetData, 'load'>, reply: () => Promise<ConversationView>) {
  const close = vi.fn();
  const conversation = vi.fn(reply);
  const data: TalkSheetData = { ...base, load: conversation };
  TestBed.configureTestingModule({
    providers: [
      { provide: SHEET_DATA, useValue: data },
      { provide: SheetRef, useValue: { close } },
    ],
  });
  const fixture = TestBed.createComponent(TalkSheet);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { el: fixture.nativeElement as HTMLElement, close, conversation, fixture };
}

const ONE = { npcs: [{ id: 'ferreiro', name: 'Bram' }], canFree: false };
const TWO = {
  npcs: [
    { id: 'ferreiro', name: 'Bram' },
    { id: 'sacerdote', name: 'Vael' },
  ],
  canFree: true,
};

describe('TalkSheet', () => {
  it('lê a conversa do NPC e lista os assuntos, com os selos de teste e de custo', async () => {
    const { el, conversation } = await mount(ONE, () => Promise.resolve(view()));
    expect(conversation).toHaveBeenCalledWith('ferreiro');
    const topics = Array.from(el.querySelectorAll('.topic'));
    expect(topics.map((t) => t.querySelector('.topic__label')?.textContent)).toEqual([
      'Perguntar do ofício',
      'Falar do irmão',
    ]);
    expect(topics[0]?.textContent).not.toContain('Teste');
    expect(topics[1]?.textContent).toContain('Teste');
    expect(topics[1]?.textContent).toContain('Gasta a ação');
    expect(el.querySelector('textarea')).toBeNull();
  });

  it('escolher um assunto devolve NPC e tópico', async () => {
    const { el, close, fixture } = await mount(ONE, () => Promise.resolve(view()));
    (el.querySelectorAll('.topic')[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(close).toHaveBeenCalledWith({ kind: 'topic', npc: 'ferreiro', topic: 'irmao' });
  });

  it('sem assunto aberto e sem conversa livre, diz que não há o que conversar', async () => {
    const { el } = await mount(ONE, () => Promise.resolve(view({ open_topics: [] })));
    expect(el.textContent).toContain('Bram não tem o que conversar agora.');
    expect(el.querySelector('.topic')).toBeNull();
  });

  it('conversa livre só aparece com o mestre de IA ligado e o NPC que a permite', async () => {
    const free = view({ mode: 'both' });
    const off = await mount({ ...TWO, canFree: false }, () => Promise.resolve(free));
    expect(off.el.querySelector('textarea')).toBeNull();
    TestBed.resetTestingModule();
    const lines = await mount(TWO, () => Promise.resolve(view({ mode: 'lines' })));
    expect(lines.el.querySelector('textarea')).toBeNull();
    TestBed.resetTestingModule();
    const on = await mount(TWO, () => Promise.resolve(free));
    expect(on.el.querySelector('textarea')).not.toBeNull();
  });

  it('o texto livre vazio pede texto; com texto devolve o que foi dito', async () => {
    const { el, close, fixture } = await mount(TWO, () =>
      Promise.resolve(view({ mode: 'free', open_topics: [] })),
    );
    const form = el.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(close).not.toHaveBeenCalled();
    expect(el.textContent).toContain('Escreva o que você quer dizer.');
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '  Bom dia, Bram.  ';
    area.dispatchEvent(new Event('input'));
    form.dispatchEvent(new Event('submit'));
    expect(close).toHaveBeenCalledWith({ kind: 'free', npc: 'ferreiro', text: 'Bom dia, Bram.' });
  });

  it('o foco vai ao primeiro assunto quando a conversa chega', async () => {
    const { el } = await mount(ONE, () => Promise.resolve(view()));
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(el.querySelector('.topic'));
  });

  it('o erro do campo some ao digitar, e trocar de NPC apaga o texto que ia ao outro', async () => {
    const { el, fixture } = await mount(TWO, () =>
      Promise.resolve(view({ mode: 'free', open_topics: [] })),
    );
    const form = el.querySelector('form') as HTMLFormElement;
    form.dispatchEvent(new Event('submit'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Escreva o que você quer dizer.');
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'Oi';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).not.toContain('Escreva o que você quer dizer.');
    (el.querySelectorAll('input[type="radio"]')[1] as HTMLInputElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((el.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
  });

  it('trocar de NPC lê a conversa do outro', async () => {
    const { el, conversation, fixture } = await mount(TWO, () => Promise.resolve(view()));
    (el.querySelectorAll('input[type="radio"]')[1] as HTMLInputElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(conversation).toHaveBeenLastCalledWith('sacerdote');
  });

  it('falha ao ler mostra o erro e "Tentar de novo" lê outra vez', async () => {
    let calls = 0;
    const { el, fixture, conversation } = await mount(ONE, () =>
      ++calls === 1 ? Promise.reject(new Error('caiu')) : Promise.resolve(view()),
    );
    expect(el.querySelector('dv-state')?.getAttribute('role')).toBe('alert');
    (el.querySelector('[dvStateAction]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(conversation).toHaveBeenCalledTimes(2);
    expect(el.querySelectorAll('.topic')).toHaveLength(2);
  });
});
