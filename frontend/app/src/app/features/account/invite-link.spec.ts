import { parseInviteLink } from './invite-link';

const TABLE = 'a1b2c3d4e5f60718';

describe('parseInviteLink', () => {
  it('lê a mesa e o código de um link de convite', () => {
    expect(parseInviteLink(`https://mesa.exemplo.com/entrar/${TABLE}/AbC_-123`)).toEqual({
      tableId: TABLE,
      inviteCode: 'AbC_-123',
    });
  });

  it('aceita espaços em volta e busca ou âncora depois', () => {
    expect(parseInviteLink(`  http://x/entrar/${TABLE}/cod?a=1  `)?.inviteCode).toBe('cod');
    expect(parseInviteLink(`http://x/entrar/${TABLE}/cod#f`)?.inviteCode).toBe('cod');
  });

  it('recusa o que não é link de convite', () => {
    expect(parseInviteLink('')).toBeNull();
    expect(parseInviteLink('codigo-solto')).toBeNull();
    expect(parseInviteLink(`http://x/entrar/${TABLE}`)).toBeNull();
    expect(parseInviteLink('http://x/entrar/curto/cod')).toBeNull();
  });
});
