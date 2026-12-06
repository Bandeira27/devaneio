// Proxy do `npm start`: leva a API ao servidor Python e escreve uma linha legível por pedido.
const TARGET = 'http://127.0.0.1:8765';
const RESET = '\x1b[0m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const COLORS = { 2: '\x1b[32m', 3: '\x1b[36m', 4: '\x1b[33m', 5: '\x1b[31m' };
const color = process.stdout.isTTY && !process.env.NO_COLOR && process.env.TERM !== 'dumb';

const paint = (text, ...codes) => (color ? `${codes.join('')}${text}${RESET}` : text);
const clock = () => new Date().toLocaleTimeString('pt-BR', { hour12: false });

/**
 * O servidor só aceita pedido cujo `Host` e `Origin` sejam ele mesmo (guarda contra DNS rebinding e CSRF).
 * O navegador fala com a porta do `ng serve`, então o proxy reescreve os dois: o `Host` por `changeOrigin`,
 * o `Origin` (só enviado em pedidos que mudam algo) por esta função.
 */
export const originSentToServer = (origin) => (origin === undefined ? undefined : TARGET);

/** Só método e rota: nunca query string, cabeçalho nem corpo (o token vai no cabeçalho). */
function configure(proxy) {
  const started = new WeakMap();
  proxy.on('proxyReq', (proxyReq, req) => {
    started.set(req, performance.now());
    const origin = originSentToServer(req.headers.origin);
    if (origin !== undefined) proxyReq.setHeader('origin', origin);
  });
  proxy.on('proxyRes', (proxyRes, req) => {
    const status = proxyRes.statusCode ?? 0;
    const ms = Math.round(performance.now() - (started.get(req) ?? performance.now()));
    const path = (req.url ?? '').split('?')[0];
    console.log(
      [
        paint(clock(), DIM),
        paint('api', DIM),
        paint(String(req.method).padEnd(7), BOLD),
        path.padEnd(46),
        paint(String(status).padStart(3), COLORS[Math.floor(status / 100)] ?? DIM),
        paint(`${String(ms).padStart(5)} ms`, DIM),
      ].join(' '),
    );
  });
  proxy.on('error', (error, req) => {
    const path = (req.url ?? '').split('?')[0];
    const refused = error.code === 'ECONNREFUSED';
    console.log(
      [
        paint(clock(), DIM),
        paint('api', DIM),
        paint('ERRO', COLORS[5], BOLD),
        `${req.method} ${path}:`,
        refused
          ? `o servidor Python não está respondendo em ${TARGET}. Suba-o com \`devaneio\`.`
          : `${error.code ?? error.message}`,
      ].join(' '),
    );
  });
}

const route = { target: TARGET, secure: false, changeOrigin: true, configure };

export default {
  '/campaigns': route,
  '/tables': route,
  '/editor': route,
};
