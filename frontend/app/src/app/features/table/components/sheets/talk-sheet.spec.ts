import { TestBed } from '@angular/core/testing';
import { byRole } from '../../../../testing/query';
import type { ConversationView } from '@contract/api_responses';
import { SHEET_DATA, SheetRef } from '@shared/ui/sheet/sheet';
import { TalkSheet, type TalkSheetData } from './talk-sheet';

const view = (over: Partial<ConversationView> = {}): ConversationView => ({
  npc_id: 'ferreiro',
  npc_name: 'Bram',
  mode: 'lines',
  here: true,
  open_topics: [
    {
      id: 'oficio',
      label: 'Perguntar do ofício',
      check: false,
      check_skill: null,
      costs_action: false,
    },
    {
      id: 'irmao',
      label: 'Falar do irmão',
      check: true,
      check_skill: 'Persuadir',
      costs_action: true,
    },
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

/** Os assuntos são opções de uma escolha única (a primeira entre as do NPC, se houver mais de um NPC). */
const topicRadios = (el: HTMLElement) =>
  Array.from(el.querySelectorAll<HTMLInputElement>('.topics input[type="radio"]'));
const confirm = (el: HTMLElement) => el.querySelector('button[type="submit"]') as HTMLButtonElement;

describe('TalkSheet', () => {
  it('lê a conversa do NPC e lista os assuntos, com o que cada um exige', async () => {
    const { el, conversation } = await mount(ONE, () => Promise.resolve(view()));
    expect(conversation).toHaveBeenCalledWith('ferreiro');
    const options = Array.from(el.querySelectorAll('.topics .option'));
    expect(options.map((o) => o.querySelector('.label')?.textContent)).toEqual([
      'Perguntar do ofício',
      'Falar do irmão',
    ]);
    // Os dois lados ficam ditos: o que gasta a ação e o que é de graça, e o teste diz a perícia.
    expect(options[0]?.querySelector('.detail')?.textContent).toBe('Não gasta a ação');
    expect(options[1]?.querySelector('.detail')?.textContent).toBe(
      'Pede um teste de Persuadir · Gasta a sua ação',
    );
    expect(el.querySelector('textarea')).toBeNull();
  });

  it('escolher um assunto só o marca: quem age é o botão Conversar', async () => {
    const { el, close, fixture } = await mount(ONE, () => Promise.resolve(view()));
    topicRadios(el)[1]?.click();
    fixture.detectChanges();
    expect(close).not.toHaveBeenCalled();
    confirm(el).click();
    expect(close).toHaveBeenCalledWith({ kind: 'topic', npc: 'ferreiro', topic: 'irmao' });
  });

  it('sem nada escolhido o botão Conversar fica bloqueado, com o motivo ligado, e não manda nada', async () => {
    const { el, close, fixture } = await mount(ONE, () => Promise.resolve(view()));
    expect(confirm(el).getAttribute('aria-disabled')).toBe('true');
    expect(confirm(el).getAttribute('aria-describedby')).toBe('talk-reason');
    expect(el.querySelector('#talk-reason')?.textContent).toContain('Escolha um assunto.');
    confirm(el).click();
    expect(close).not.toHaveBeenCalled();
    topicRadios(el)[0]?.click();
    fixture.detectChanges();
    expect(confirm(el).getAttribute('aria-disabled')).not.toBe('true');
    expect(el.querySelector('#talk-reason')).toBeNull();
  });

  it('sem assunto aberto e sem conversa livre, diz que não há o que conversar', async () => {
    const { el } = await mount(ONE, () => Promise.resolve(view({ open_topics: [] })));
    expect(el.textContent).toContain('Bram não tem o que conversar agora.');
    expect(el.querySelector('.topics')).toBeNull();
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

  it('o texto livre vazio bloqueia; com texto o botão devolve o que foi dito', async () => {
    const { el, close, fixture } = await mount(TWO, () =>
      Promise.resolve(view({ mode: 'free', open_topics: [] })),
    );
    expect(confirm(el).getAttribute('aria-disabled')).toBe('true');
    expect(el.querySelector('#talk-reason')?.textContent).toContain('escreva algo');
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    area.value = '  Bom dia, Bram.  ';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    confirm(el).click();
    expect(close).toHaveBeenCalledWith({ kind: 'free', npc: 'ferreiro', text: 'Bom dia, Bram.' });
  });

  it('o contador fica logo abaixo do campo, não no rodapé', async () => {
    const { el, fixture } = await mount(TWO, () =>
      Promise.resolve(view({ mode: 'free', open_topics: [] })),
    );
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'Oi';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    const count = el.querySelector('dv-field .dv-sheet__count');
    expect(count?.textContent?.trim()).toBe('2/300');
    expect(
      byRole(el, 'button', 'Cancelar')?.closest('dv-sheet-foot')?.querySelector('.dv-note'),
    ).toBeNull();
  });

  it('assunto e texto são um ou outro: escrever tira a escolha, e escolher apaga o texto', async () => {
    const { el, fixture } = await mount(TWO, () => Promise.resolve(view({ mode: 'both' })));
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    topicRadios(el)[0]?.click();
    fixture.detectChanges();
    area.value = 'Oi';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(topicRadios(el).some((r) => r.checked)).toBe(false);
    topicRadios(el)[1]?.click();
    fixture.detectChanges();
    expect(area.value).toBe('');
  });

  it('o foco vai ao primeiro assunto quando a conversa chega', async () => {
    const { el } = await mount(ONE, () => Promise.resolve(view()));
    await new Promise((resolve) => setTimeout(resolve));
    expect(document.activeElement).toBe(topicRadios(el)[0]);
  });

  it('trocar de NPC apaga o que ia ao outro e lê a conversa do novo', async () => {
    const { el, conversation, fixture } = await mount(TWO, () =>
      Promise.resolve(view({ mode: 'free', open_topics: [] })),
    );
    const area = el.querySelector('textarea') as HTMLTextAreaElement;
    area.value = 'Oi';
    area.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    (el.querySelectorAll('input[type="radio"]')[1] as HTMLInputElement).click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(conversation).toHaveBeenLastCalledWith('sacerdote');
    expect((el.querySelector('textarea') as HTMLTextAreaElement).value).toBe('');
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
    expect(topicRadios(el)).toHaveLength(2);
  });
});
