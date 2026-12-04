// Abre a referência da API (Scalar) com o documento do próprio servidor.
// Nada aqui chama outro endereço: o CSP da página só deixa falar com a própria origem.
Scalar.createApiReference('#app', {
  url: '/docs/openapi.json',
  telemetry: false,
  agent: { disabled: true },
  hideClientButton: true,
  showDeveloperTools: 'never', // a barra de localhost só traz anúncios da nuvem do Scalar
});
