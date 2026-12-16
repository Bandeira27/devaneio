/** As seções da conta (`/conta/:id`), na ordem em que a barra lateral as lista. Quem desenha cada uma é `features/account`. */
export const ACCOUNT_SECTIONS = [
  { id: 'perfil', label: 'Perfil' },
  { id: 'mesas', label: 'Minhas mesas' },
  { id: 'amigos', label: 'Amigos' },
  { id: 'convites', label: 'Convites' },
  { id: 'personagens', label: 'Meus personagens' },
] as const;

/** O identificador de uma seção da conta, como aparece no endereço. */
export type AccountSectionId = (typeof ACCOUNT_SECTIONS)[number]['id'];

/** A seção que o endereço pede, ou `null` se ele não pede nenhuma (ou pede uma que não existe). */
export function accountSectionOf(id: string | undefined): AccountSectionId | null {
  return ACCOUNT_SECTIONS.find((section) => section.id === id)?.id ?? null;
}
