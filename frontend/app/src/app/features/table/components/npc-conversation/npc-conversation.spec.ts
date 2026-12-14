import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import type { ConversationLine, ConversationView } from '@contract/api_responses';
import { TableStore } from '../../table.store';
import { NpcConversation } from './npc-conversation';

const view = (over: Partial<ConversationView> = {}): ConversationView => ({
  npc_id: 'ferreiro',
  npc_name: 'Bram',
  mode: 'both',
  here: true,
  open_topics: [],
  exchanges: [
    {
      turn: 1,
      character_id: 'aria',
      character_name: 'Aria',
      topic_id: 'oficio',
      said: 'Qual o seu ofício?',
      reply: 'Forjo.',
      scene: '',
      passed: true,
    },
    {
      turn: 2,
      character_id: 'aria',
      character_name: 'Aria',
      topic_id: 'desconto',
      said: 'Faz mais barato?',
      reply: '',
      scene: '',
      passed: false,
    },
  ],
  ...over,
});

@Component({
  imports: [NpcConversation],
  template: '<dv-npc-conversation npcId="ferreiro" npcName="Bram" />',
})
class Host {}

function mount(reply: () => Promise<ConversationView>) {
  const revision = signal(1);
  const conversation = vi.fn(reply);
  TestBed.configureTestingModule({
    providers: [
      { provide: TableStore, useValue: { conversation, table: () => ({ revision: revision() }) } },
    ],
  });
  const fixture = TestBed.createComponent(Host);
  fixture.detectChanges();
  const el = fixture.nativeElement as HTMLElement;
  const open = async (): Promise<void> => {
    const details = el.querySelector('details') as HTMLDetailsElement;
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  return { el, fixture, conversation, open, revision };
}

describe('NpcConversation', () => {
  it('a falha com texto do autor aparece como narração, sem o nome do NPC', async () => {
    const [, lost] = view().exchanges as [ConversationLine, ConversationLine];
    const scene = 'Bram vira o rosto para a bigorna e não diz mais nada.';
    const { el, open } = mount(() => Promise.resolve(view({ exchanges: [{ ...lost, scene }] })));
    await open();
    const reply = el.querySelector('.talk__reply');
    expect(reply?.textContent).toContain(scene);
    expect(reply?.querySelector('strong')).toBeNull(); // ninguém "diz" isso
    expect(reply?.textContent).not.toContain('não se deixou convencer');
  });

  it('fechado não lê nada', () => {
    const { conversation } = mount(() => Promise.resolve(view()));
    expect(conversation).not.toHaveBeenCalled();
  });

  it('ao abrir lê e mostra as trocas, com a falha sem fala dita em palavras', async () => {
    const { el, conversation, open } = mount(() => Promise.resolve(view()));
    await open();
    expect(conversation).toHaveBeenCalledWith('ferreiro');
    const text = el.querySelector('.talks')?.textContent ?? '';
    expect(text).toContain('Aria: Qual o seu ofício?');
    expect(text).toContain('Bram: Forjo.');
    expect(text).toContain('Bram não se deixou convencer.');
  });

  it('sem conversa diz que ninguém falou ainda', async () => {
    const { el, open } = mount(() => Promise.resolve(view({ exchanges: [] })));
    await open();
    expect(el.textContent).toContain('Ninguém conversou com Bram ainda.');
  });

  it('aberto, relê quando a mesa anda', async () => {
    const { conversation, open, revision, fixture } = mount(() => Promise.resolve(view()));
    await open();
    revision.set(2);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(conversation).toHaveBeenCalledTimes(2);
  });

  it('uma releitura que falha mantém o que já foi lido, com o erro junto', async () => {
    let calls = 0;
    const { el, open, revision, fixture } = mount(() =>
      ++calls === 1 ? Promise.resolve(view()) : Promise.reject(new Error('caiu')),
    );
    await open();
    revision.set(2);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('dv-state')?.getAttribute('role')).toBe('alert');
    expect(el.querySelectorAll('.talk')).toHaveLength(2);
  });

  it('falha mostra o erro e "Tentar de novo" lê outra vez', async () => {
    let calls = 0;
    const { el, conversation, open, fixture } = mount(() =>
      ++calls === 1 ? Promise.reject(new Error('caiu')) : Promise.resolve(view()),
    );
    await open();
    expect(el.querySelector('dv-state')?.getAttribute('role')).toBe('alert');
    (el.querySelector('[dvStateAction]') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(conversation).toHaveBeenCalledTimes(2);
    expect(el.querySelectorAll('.talk')).toHaveLength(2);
  });
});
