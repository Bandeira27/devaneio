import config, { originSentToServer } from '../proxy.conf.mjs';

// O servidor recusa (403) pedido cujo Host/Origin não seja ele mesmo (guarda contra DNS rebinding e CSRF).
// No `npm start` o navegador fala com a porta 4200; o proxy precisa apresentar-se como o servidor.
describe('proxy do npm start', () => {
  it('reescreve o Host para o do servidor em todas as rotas', () => {
    for (const route of Object.values(config)) {
      expect(route.changeOrigin).toBe(true);
    }
  });

  it('reescreve o Origin que o navegador manda para o do servidor', () => {
    expect(originSentToServer('http://localhost:4200')).toBe('http://127.0.0.1:8765');
  });

  it('não inventa Origin onde o navegador não mandou (GET)', () => {
    expect(originSentToServer(undefined)).toBeUndefined();
  });
});
