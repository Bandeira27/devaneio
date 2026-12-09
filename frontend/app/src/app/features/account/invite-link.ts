/** O que o cadastro de fora da máquina do servidor leva: a mesa e o código de um convite dela. */
export interface InviteRef {
  tableId: string;
  inviteCode: string;
}

const LINK = /\/entrar\/([a-f0-9]{16})\/([A-Za-z0-9_-]{1,100})(?:[/?#]|$)/;

/** Lê o link de convite colado pela pessoa (`.../entrar/<mesa>/<código>`); `null` se não parece um. */
export function parseInviteLink(text: string): InviteRef | null {
  const found = LINK.exec(text.trim());
  return found === null ? null : { tableId: found[1] ?? '', inviteCode: found[2] ?? '' };
}
