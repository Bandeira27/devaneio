/** O elemento que o teste espera achar; se não achar, o erro diz que faltou. */
export function found<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) {
    throw new Error('elemento não achado');
  }
  return value;
}
