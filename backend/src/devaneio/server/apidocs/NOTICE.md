# Referência da API (/docs)

`scalar.js` é o pacote de terceiros que desenha a página de referência. **Não editar à mão.**

- Origem: pacote npm `@scalar/api-reference`, arquivo `dist/browser/standalone.js`
- Versão: 1.87.0
- Licença: MIT (a do pacote npm)
- Baixado de: `https://cdn.jsdelivr.net/npm/@scalar/api-reference@1.87.0/dist/browser/standalone.js`
- sha256: `3741576b93012c57dea6454651bd9f008ef015ff1ffa899d25c86060898b5502`

O hash foi conferido contra o manifesto do jsdelivr para essa versão, e o teste `test_server_apidocs.py` falha se o
arquivo deixar de bater com ele.

## Por que está no repositório

A página precisa funcionar sem internet e sem rodar script de terceiros vindo da rede, então o arquivo é servido pelo
próprio servidor, em `/docs`, e só para quem está na própria máquina (como o editor). Não é dependência de runtime
do Python: o servidor só entrega o arquivo.

## Como atualizar

Baixe o `standalone.js` da nova versão, confira o hash contra o manifesto do jsdelivr
(`https://data.jsdelivr.com/v1/packages/npm/@scalar/api-reference@<versão>?structure=flat`), troque o arquivo e
atualize a versão e o sha256 acima. Abra `/docs` e veja se o console do navegador não mostra erro de CSP.
