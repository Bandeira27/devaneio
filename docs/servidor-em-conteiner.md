# Servidor em contêiner

A imagem do servidor (`Containerfile` na raiz) leva o app Angular já construído, as campanhas e o servidor, e roda como
usuário comum. Serve ao servidor de casa descrito no épico "Devaneio na web" (#75). Os comandos usam `podman`; o `docker`
aceita os mesmos.

## O que há na imagem

- `/app/web`: o app construído. `/app/campaigns`: as campanhas **da hora da construção**; mudar uma campanha pede uma
  imagem nova.
- `/dados`: a pasta de dados (banco SQLite). É a única pasta que o servidor grava, e é um volume. Pertence ao usuário
  `devaneio` (uid 10001), porque o servidor recusa uma pasta de outro dono.
- As imagens base são presas por digest e as dependências Python vêm de `backend/requirements-image.txt`, com hash
  (o comando que o regera está no cabeçalho dele).
- Fora da imagem, pelo `.dockerignore`: `.git`, testes, `mesas/`, bancos, `.env` e chaves.
- O comando padrão é `devaneio --proxy-https --sem-editor --sem-navegador --dados /dados --backup-dir /dados/backups --campanhas /app/campaigns --web /app/web --teto-llm-dia 500`,
  com o servidor em `127.0.0.1:8765` (o padrão). Atrás de proxy, veja [`https-com-amigos.md`](https-com-amigos.md).

## Construir e subir

```bash
podman build -t localhost/devaneio:latest .
podman run -d --name devaneio --init --network host \
  --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
  --env-file /caminho/do/arquivo.env -v devaneio-dados:/dados \
  localhost/devaneio:latest
```

- `--network host` deixa o servidor em `127.0.0.1` da máquina, onde o proxy (por exemplo `tailscale serve`) o alcança.
  Com `-p`, o servidor dentro do contêiner não ouviria de fora.
- `--init` é obrigatório: o servidor só trata `SIGINT` (`STOPSIGNAL` da imagem), e o processo 1 de um contêiner ignora
  sinais sem tratador. Com `--init`, `podman stop` fecha o banco e sai na hora, sem esperar o `SIGKILL`.
- O arquivo `.env` guarda a chave do LLM e fica **fora do Git**: `DEVANEIO_LLM_BASE_URL` (use `https`),
  `DEVANEIO_LLM_MODEL`, `DEVANEIO_LLM_API_KEY` e, se quiser, `DEVANEIO_LLM_TIMEOUT`. Com `--sem-editor` a tela de
  configuração não abre, então o ambiente é o único caminho. Ver [`llm.md`](llm.md).

## Saúde

`GET /health` responde `200 {"status":"ok"}` quando o servidor atende e o banco abre (ver
[`api-http.md`](api-http.md)). A imagem não traz `curl`; o `python` dela basta para o `healthcheck`:

```bash
python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8765/health', timeout=3).status == 200 else 1)"
```

## Métricas

Para quem hospeda monitorar o servidor, `--porta-metricas <porta>` liga um `GET /metrics` no formato Prometheus, só em
`127.0.0.1` e fora do proxy do app. Com `--network host` (acima), um coletor na mesma máquina o lê direto. O comando
padrão da imagem não liga as métricas; passe a opção ao subir o contêiner. Detalhes e a lista do que sai em
[`metricas.md`](metricas.md).

## Atualizar

Troque a imagem **entre sessões** e avise os amigos antes: a partida e o chat ficam no banco, mas a narração do LLM e o
mural da mesa vivem em memória e somem.

```bash
git pull
podman build -t localhost/devaneio:latest .
podman stop devaneio && podman rm devaneio   # e suba de novo com o mesmo `podman run`
```

O volume `devaneio-dados` sobrevive à troca.

Quem automatiza a troca deve fazê-la só com a mesa vazia (sem conexão aberta na porta do servidor), esperar o `/health`
responder `200` e manter a imagem anterior com outra tag para voltar se a nova não ficar saudável.

**A volta da imagem pode precisar da volta do banco.** Uma versão nova migra o banco ao subir, e a anterior recusa um banco
mais novo que ela. Então, com o servidor parado: tire uma cópia antes de trocar a imagem e, se a nova falhar, rode na
imagem **anterior** `restaurar --se-migrou <cópia>` antes de subi-la. Com essa opção o banco só volta se a versão nova chegou a
migrá-lo; sem migração, nada muda. Depois que a versão nova ficou saudável, não restaure sozinho: já pode haver jogada gravada.

## Tarefas do dono

- **Convite de cadastro**, com o servidor no ar: `podman exec devaneio devaneio convite --campanhas /app/campaigns --dados /dados`.
- **Redefinir senha** (exige o servidor parado, que segura o banco): pare o contêiner e rode
  `podman run --rm --init -v devaneio-dados:/dados localhost/devaneio:latest conta --campanhas /app/campaigns --dados /dados redefinir <usuário>`.
- **Mesas** (`devaneio mesa`): `podman exec devaneio devaneio mesa listar --campanhas /app/campaigns --dados /dados`
  mostra as mesas e os assentos com o servidor no ar. Para mudar, pare o contêiner e rode
  `podman run --rm --init -v devaneio-dados:/dados localhost/devaneio:latest mesa --campanhas /app/campaigns --dados /dados <ação> <mesa> [assento]`:
  `arquivar` libera a vaga, `trocar-convite` invalida o convite que vazou e `tirar` revoga o token ou a conta de um
  assento.
- **Backup automático**: o comando padrão já traz `--backup-dir /dados/backups`. O servidor grava `backup-<data UTC>.db` ao subir
  (se a última cópia tem mais de um dia) e depois a cada dia, e guarda as 14 mais novas (`--backup-cada` em segundos e
  `--backup-guardar` mudam isso). Só apaga arquivos com o nome das próprias cópias. Falha vira um aviso no log e nova tentativa
  na hora seguinte. **A pasta está no mesmo disco do banco**: não protege contra perder o notebook. A cópia para fora, cifrada
  (o backup leva hashes de senha), cabe a quem hospeda: basta ler `/dados/backups`. A chave do LLM não entra no
  banco nem no backup.
- **Backup avulso**, com o servidor no ar: `podman exec devaneio devaneio backup --dados /dados /dados/backup-manual.db`
  (cópia consistente pela API de backup do SQLite; nunca `cp` do arquivo, que ignora o `-wal`; o destino não pode já existir).
- **Restaurar uma cópia** (exige o servidor parado): pare o contêiner e rode
  `podman run --rm --init -v devaneio-dados:/dados localhost/devaneio:latest restaurar --campanhas /app/campaigns --dados /dados <cópia>`,
  com a cópia dentro de `/dados` (por exemplo `/dados/backups/backup-<data UTC>.db` ou `/dados/devaneio.db.pre-vN.bak`). A cópia
  é conferida antes. O banco que estava no lugar fica ao lado, em `devaneio.db.antes-de-restaurar-<data>.bak`: dá para voltar
  atrás restaurando esse arquivo. **O que foi jogado depois da cópia sai do jogo.** Os
  `.antes-de-restaurar` não são apagados sozinhos. Com `--se-migrou`, um banco atual danificado é recusado, porque não dá para ler a versão
  dele: rode sem a opção. Não troque o arquivo à mão: o `-wal` antigo,
  se ficar, estraga o banco restaurado.
