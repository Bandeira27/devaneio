import axe from 'axe-core';

/**
 * Exceções conhecidas do axe, por story (`arquivo › nome`) e regra. A lista só pode encolher: uma exceção que o axe
 * não vê mais faz o teste falhar até ser apagada, e uma violação nova não entra aqui sem justificativa.
 * Hoje está vazia: o catálogo inteiro passa.
 */
export const AXE_EXCEPTIONS: Readonly<Record<string, readonly string[]>> = {};

/**
 * Regras que o jsdom não consegue julgar. Contraste não entra porque o jsdom não tem as cores nem o layout de verdade
 * (os tokens têm a própria conferência em `tools/tokens.spec.ts`); `region` cobra que tudo esteja num marco, mas uma
 * story é só um pedaço de página.
 */
const OFF = { 'color-contrast': { enabled: false }, region: { enabled: false } } as const;

/** Violações do axe sob `root`, como `regra: elemento (por que)`; vazio quando está tudo certo. */
export async function axeViolations(root: HTMLElement): Promise<string[]> {
  let result;
  try {
    result = await axe.run(root, { rules: OFF });
  } finally {
    axe.teardown(); // limpa o cache da árvore: sem isso a próxima story, montada no mesmo documento, enxerga resíduos
  }
  return result.violations.flatMap((v) =>
    v.nodes.map((node) => `${v.id}: ${node.html.slice(0, 120)} (${v.help})`),
  );
}
