import { defineConfig } from '@playwright/test';

const port = process.env['E2E_PORT'] ?? '8799';

/**
 * Testes end-to-end: o app Angular já construído (`npm run build`) falando com o servidor Python
 * de verdade, sem LLM. Rodam no Chrome do sistema, para não baixar um navegador só para o teste.
 */
export default defineConfig({
  testDir: '.',
  testMatch: '*.e2e.ts',
  fullyParallel: true,
  workers: Number(process.env['E2E_WORKERS'] ?? 4),
  retries: process.env['CI'] ? 1 : 0,
  reporter: process.env['CI'] ? 'github' : 'list',
  use: {
    baseURL: `http://localhost:${port}`,
    channel: 'chrome',
    locale: 'pt-BR',
    trace: 'retain-on-failure',
  },
  outputDir: '../node_modules/.cache/e2e-results',
  webServer: {
    command: 'node e2e/serve.mjs',
    cwd: '..',
    url: `http://localhost:${port}/campaigns`,
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
