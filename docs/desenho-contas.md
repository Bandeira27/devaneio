# Contas de usuário

**Status: decidido em 2026-12-09; as fatias 1 a 4 estão implementadas (conta, perfil, amigos e biblioteca de personagens).** O dono autorizou as contas (regra 9 do
[AGENTS.md](../AGENTS.md)), a construir em fatias. Este texto fixa o desenho da primeira; as outras ficam em
"Fatias". O que vale hoje para entrar na mesa está em [`desenho-ui.md`](desenho-ui.md) e [`api-http.md`](api-http.md).

## O que é e por quê

Hoje a mesa e a partida vivem no servidor, mas a **credencial** de cada jogador é um token por mesa guardado no
`localStorage` do navegador. Quem abre a mesa em outro navegador, em outro aparelho, ou limpa os dados do site, deixa de
ser o jogador daquele assento. A única recuperação é o anfitrião reemitir o acesso, e só na máquina do servidor.

Uma **conta** é a identidade da pessoa neste servidor, fora de qualquer mesa. Com ela a pessoa entra de qualquer
navegador e, nas fatias seguintes, ganha perfil, amigos e uma biblioteca de personagens. Não é um cadastro de empresa: é
o jeito de o grupo de amigos se reconhecer à mesa.

## Decisões (do dono, 2026-12-09)

- **O servidor é do anfitrião, por grupo.** As contas, os amigos e as mesas moram nele. Não há servidor central.
- **Usuário e senha**, com `hashlib.scrypt` da biblioteca padrão: nenhuma dependência nova (regra 5). Passkey, e-mail e
  login social ficam de fora (ver "Alternativas rejeitadas").
- **Convidado continua possível.** Quem recebe um convite entra sem conta, como hoje, e pode depois **reivindicar** o
  assento criando conta ou entrando.
- **Conta só sobre conexão segura** (D1): HTTPS por proxy ou o próprio `localhost`. Na rede local em HTTP os amigos seguem
  como convidados. Não há opção para liberar conta em HTTP aberto.
- **Token da conta em cookie `HttpOnly`** (D2), e não no `localStorage`.
- **Sessão** (D3): expira depois de 30 dias sem uso (a contagem recomeça a cada uso) e, de qualquer forma, 90 dias depois de
  criada.
- **Cadastro de fora** (D4): só com um **convite de cadastro**, que o dono do servidor gera na própria máquina (uso único,
  vence em 7 dias, no máximo 20 valendo), com teto de contas e limite de tentativas. Na máquina do servidor, livre. O convite
  de uma mesa **não** abre conta (revisto em 2026-12-16, #119).
- **Redefinir a senha de quem perdeu o acesso** (D5): só na máquina do servidor, por comando, com o servidor parado.
  Anfitrião de mesa remoto **não** redefine a senha de ninguém: ele assumiria a conta do amigo em todas as mesas.
- **Código de recuperação** (D6): de uso único, mostrado uma vez na criação da conta.
- **Reivindicar um assento mata o token de convidado** (D7).

## Escopo da identidade

A conta é identificada por um `uuid4` gerado pelo servidor. Ele **não deriva** do nome de usuário nem do endereço, então
trocar o endereço do servidor não o muda. Mas ele só vale **neste banco**: não existe identidade global, e duas
instalações do Devaneio não se reconhecem. Federar servidores, se um dia fizer sentido, é outra conversa e não é
prometida aqui.

Três coisas continuam separadas:

- **`Account`**: a pessoa, neste servidor (usuário, nome de exibição, sessões).
- **`Player`**: um assento numa mesa. Ganha um `account_id` **opcional**. O `Player.name` continua sendo o nome naquela
  mesa; nenhum dado de perfil vai para ele.
- **Personagem de campanha**: o estado dentro da partida, ligado ao `Player` por `character_ids`. A conta não o contém.

## Modelo

Migração 6 do banco, com o modelo ORM correspondente (o teste de aderência entre os dois vale):

- `accounts`: `id` (uuid), `handle` (único), `display_name`, `password_hash`, `recovery_hash`, `created_at`.
- `account_sessions`: `id`, `account_id`, `token_hash`, `label` (o aparelho), `created_at`, `last_seen_at`, `revoked_at`.

`Player` ganha `account_id: Id | None` e `token_hash` passa a `str | None` (assento reivindicado não tem token de
convidado). `find_player` ignora o `None`.

**Nome de usuário (`handle`).** ASCII `a-z0-9_-`, de 3 a 24 caracteres, sempre em minúsculas, com índice `UNIQUE`. Duas
pessoas que se cadastram ao mesmo tempo com o mesmo nome: uma recebe `409`. O **nome de exibição** é separado e livre, com
a mesma limpeza de `PlayerName` (NFKC, sem invisíveis).

**Senha.** scrypt com sal e os parâmetros dentro do próprio texto do hash (`scrypt$N$r$p$sal$hash`), para poder endurecer
depois sem quebrar quem já tem conta. Começa em N=2^15, r=8, p=1 (cerca de 32 MiB por cálculo).

**Tokens e código.** O token de sessão tem 256 bits e o código de recuperação 80 bits aleatórios; ambos têm entropia alta
e ficam guardados só em sha256, como os tokens de hoje. A comparação é em tempo constante.

## Conexão segura

O servidor é HTTP puro; HTTPS só existe se alguém puser um proxy ou túnel na frente dele (ver
[`https-com-amigos.md`](https-com-amigos.md)). Então o servidor precisa saber, por pedido, se a conexão do navegador até
ele foi segura. As rotas de conta recusam o que não for (`403 https_required`).

| Situação                                                                                         | Conexão                                                      |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| Par TCP em loopback, sem cabeçalho de encaminhamento (o navegador está na máquina do servidor)   | segura                                                       |
| Opção `--proxy-https` ligada, par TCP em loopback, `X-Forwarded-Proto` com o valor único `https` | segura                                                       |
| Opção ligada, `X-Forwarded-Proto` ausente ou com outro valor                                     | insegura                                                     |
| Opção desligada, qualquer cabeçalho de encaminhamento                                            | insegura (o cabeçalho é ignorado)                            |
| Par TCP fora do loopback, mesmo com o cabeçalho                                                  | insegura (um cliente de fora não consegue se declarar HTTPS) |

A regra que importa: o cabeçalho **só é levado em conta quando o endereço TCP é de loopback e o anfitrião declarou que há
um proxy**. O endereço TCP o cliente não forja; o cabeçalho ele forja. Quem expõe o proxy deve manter o servidor em
loopback (o padrão), para ninguém da rede conseguir falar com ele sem passar pelo proxy.

Hoje nada no servidor **confia** em `X-Forwarded-Proto`: os cabeçalhos de encaminhamento só fazem o editor responder `404`
([rule 05](../.agents/rules/05-seguranca-llm.md) item 25). Confiar neles é código novo, com esta regra e os testes dela.

O app mostra um aviso quando a conexão é insegura, com saída para o guia. A decisão é sempre do servidor; o aviso só
explica.

## Sessão e cookie

A sessão é **opaca e com estado**: um token aleatório, uma linha no banco, um por navegador. Não há refresh token nem
JWT.

|                    | Sessão opaca (escolhida)               | Token de acesso + refresh                                  |
| ------------------ | -------------------------------------- | ---------------------------------------------------------- |
| Revogar            | imediato, uma linha                    | só no refresh; o acesso vale até expirar                   |
| Rotação e reuso    | não precisa                            | exige rotação, detecção de reuso e cuidado com várias abas |
| Onde ficam         | um token                               | dois, e no `localStorage` um XSS leria os dois             |
| Custo de verificar | o servidor já lê o banco a cada pedido | JWT pediria chave de assinatura e lista de revogação       |
| Manutenção         | baixa                                  | alta                                                       |

Refresh só compensa quando se quer verificar sem consultar o banco, em escala. Aqui é um processo só com SQLite.

**O cookie.** Chama-se `dv_session_<porta>`: cookies não isolam porta, e dois servidores no mesmo host (um de teste, um de
jogo) trocariam de sessão sem o nome. Tem `HttpOnly`, `SameSite=Strict`, `Path=/`, `Max-Age` igual ao teto da sessão e
`Secure` quando a conexão é segura **via proxy**. Em `localhost` por HTTP vai sem `Secure`; como cada navegador trata o
`Secure` em `localhost` precisa ser conferido em Chrome e Firefox antes de fixar a regra.

O app **nunca vê o token**. Sabe se há sessão perguntando `GET /accounts/me` (`401` é "sem sessão"). O token de
**convidado** continua em `Authorization: Bearer`, guardado no `localStorage` como hoje; quando o pedido tem os dois, vale
o `Authorization`.

**O que o cookie ganha e o que não.** Um XSS não consegue ler o token nem levá-lo para fora. Mas ainda faz pedidos de dentro
da página, porque o navegador manda o cookie sozinho. Por isso trocar a senha, regenerar o código de recuperação e "sair de
todos" **pedem a senha de novo**: token roubado dá acesso à sessão, não a posse da conta.

**CSRF.** Com cookie, o navegador de outro site poderia mandar pedidos em nome da pessoa. Três camadas:

1. `SameSite=Strict`.
2. Todo `POST`, `PUT` e `DELETE` que chega com cookie precisa de `Origin` igual à origem do servidor. A função do editor
   (`origin_allowed`) só aceita `http://` e `Host` local, então esta é uma função nova, que conhece o esquema (`https`
   quando a conexão é segura via proxy), em módulo próprio.
3. Um cabeçalho próprio obrigatório (`X-Devaneio: 1`) que o app põe. Outra origem não o envia sem preflight, e `OPTIONS`
   já responde `405`: não há CORS.

**Ciclo de vida.**

- **Expiração:** por ociosidade (30 dias, deslizante) e por teto (90 dias). Expirada, a sessão vira `401` e o app volta à
  tela de entrada.
- **Revogação individual:** a lista "aparelhos conectados" mostra cada sessão e deixa encerrar uma. **Global:** "sair de
  todos", e também ao trocar a senha e ao usar o código de recuperação (a sessão atual sobrevive à troca de senha).
- **Sair** revoga a sessão no servidor e manda o cookie vencer (`Max-Age=0`).
- **`last_seen_at`** só é regravado se passou mais de uma hora, e a mesma regravação renova o `Max-Age` do cookie. Assim
  autenticar continua sendo leitura e não disputa o único escritor do SQLite a cada pedido.

## Senha e recuperação

- **Trocar a senha** exige a senha atual e encerra as outras sessões.
- **Código de recuperação:** mostrado uma vez, na criação da conta. É de **uso único**: usá-lo define uma senha nova, encerra
  todas as sessões e **emite um código novo** (também mostrado uma vez). **Regenerar** exige a senha e invalida o anterior.
- **Perdeu a senha e o código:** só o dono da máquina redefine, com `devaneio conta redefinir <usuário>`, que gera um código
  de uso único e encerra as sessões. É comando, e não rota em `/editor`, porque quem expõe o servidor por proxy precisa
  subir com `--sem-editor` ([rule 05](../.agents/rules/05-seguranca-llm.md) item 25), e a rota sumiria justamente para
  ele. O custo é parar o servidor um instante: as ferramentas de banco pegam o mesmo `flock` e recusam rodar com ele de pé
  ([`desenho-banco.md`](desenho-banco.md)).

## Abuso no login

O servidor atende cada pedido em uma thread, sem limite. Um login com scrypt, sem controle, esgotaria a memória.

- **Convite de cadastro conferido antes do scrypt** (só leitura; o gasto continua atômico na criação da conta), então código ruim não custa CPU. **Limite de tentativas antes do scrypt**, por par (usuário, origem), com espera crescente. **Não** bloqueia a conta
  inteira: isso deixaria qualquer um trancar a conta do outro. Atrás do proxy, a origem só vem de `X-Forwarded-For` com a
  opção de proxy ligada e o par em loopback; sem isso todos parecem a mesma origem (limitação a documentar).
- **Semáforo global de scrypt** (dois cálculos ao mesmo tempo). Cheio, o pedido recebe `429`.
- **Usuário que não existe** calcula contra um hash fictício, para o tempo de resposta não dizer quem tem conta. A mensagem
  de erro é a mesma para usuário inexistente e senha errada.
- **Teto de contas** (`MAX_ACCOUNTS`), configurável.

## Convites: quatro coisas diferentes

- **Convite da mesa** (`invite_hash`): deixa entrar naquela mesa. Hoje não expira nem é consumido; só `host-access` o troca.
- **Credencial de convidado** (`Player.token_hash`): prova que a pessoa é aquele assento.
- **Convite de cadastro** (`signup_invites`): de fora da máquina, é a única autorização para criar conta. Só o dono do
  servidor o gera, pelo comando `devaneio convite`, que grava direto no banco (com o servidor de pé ou parado, e com `--sem-editor`); quem tem acesso à pasta de dados é o dono. Não há rota HTTP para gerar convite. O código aparece uma vez e só o sha256 fica no banco.
  Vale para **um** cadastro e vence em 7 dias; é gasto na mesma transação que cria a conta, então um cadastro recusado (nome
  em uso, teto de contas) não o gasta. Convite errado, usado ou vencido responde o mesmo `invalid_invite` e conta para o
  limite de tentativas da origem. Um convite de mesa que vazou **não** serve mais para criar conta. A tela de criar conta pergunta antes, por `GET /accounts/signup-policy`, se o acesso pede convite, e mostra o campo do código logo; se a pergunta falha, o `invite_required` do cadastro ainda mostra o campo.

## Reivindicar um assento

`POST /tables/{id}/claim`. O cookie diz **quem é a conta**; o `Authorization: Bearer` diz **qual assento de convidado**
(o mesmo que o app já manda para a mesa). Nada vai no corpo.

Tudo dentro do lock da mesa (`storage.lock`) e de uma transação `BEGIN IMMEDIATE`. Mesa e contas estão no mesmo banco, então
uma transação cobre as duas:

1. Achar o `Player` pelo token de convidado. Token que não vale dá o mesmo `404` de hoje.
2. Conferir que a conta existe.
3. Se o assento já tem conta: `200` se for a mesma (repetir é seguro), `409 already_claimed` se for outra.
4. Se a conta já tem **outro** assento nesta mesa: `409 account_already_seated`.
5. Gravar `account_id` e **invalidar o token de convidado** (`token_hash` vira `None`).

Não muda nada do jogador: `player_id`, `name`, `role`, `character_ids` e a conta de quem já agiu no turno ficam como
estão. Mesa encerrada pode ser reivindicada (a pessoa ainda lê o desfecho). Quem **entra já logada** pelo convite cria o
`Player` já com `account_id` e sem token de convidado.

Depois do `200` o app apaga o token de convidado guardado. Consequência aceita: outros navegadores do mesmo convidado
perdem o acesso até a pessoa entrar com a conta.

**Autenticar na mesa.** `authenticate` tenta o token como convidado (como hoje) e, se não bater, usa a sessão da conta e
procura o `Player` com aquele `account_id`.

## API

Rotas novas na tabela `ENDPOINTS` (`server/routes.py`), com a referência em [`api-http.md`](api-http.md):

| Rota                                         | Para quê                                                                               |
| -------------------------------------------- | -------------------------------------------------------------------------------------- |
| `GET /accounts/signup-policy`                | se criar conta, neste acesso, pede convite de cadastro (de fora, sim; na máquina, não) |
| `POST /accounts`                             | cria a conta (convite de cadastro, se de fora) e devolve o código de recuperação       |
| `POST /accounts/login`, `/accounts/logout`   | entra e sai; o servidor põe e apaga o cookie                                           |
| `GET /accounts/me`                           | a conta da sessão, ou `401`                                                            |
| `GET /accounts/me/sessions`, `DELETE …/{id}` | os aparelhos conectados; encerrar um                                                   |
| `POST /accounts/me/password`                 | troca a senha (pede a atual)                                                           |
| `POST /accounts/me/recovery`                 | regenera o código (pede a senha)                                                       |
| `POST /accounts/recover`                     | usa o código: senha nova e código novo                                                 |
| `POST /tables/{id}/claim`                    | reivindica o assento                                                                   |

Todas exigem conexão segura. Erros: `403 https_required`, `401 invalid_credentials`, `409` (nome em uso, assento já
reivindicado), `429` (limite de tentativas ou scrypt cheio).

## Exportar e backup

`devaneio exportar` já tira os hashes por padrão. Passa a tirar também o `account_id`, que não significa nada em outro
banco; `--com-mesa` o mantém para reimportar **no mesmo banco**. `devaneio backup` copia o banco inteiro e passa a levar os
hashes de senha: o arquivo já é `0600` e o desenho o diz.

## Interface

O padrão de cada tela segue a [rule 13](../.agents/rules/13-escolha-de-padrao.md). A construir na fatia 1:

- **Padrão escolhido (rule 13): rota própria `/conta`, com o menu da conta no cabeçalho.** É uma tarefa à parte da
  mesa e repetida (entrar, ver aparelhos, trocar senha), com formulários longos: não cabe numa folha. Alternativas
  descartadas: folha (formulários demais para uma decisão única) e barra lateral (a pessoa não precisa da conta enquanto joga).
  A lista de aparelhos e a de assentos usam `dv-record`; "Guardar na conta" confirma numa folha, porque mata o acesso de
  convidado do assento (não se desfaz sozinho). **Adiado:** oferecer "guardar este personagem na sua conta" na própria tela de
  convite; hoje a opção está em `/conta`, e quem entra já logado ganha o assento da conta direto. **Revisto em 2026-12-15
  (#117):** o item "Conta" saiu do início da barra, e a conta passou a ser o menu da ponta direita do cabeçalho e uma tela
  em seções (abaixo).
- **Menu da conta no cabeçalho (#117).** À direita do cabeçalho: sem conta, "Entrar" (leva a `/conta`); com conta, o avatar
  genérico, o nome para mostrar e o usuário (no celular só o avatar), que abrem um menu com Minha conta, Amigos, Convites,
  Meus personagens e, em separado, Sair. Em endereço sem HTTPS ou num servidor sem contas o botão vira "Sem conta aqui" e
  abre a explicação num painel (nunca uma faixa fixa em toda tela). O menu é a porta; o conteúdo mora na tela. Teclado:
  Enter, Espaço ou seta para baixo abrem; setas, Home e End andam pelos itens; Esc fecha e devolve o foco; clicar fora
  fecha. É o padrão "menu de três ou mais ações" da rule 13, feito sob medida em `layout/account-menu` (o `dv-action-menu`
  genérico segue "a criar"; a conta é o primeiro uso e ainda não pediu outro).
- **A conta em seções (#117).** `/conta/:seção` é uma tela só (uma rota, `accountMatcher`): Perfil (nome, senha, aparelhos,
  código de recuperação), Minhas mesas (inclui guardar assentos de convidado), Amigos, Convites e Meus personagens.
  `/conta` com a conta aberta vai ao perfil. A navegação é pela barra lateral: dentro de `/conta`, com a conta aberta, o
  grupo Início vira o grupo "Conta" (voltar às campanhas e as cinco seções) e a lista de campanhas continua embaixo, como o
  grupo da mesa aberta. Convites vazios dizem como eles chegam, em vez de a seção sumir. Protótipo validado:
  `Telas/Conta/Redesenho` no Storybook (#118).
- **Entrar e criar conta:** uma tela só. É o login, com "Esqueci a senha" junto da senha e o texto "Ainda não tem conta? Criar conta" embaixo (no cadastro, "Já tem conta? Entrar"); criar conta e recuperar o acesso são a mesma tela com outro formulário, sem abas (#117). Quem chega por um convite vê o convite primeiro e a conta como
  opção ("guardar este personagem na sua conta"), nunca como barreira.
- **Conexão insegura:** `dv-notice` de tom `warn`, porque muda a decisão agora (a conta não funciona), com a saída para o
  guia. Os campos ficam desabilitados.
- **Aparelhos conectados**, **trocar a senha** e **código de recuperação**, num lugar só da conta.
- O `SessionStore` continua guardando só tokens de convidado. O estado da conta vem de `GET /accounts/me`.

## Fatias

1. **Conta e sessão:** cadastro, entrada, aparelhos, troca de senha, código de recuperação, reivindicar assento, conexão
   segura, limite de tentativas, `devaneio conta redefinir`.
2. **Perfil e "minhas mesas"** vindas do servidor. **Decisão: sem o índice `table_members`.** O desenho
   previa um índice mantido na transação do jogador; ele criaria uma segunda fonte da verdade (entrar, reivindicar,
   arquivar e restaurar teriam de o manter) para uma consulta que já é barata: o servidor limita as mesas ativas
   (`--max-mesas`, 100 por padrão), e a consulta filtra por `"account_id":"<id>"` no `meta` (só o `meta`, sem o estado) e
   confere o resultado ao lê-lo. Se o limite subir a ponto de pesar, o índice entra então, sem mudar a API. A lista traz
   título, papel, nome na mesa e fase, só das mesas ativas. O perfil, por ora, é o nome para mostrar (`PUT /accounts/me`);
   o usuário não muda.
3. **Amigos** e convite direto para a mesa, em duas partes: **3a** amigos com aceite e **3b** convite direto (ver "Amigos (fatia 3)").
4. **Biblioteca de personagens**, em três partes (ver "Biblioteca de personagens (fatia 4)"): **4a** servidor, **4b** guardar e
   listar, **4c** usar na criação (o seletor aparece só quando a mesa abre pela conta (sem token de convidado guardado, mesmo que o navegador não tenha guardado a mesa) e a biblioteca não é vazia; a proposta preenche o formulário, os itens entram depois do kit pela rota de edição do inventário, que recusa arma do sistema e confere o teto; se ela os recusa, a pessoa segue para a mesa com o aviso, e item repetido do kit não entra duas vezes. Atributos e ficha passam de novo pelo `entrar` e pela rota da ficha).

## Amigos (fatia 3)

**Decidido pelo dono em 2026-12-10: amizade com aceite.** Uma pessoa pede, a outra aceita ou recusa; só depois são amigas.
Pedir sem aceite deixaria qualquer um entrar na lista de qualquer outro.

**Fatia 3a: amigos.**

- **Como se acha alguém:** pelo usuário exato (`handle`). Não há busca nem lista de contas do servidor: o usuário só é
  conhecido por quem a pessoa disse. O pedido é limitado por origem, como o login (o servidor responde `404` a usuário que
  não existe, o que o cadastro já revela com `handle_taken`).
- **Modelo:** tabela `friendships` (`requester_id`, `addressee_id`, `status` = `pending` ou `accepted`, `created_at`), com a
  chave do par sem ordem (um par tem no máximo uma linha). Se A pede a B e B já tinha pedido a A, vira amizade na hora.
  Recusar, cancelar um pedido e remover um amigo **apagam a linha**: não há histórico nem "bloqueado" nesta fatia. Apagar a
  conta (futuro) apaga as suas linhas.
- **O que um amigo vê do outro:** só o usuário e o nome para mostrar. Nada de mesas, sessões nem personagens.
- **Limites:** até 100 amigos e 20 pedidos enviados pendentes por conta; pedir a si mesmo, a quem já é amigo ou a quem já tem
  pedido seu pendente é erro claro.
- **API (cookie, conexão segura, `X-Devaneio`):** `GET /accounts/me/friends` (`friends`, `incoming`, `outgoing`),
  `POST /accounts/me/friends` `{handle}` (pede; vira amizade se era o pedido de volta), `POST
/accounts/me/friends/{account_id}/accept`, `DELETE /accounts/me/friends/{account_id}` (recusa, cancela ou remove, conforme
  o estado). O `account_id` do amigo é o identificador local do banco, que a lista já devolve.
- **Interface:** uma seção "Amigos" em `/conta` (padrão de lista `dv-record`, como as mesas): pedidos recebidos com
  Aceitar e Recusar no alto, os amigos com Desfazer amizade (com confirmação, porque desfaz a amizade dos dois), os pedidos enviados
  com Cancelar, e o campo "Pedir amizade pelo usuário". Remover e recusar não avisam a outra pessoa. Quando passar de
  alguns itens a seção ganha um teto e "ver todos" (rule 13, conteúdo que cresce).
- **Fora desta parte:** bloquear, denunciar, notificação fora da página (a pessoa vê os pedidos ao abrir a conta), busca por
  nome e "amigos de amigos".

**Fatia 3b: convite direto para a mesa.**

- O anfitrião escolhe um amigo e o convida. O convidado vê o convite em `/conta` ("Convites para mesas") e aceita (entra
  com o assento da conta e o nome para mostrar, sem código de convite nem link) ou recusa.
- **Modelo:** tabela `table_invites` (`table_id`, `account_id`, `invited_by`, `created_at`), no máximo um por mesa e conta.
  Some ao aceitar, recusar ou cancelar, quando a conta já tem assento na mesa, e quando a mesa é encerrada ou apagada.
- **Regras:** só o anfitrião convida, só amigos dele, só mesa que não terminou e que ainda tem vaga (8 jogadores); aceitar
  repete as conferências de entrar (vaga, nome único na mesa, fase). O convite por link continua igual e é o único caminho
  para quem não é amigo. Convidar não consome nem revela o código do convite da mesa.
- **Quem convida e como:** o anfitrião da mesa, logado na conta, que escolhe um amigo na lista. O convite é _da conta para a
  conta_: o convidado não precisa do código nem do link da mesa, e nada do convite expõe o código.
- **Modelo (migração 8):** `table_invites(table_id → tables.id, account_id → accounts.id, invited_by → accounts.id,
created_at)`, chave `(table_id, account_id)` (um por mesa e conta), todas com `ON DELETE CASCADE`. Convite não tem
  validade: vale até alguém responder ou até uma das condições abaixo.
- **Quando o convite some:** ao aceitar, recusar ou cancelar; quando a conta passa a ter assento na mesa (por qualquer caminho,
  inclusive pelo link); quando a amizade entre as duas contas é desfeita; quando a mesa acaba (`ended`) ou é arquivada. Só a amizade desfeita apaga as linhas
  (na mesma transação); nos outros casos a linha fica e a leitura a ignora (limpeza preguiçosa: não há varredura, e o teto
  de 20 conta só o que ainda vale).
- **Regras ao convidar (`409` com código próprio):** só o anfitrião (`403`), só um amigo dele (`not_a_friend`), mesa que não
  acabou (`table_ended`), com vaga contando assentos e convites pendentes (`table_full`, 8 no total), conta ainda sem assento
  (`already_seated`) e sem convite pendente igual (`invite_pending`). Cada conta guarda até 20 convites recebidos
  (`too_many_invites`, mensagem genérica para o anfitrião); isso contém convite em massa de contas hostis sem criar
  "bloquear".
- **Aceitar:** entra com o assento da conta (mesmo caminho de `join_table(..., account_id=)`, que repete as conferências de
  fase, vaga e nome único) usando o nome para mostrar da conta; se esse nome já existe na mesa, responde `409 name_taken` e a
  tela deixa a pessoa escolher outro nome e tentar de novo (corpo opcional `{name}`). Recusar apaga o convite sem avisar o
  anfitrião; o anfitrião vê o convite sumir e pode convidar de novo.
- **O que o convidado vê antes de aceitar:** o título da campanha, o nome do anfitrião na mesa e quantos jogadores já estão
  (número, sem nomes). Os nomes e o estado do jogo só aparecem depois de entrar.
- **API (cookie, conexão segura, `X-Devaneio`):**
  - `GET /accounts/me/invites` — convites recebidos (`table_id`, `title`, `host_name`, `players`, `created_at`).
  - `POST /accounts/me/invites/{table_id}/accept` `{name?}` — entra; devolve o mesmo que `GET /accounts/me/tables` devolve
    para a mesa (a tela guarda a mesa e abre).
  - `DELETE /accounts/me/invites/{table_id}` — recusa.
  - `GET /tables/{id}/invites` e `POST /tables/{id}/invites` `{account_id}` e `DELETE /tables/{id}/invites/{account_id}` —
    o anfitrião lista, convida e cancela. Autenticação como a das rotas de anfitrião (token ou cookie de conta), mais a
    conexão segura, porque falam de contas.
- **Interface:**
  - _Anfitrião:_ na tela do convite da mesa (a do link), uma seção "Convidar um amigo" abaixo do link, com a lista de amigos
    que ainda não estão na mesa (botão "Convidar" por linha) e os convites pendentes (botão "Cancelar convite"). Quem não
    tem conta ou não tem amigos vê uma frase que explica o caminho (criar conta, pedir amizade); o link continua em cima,
    sempre.
  - _Convidado:_ em `/conta/convites`, a seção "Convites para mesas" (vazia, diz como eles chegam), com "Entrar" e
    "Recusar" por linha (padrão `dv-record`). Entrar leva à mesa; foco devolvido ao título da seção quando uma linha some.
  - Sem aviso fora da página: a pessoa vê o convite ao abrir a conta (mesma regra dos pedidos de amizade).
- **Em duas fatias:** **3b-1** servidor (tabela, regras, rotas, testes, contrato, documentação da API) e **3b-2** telas
  (convidar no painel do anfitrião; convites recebidos em `/conta`). Cada uma com `scripts/check` verde, revisão e commit.
- **Alternativas descartadas:** convite que carrega o código da mesa (vazaria o código para a conta); convite com validade
  (mais estado e um relógio, sem ganho: o anfitrião cancela); aceite automático entre amigos (entrar numa mesa é decisão de
  quem entra); notificação fora da página (fica para depois, junto das de amizade).

## Criar mesa exige conta (épico #75)

Fora da própria máquina do servidor, `POST /tables` só atende quem entrou numa conta (`401 sign_in_required`).
"Própria máquina" é a mesma checagem do editor: par TCP em loopback **e** nenhum cabeçalho de proxy ou túnel
(`Forwarded`, `X-Forwarded-*`, `X-Real-IP`). A mesa criada com a sessão liga o assento do anfitrião à conta (aparece
em "minhas mesas") e o token do anfitrião segue valendo neste navegador. Cada conta hospeda no máximo 5 mesas não
encerradas (`--max-mesas-por-conta`, `409 account_table_limit`), contadas sob um lock junto com a gravação; o teto do
servidor (`--max-mesas`) continua à parte. Entrar por convite não muda.

- **Limite conhecido:** um proxy reverso no mesmo computador que **não** envie cabeçalho de encaminhamento faz o
  tráfego de fora parecer local; a mesma premissa já vale para o editor e o `/docs`. Configure o proxy para enviar
  `X-Forwarded-*`.
- **Rede local em HTTP** (sem TLS) não tem conta (D1): ali só a máquina do servidor cria mesa. Decisão do dono: LAN
  não é prioridade agora; um token de anfitrião para esse caso fica como história própria, se fizer falta.
- Arquivar e restaurar só existem no editor (da própria máquina); se chegarem à conta remota, restaurar precisa
  conferir o limite por conta.

## Biblioteca de personagens (fatia 4)

Uma pessoa joga com personagens parecidos em mesas diferentes e hoje refaz tudo a cada mesa. A biblioteca guarda personagens
**na conta**, para usá-los de novo. O princípio já fixado vale aqui: usar um personagem da biblioteca **copia** os dados;
editar um lado nunca muda o outro. A biblioteca é **privada da conta**: amigos não a veem (compartilhar é futuro).

**O que se guarda (e o que não).** Um personagem da biblioteca é um instantâneo do que a pessoa escolheu: nome, atributos, o
texto dos campos da ficha, o inventário e o id do sistema de regras em que ele foi feito (`system_id`), mais a origem
informativa (título da campanha e data). **Não** se guardam vida, recursos nem o kit inicial: são derivados da campanha e do
sistema na hora de criar, e guardá-los daria ao personagem um valor que a campanha nova não concederia. Também não se guarda
o id do personagem de campanha (ele só vale naquela partida).

**Compatibilidade: o servidor calcula o que cabe, a pessoa vê e confirma.** A ficha é definida por campanha (campos, kit) e
por sistema (atributos), então um personagem nem sempre cabe inteiro. Em vez de um "sim ou não", o servidor devolve uma
**proposta de encaixe** para a mesa onde se quer usar o personagem, e a pessoa a revisa no formulário de criação de sempre:

| Parte           | Regra do encaixe                                                                                                                                                                                         |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nome            | Vai. Se já existe na mesa, a pessoa escolhe outro na própria tela (a criação já faz essa checagem).                                                                                                      |
| Atributos       | Só vão se o sistema da mesa é o mesmo (`system_id` igual) **e** os valores passam nos limites do sistema; senão ficam os padrões e a proposta diz que ficaram de fora. Nunca se converte entre sistemas. |
| Campos da ficha | Vão os de **mesmo id e mesmo tipo** na campanha da mesa; `choice` só se a opção existe. Os que não casam ficam de fora, listados.                                                                        |
| Inventário      | Vai como texto limpo, até o teto de 30 itens. O item que case com uma arma do sistema da mesa fica de fora (a regra "o jogador não se dá arma" vale). O kit do autor é aplicado como sempre, à parte.    |
| Vida e recursos | Calculados pela campanha, como na criação normal.                                                                                                                                                        |

A proposta **não cria nada**: devolve `{name, attributes, sheet, inventory, left_out}` e o front preenche o formulário de
`/mesa/:id/personagem`, onde a pessoa ajusta e confirma pelo caminho que já existe (`entrar`, depois o `PUT` da ficha).
Assim não nasce um segundo caminho de criar personagem (o que duplicaria `check_join` e o `adopt`, como o desenho do
personagem já descartou), e o front continua sem avaliar regra.

**Modelo (migração 9).** `library_characters(id, account_id → accounts.id ON DELETE CASCADE, name, system_id, attributes JSON,
sheet JSON, inventory JSON, origin_title, created_at, updated_at)`. Até **30 personagens por conta** (`library_full`). O texto
passa pela mesma limpeza da fronteira (NFKC, sem controle nem invisíveis) de nome, campos e itens, e é lido de volta com a
tolerância de sempre (campo que não existe mais é ignorado ao ler).

**API (cookie, conexão segura, `X-Devaneio`):**

- `GET /accounts/me/characters`: a lista (`id`, `name`, `system_id`, `origin_title`, `updated_at`, resumo de atributos).
- `POST /accounts/me/characters` `{table_id, character_id}`: guarda na biblioteca um personagem **da conta nessa mesa** (o
  assento da conta é o dono do personagem; `404` se não é; `409 library_full`). Copia o estado de agora.
- `PUT /accounts/me/characters/{id}` `{name, sheet, inventory}`: edita a cópia da biblioteca (atributos não mudam, como na mesa).
- `DELETE /accounts/me/characters/{id}`: apaga só a cópia; mesas onde o personagem já foi usado não mudam.
- `POST /accounts/me/characters/{id}/fit` `{table_id}`: a proposta de encaixe (POST só para levar a mesa no corpo; não muda nada). Exige que a conta tenha assento na mesa e que a
  mesa não tenha terminado; o que revela é só o que a `RulesView` já mostra a quem está na mesa.

**Interface.**

- _Guardar:_ na ficha da mesa (`/mesa/:id/ficha`), a ação "Guardar na biblioteca" (só com a conta; sem conta, uma nota com o
  caminho). Guardar de novo cria **outra** entrada (não há "atualizar", para a cópia nunca virar vínculo); apagar a velha é
  com a pessoa.
- _Gerir:_ em `/conta`, a seção "Meus personagens" (padrão `dv-record`, com teto e "ver todos"): editar nome, textos e
  inventário numa folha, e apagar com confirmação.
- _Usar:_ na criação (`/mesa/:id/personagem`), "Usar um da biblioteca" ao lado do formulário, só para quem está com a conta.
  Escolhido o personagem, o formulário é preenchido e uma nota lista o que ficou de fora ("os atributos não foram copiados:
  o sistema da mesa é outro"). Nada é criado até a pessoa confirmar.

**Em três fatias** (teste primeiro, `scripts/check` verde, revisão e commit em cada): **4a** servidor (tabela, regras do
encaixe, rotas, contrato, docs da API); **4b** guardar e gerir (ficha da mesa e `/conta`; a folha de edição muda nome e inventário, e os textos da ficha ficam como foram guardados, porque a cópia não conhece os campos da campanha); **4c** usar na criação.

**Alternativas descartadas:** vínculo vivo entre biblioteca e mesa (editar um lado mudaria o outro, e o autor da campanha
perderia o controle da ficha); guardar vida e recursos (a campanha nova não os concederia); recusar de vez quando o sistema
é outro (o nome e os textos ainda servem, e a proposta já diz o que ficou de fora); uma rota que cria o personagem direto da
biblioteca (segundo caminho de criação); biblioteca dividida por campanha (a pessoa quer ver todos os seus personagens num
lugar).

**Para o dono decidir antes da 4a** (cada uma tem a minha recomendação, e o desenho já a segue):

1. **Sistema diferente:** usar só nome, textos e inventário, com a lista do que ficou de fora (recomendado), ou recusar?
2. **Teto de 30 personagens por conta:** serve?
3. **Privacidade:** a biblioteca é só da conta (recomendado); amigos poderem ver ou copiar um personagem fica para depois.

## Alternativas rejeitadas

- **Credencial gerada pelo servidor quando a conexão é aberta.** Foi cogitada para evitar que a pessoa reutilize uma senha.
  Descartada: o código gerado e o token de sessão trafegam em claro do mesmo jeito, e só a conexão segura resolve isso.
- **SRP ou OPAQUE** (a senha nunca viaja). Dependência complexa, e o resto do tráfego (token, ações, chat) continuaria
  aberto. **Mandar o hash feito no navegador** também não ajuda: o hash vira a senha.
- **Refresh token e JWT.** Ver "Sessão e cookie".
- **Passkey.** O WebAuthn só roda em HTTPS ou `localhost`; fica para depois, com HTTPS fácil.
- **E-mail e login social.** Dependem de terceiros e de um endereço público; não combinam com um servidor caseiro.
- **Redefinir senha pelo anfitrião da mesa.** Ele passaria a poder tomar a conta do amigo em todas as mesas.
- **Rota de recuperação em `/editor`.** Some para quem usa proxy.
- **Opção para liberar conta em HTTP aberto** (`--contas-sem-https`). Recusada pelo dono em 2026-12-09.

## Fora desta fatia e questões abertas

- **Excluir e desativar contas.** Excluir pede decidir o que acontece com o `account_id` dos assentos (a hipótese é
  anonimizar o assento e manter o personagem), com os amigos e com a biblioteca. Desativar seria bloquear a entrada sem
  apagar nada. Nenhum dos dois é construído agora.
- Compartilhar personagens da biblioteca com amigos, e bloquear pessoas (hoje desfazer a amizade é a única defesa contra convites em excesso).
- Avisos fora da página (convites e pedidos só aparecem ao abrir `/conta` ou a sala).
- Identidade entre servidores, passkey e e-mail.
