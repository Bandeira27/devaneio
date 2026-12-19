# Jogar com amigos por HTTPS

**Status: guia de apoio ao desenho das [contas](desenho-contas.md). A opção `--proxy-https` existe. O fluxo com o
Tailscale (`tailscale serve` no host, login e reinício do contêiner) foi conferido no servidor de casa (#126); o `X-Forwarded-For`,
os limites do plano grátis e as demais ferramentas abaixo não foram testados.** Confira cada comando na documentação da ferramenta antes de contar
com ele.

## Por que isso importa

O servidor do Devaneio fala HTTP. Dentro de casa, na mesma rede, isso basta para jogar como convidado. Mas uma **conta**
tem senha e uma sessão que vale por semanas, e as duas viajariam em claro: quem estiver na mesma rede (ou no caminho) as
leria. Por isso as rotas de conta só funcionam em conexão segura: no próprio `localhost` ou atrás de **HTTPS**.

O Devaneio não faz HTTPS sozinho (certificado autoassinado faria o navegador mostrar um aviso assustador a cada amigo).
Quem faz é um **proxy ou túnel** na frente dele. Você escolhe um.

## O que o servidor espera do proxy

1. O proxy roda **na mesma máquina** do servidor e fala com ele por `127.0.0.1`. O servidor fica no padrão (`--host
127.0.0.1`), para ninguém da rede conseguir chegar nele sem passar pelo proxy.
2. O proxy manda o cabeçalho `X-Forwarded-Proto: https` em cada pedido, com esse valor único.
3. Você sobe o servidor com `--proxy-https`, que diz: "há um proxy local e eu confio no cabeçalho dele". Sem a opção, o
   cabeçalho é ignorado e a conta fica indisponível.

O servidor só acredita no cabeçalho quando o endereço de quem se conectou é de loopback. Um cliente de fora, mesmo mandando
`X-Forwarded-Proto: https`, continua valendo como inseguro.

Se, com o proxy ligado, o app continuar avisando que a conexão é insegura, o proxy **não está mandando o cabeçalho**. Não
force: confira na documentação do proxy como ligar `X-Forwarded-Proto`.

## Qual escolher

| Caminho               | Serve para                                     | Precisa de                                          |
| --------------------- | ---------------------------------------------- | --------------------------------------------------- |
| **Tailscale**         | um grupo fixo de amigos, em qualquer lugar     | cada um instala o Tailscale e entra na sua rede     |
| **Cloudflare Tunnel** | qualquer pessoa com o link, sem instalar nada  | conta na Cloudflare; para endereço fixo, um domínio |
| **Caddy**             | você já tem um domínio e uma máquina acessível | domínio apontando para a máquina e porta aberta     |

### Tailscale (caminho principal para um grupo de amigos)

A rede é privada: só quem você convidou alcança o servidor, e o `tailscale serve` entrega HTTPS com certificado válido, sem
abrir porta no roteador.

```bash
tailscale serve --bg 8765
```

Depois passe aos amigos o endereço `https://…ts.net` que o comando mostra. A sintaxe do comando muda entre versões do
Tailscale: veja `tailscale serve --help`.

### Cloudflare Tunnel

Dá um endereço público HTTPS sem abrir porta. O endereço de teste muda a cada vez; para um fixo você precisa de um domínio
na Cloudflare.

```bash
cloudflared tunnel --url http://127.0.0.1:8765
```

Como o endereço é público, **qualquer pessoa que o tiver chega à tela de entrada**. O cadastro de fora exige o convite de
uma mesa, mas desligue o túnel quando não estiver jogando.

### Caddy

```bash
caddy reverse-proxy --from jogo.exemplo.com --to 127.0.0.1:8765
```

O Caddy pede e renova o certificado sozinho, desde que o domínio aponte para a máquina e as portas 80 e 443 estejam
abertas.

## Subir o servidor

Com o proxy ligado, **suba também sem o editor de campanhas**:

```bash
devaneio --proxy-https --sem-editor
```

Por quê: o editor escreve arquivos sem login e confia no lugar de onde vem o pedido. Um proxy na mesma máquina faz todo
pedido remoto parecer local, e um que não manda cabeçalhos de encaminhamento passaria despercebido
([rule 05](../.agents/rules/05-seguranca-llm.md) item 25). Os proxies acima mandam esses cabeçalhos e o editor responderia
`404`, mas `--sem-editor` não depende disso.

Para editar campanhas, pare o servidor e suba de novo só em `localhost`, sem `--proxy-https`: é um servidor por pasta de
dados.

## Convidar um amigo para criar conta

De fora da máquina do servidor, criar conta pede um convite de cadastro (o link de uma mesa não basta). Com o servidor
rodando ou parado, na própria máquina, rode `devaneio convite` (`--dados DIR`, se a pasta de dados não for a padrão). Funciona com `--sem-editor`. Ele imprime um código de uso único,
que vale 7 dias; o amigo o digita na tela de criar conta. Pode haver até 20 convites valendo ao mesmo tempo.

## Se perder a senha

Quem perdeu a senha e o código de recuperação pede ao dono da máquina, que para o servidor e roda
`devaneio conta redefinir <usuário>`. Não há como fazer isso pela internet, de propósito.
