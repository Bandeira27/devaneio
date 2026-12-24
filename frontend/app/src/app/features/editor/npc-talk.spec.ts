import type { Campaign, NpcTalk } from '@contract/api_responses';
import { newTopic } from '@shared/game/talk-edit';
import { hostCampaign } from '../../testing/fixtures';
import { open } from './editor.testing';

const topic = { ...newTopic([]), id: 'oficio', label: 'O ofício', text: 'Forjo.' };
const talk: NpcTalk = { mode: 'both', voice: 'Seco.', topics: [topic] };

function withTalk(value: NpcTalk | null): Campaign {
  return {
    ...hostCampaign,
    id: 'c',
    npcs: hostCampaign.npcs.map((n) => (n.id === 'ferreiro' ? { ...n, talk: value } : n)),
  };
}

async function openNpcs(value: NpcTalk | null) {
  const app = await open('/c/c/roteiro', { campaign: withTalk(value) });
  await app.click('a[href="/c/c/roteiro/npcs"]');
  await app.click('a[href="/c/c/roteiro/npcs/0"]');
  const talkOf = () => app.root().querySelector('dv-npc-talk') as HTMLElement;
  const last = () => (app.validations.at(-1) as Campaign).npcs[0]?.talk;
  const select = (label: string): HTMLSelectElement =>
    Array.from(talkOf().querySelectorAll('dv-select'))
      .find((s) => s.textContent?.includes(label))
      ?.querySelector('select') as HTMLSelectElement;
  const pick = async (el: HTMLSelectElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    await app.settle();
    await app.answer();
  };
  const type = async (el: HTMLInputElement | HTMLTextAreaElement, value: string) => {
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    await app.settle();
    await app.answer();
  };
  return { ...app, talkOf, last, select, pick, type };
}

describe('Editor de campanhas: conversa do NPC', () => {
  it('um NPC sem conversa oferece o modo e não mostra voz nem assuntos', async () => {
    const { talkOf, select } = await openNpcs(null);
    expect(select('Como conversa').value).toBe('none');
    expect(talkOf().textContent).not.toContain('Voz');
    expect(talkOf().querySelector('dv-list-editor')).toBeNull();
  });

  it('escolher um modo com falas escritas já cria um assunto, e "não conversa" apaga tudo', async () => {
    const { select, pick, last } = await openNpcs(null);
    await pick(select('Como conversa'), 'lines');
    expect(last()).toMatchObject({ mode: 'lines', topics: [{ id: 'novo-assunto' }] });
    await pick(select('Como conversa'), 'none');
    expect(last()).toBeNull();
  });

  it('o modo livre pede a voz e aceita zero assuntos', async () => {
    const { select, pick, last, talkOf } = await openNpcs(null);
    await pick(select('Como conversa'), 'free');
    expect(last()).toMatchObject({ mode: 'free', topics: [] });
    expect(talkOf().textContent).toContain('Voz');
  });

  it('editar o rótulo e a fala de um assunto vai à campanha sem mexer no id', async () => {
    const { talkOf, type, last } = await openNpcs(talk);
    const field = (label: string) =>
      Array.from(talkOf().querySelectorAll('dv-field'))
        .find((f) => f.textContent?.includes(label))
        ?.querySelector('input, textarea') as HTMLInputElement;
    await type(field('Assunto'), 'O trabalho');
    await type(field('O que o NPC diz'), 'Forjo foices.');
    expect(last()?.topics[0]).toMatchObject({
      id: 'oficio',
      label: 'O trabalho',
      text: 'Forjo foices.',
    });
  });

  it('ligar o teste mostra a dificuldade e a fala de falha; desligar apaga a falha', async () => {
    const { talkOf, select, pick, last } = await openNpcs(talk);
    expect(talkOf().textContent).not.toContain('Se o teste falhar');
    await pick(select('Teste ao falar'), 'lutar');
    expect(last()?.topics[0]?.check).toMatchObject({ skill: 'lutar' });
    expect(talkOf().textContent).toContain('Se o teste falhar');
    // O motor, com a falha vazia, diz que o NPC não se deixa convencer: a dica não pode prometer a mesma fala.
    expect(talkOf().textContent).toContain('Vazio: ele não se deixa convencer.');
    expect(talkOf().textContent).not.toContain('mesma fala');
    await pick(select('Teste ao falar'), '');
    expect(last()?.topics[0]).toMatchObject({ check: null, text_fail: '' });
  });

  it('as marcas do assunto são caixas de marcar', async () => {
    const { talkOf, settle, answer, last } = await openNpcs(talk);
    const boxes = Array.from(talkOf().querySelectorAll<HTMLInputElement>('input[type=checkbox]'));
    expect(boxes.map((b) => b.checked)).toEqual([true, false, false]);
    boxes[2]?.click();
    await settle();
    await answer();
    expect(last()?.topics[0]?.costs_action).toBe(true);
  });

  it('tirar a conversa de um NPC que já a tem oferece desfazer', async () => {
    const { select, pick, last, text } = await openNpcs(talk);
    await pick(select('Como conversa'), 'none');
    expect(last()).toBeNull();
    expect(text()).toContain('Conversa tirada');
  });
});
