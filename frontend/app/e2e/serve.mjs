// Sobe o servidor da mesa para os testes end-to-end: pastas de dados e de campanhas descartáveis,
// sem LLM e sem navegador. O que o teste faz (inclusive no editor) nunca toca `campaigns/` nem `mesas/`.
import { spawn } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(app, '../..');
const port = process.env.E2E_PORT ?? '8799';

const work = mkdtempSync(join(tmpdir(), 'devaneio-e2e-'));
const campaigns = join(work, 'campanhas');
// Só a campanha de exemplo: outras que o dono tenha na pasta do repositório não entram nos testes.
mkdirSync(campaigns);
copyFileSync(join(root, 'campaigns/sombra-do-vale.json'), join(campaigns, 'sombra-do-vale.json'));

const server = spawn(
  join(root, 'backend/.venv/bin/python'),
  [
    '-m',
    'devaneio.server',
    '--sem-llm',
    '--sem-navegador',
    '--porta',
    port,
    '--campanhas',
    campaigns,
    '--dados',
    join(work, 'mesas'),
    '--web',
    join(app, 'dist/devaneio/browser'),
  ],
  { stdio: process.env.E2E_VERBOSE ? 'inherit' : 'ignore' },
);

const stop = () => {
  server.kill('SIGTERM');
};
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
server.on('exit', (code) => {
  rmSync(work, { recursive: true, force: true });
  process.exit(code ?? 0);
});
