/** O que dizer do total de pontos dos atributos: quanto o sistema pede e quantos faltam gastar ou passam. */
export function budgetText(budget: number, remaining: number): string {
  const total = `Total de ${budget} ${budget === 1 ? 'ponto' : 'pontos'}`;
  const points = Math.abs(remaining);
  const unit = points === 1 ? 'ponto' : 'pontos';
  if (remaining === 0) {
    return `${total}: tudo gasto.`;
  }
  return remaining > 0
    ? `${total}: ${points === 1 ? 'falta' : 'faltam'} gastar ${points} ${unit}.`
    : `${total}: ${points === 1 ? 'passa' : 'passam'} ${points} ${unit}.`;
}
