import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const src = join(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * Os `dv-notice` de tom `info` (explícito ou pelo padrão, sem `kind`) que ainda existem, por arquivo. `info` não é aviso
 * (rule 13): é nota ou popover. A lista **só encolhe**: um uso novo falha o teste, e migrar um uso obriga a baixar o
 * número aqui. Quando o popover existir e os usos migrarem, a lista esvazia e o tom `info` sai do componente. Não olha
 * `[kind]` dinâmico (nenhum resolve para `info` hoje).
 */
const ALLOWED: Record<string, number> = {
  'app/features/campaign/pages/tables-page/tables-page.html': 1,
  'app/features/editor/pages/edit-page/edit-page.html': 1,
  'app/features/invite/pages/invite-page/invite-page.html': 1,
  'app/features/settings/pages/settings-page/settings-page.html': 3,
  'app/features/table/components/action-dock/action-dock.html': 1,
  'app/features/table/components/lobby/lobby.html': 1,
  'app/features/table/host/host-sheet.html': 1,
  'app/features/table/pages/table-page/table-page.html': 2,
};

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

/** Quantos `<dv-notice>` de tom `info` há em cada template. */
function infoNotices(): Record<string, number> {
  const found: Record<string, number> = {};
  for (const file of walk(src).filter((f) => f.endsWith('.html'))) {
    const html = readFileSync(file, 'utf8');
    const count = (html.match(/<dv-notice\b[^>]*>/g) ?? []).filter((tag) => {
      if (tag.includes('[kind]')) {
        return false;
      }
      const kind = /\bkind="(\w+)"/.exec(tag)?.[1];
      return kind === undefined || kind === 'info';
    }).length;
    if (count > 0) {
      found[relative(src, file)] = count;
    }
  }
  return found;
}

describe('dv-notice de tom info: lista permitida que só encolhe', () => {
  const found = infoNotices();

  it('nenhum arquivo ganha um aviso info novo', () => {
    const grew = Object.entries(found).filter(([file, count]) => count > (ALLOWED[file] ?? 0));
    expect(grew, 'use nota ou popover no lugar de aviso info (rule 13)').toEqual([]);
  });

  it('a lista acompanha o que migrou: baixe o número de quem já não tem mais', () => {
    const stale = Object.entries(ALLOWED).filter(([file, count]) => (found[file] ?? 0) < count);
    expect(stale, 'atualize ALLOWED em tools/notice-info.spec.ts').toEqual([]);
  });
});
