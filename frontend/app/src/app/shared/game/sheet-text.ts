import type { SheetField } from '@contract/api_responses';
import type { ChoiceOption } from './choice-option';
import { SHEET_LIMITS } from './campaign-edit';

/** Os tipos de campo da ficha, em palavras, com o que cada um pede ao jogador. */
export const SHEET_KINDS: readonly (ChoiceOption & { value: SheetField['kind'] })[] = [
  {
    value: 'text',
    label: 'Texto curto',
    detail: 'Uma linha: alcunha, origem.',
  },
  {
    value: 'note',
    label: 'Texto longo',
    detail: 'Vários parágrafos: história, aparência.',
  },
  {
    value: 'choice',
    label: 'Escolha',
    detail: 'Uma das opções que você escrever: classe, povo.',
  },
];

/** Quem lê o valor de um campo da ficha, em palavras (a ordem é a do formulário). */
export const SHEET_VISIBILITY: readonly (ChoiceOption & { value: SheetField['visible_to'] })[] = [
  { value: 'all', label: 'Todos veem' },
  {
    value: 'owner',
    label: 'Só o jogador e você',
  },
  { value: 'host', label: 'Só você' },
];

/** O maior tamanho que um campo de texto aceita (o dele, ou o teto do tipo); `null` numa escolha. */
export function textLimit(field: Pick<SheetField, 'kind' | 'max_length'>): number | null {
  return field.kind === 'choice' ? null : (field.max_length ?? SHEET_LIMITS[field.kind]);
}

/** Uma lista em português: "a", "a e b", "a, b e c". */
export function commaList(items: readonly string[]): string {
  if (items.length <= 1) {
    return items.join('');
  }
  return `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`;
}
