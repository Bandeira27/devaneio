# Desfecho da partida

Hoje o fim da partida é um aviso no alto da mesa ("Vitória! A partida terminou.", "Derrota." ou "Partida encerrada pelo
anfitrião"), com um link para as mesas. Fica seco: não diz o que o grupo fez nem oferece o que fazer depois.

## Decisão (dono, 2026-12-08)

Um **cartão de desfecho** no lugar do aviso, com o resultado em destaque, um resumo curto e os próximos passos. Sem
mudar o motor, a API nem o contrato: tudo sai do que a mesa já entrega.

## O cartão

- **Quando aparece:** `status` vitória ou derrota (`engine/status.py`), ou fase encerrada pelo anfitrião. Vitória e derrota
  mandam sobre "encerrada": se as duas valem, o cartão conta o desfecho da história.
- **Resultado:** título e uma frase por caso ("Vitória", "Derrota", "Partida encerrada"). O tom é do texto fixo do app;
  um epílogo escrito pelo autor ficaria para uma etapa à parte.
- **Resumo:** turnos jogados, marcos concluídos de quantos existem (o jogador recebe o estado de cada marco em
  `PlayerStateView.beats`) e o tempo de jogo (`elapsed_seconds`, no mesmo formato do relógio da mesa).
- **Próximos passos:** _Ver o Livro_ e _Voltar às mesas_ para todos; _Jogar de novo_ só para o anfitrião, que leva ao mesmo
  caminho de criar uma mesa da campanha (`/c/<campanha>/nova-mesa`).
- **A história continua à vista:** o cartão não esconde o feed, que segue só para leitura, como na partida encerrada.

## Fora do escopo

- Reiniciar a mesma mesa apagando o estado: contraria "mesa encerrada é só leitura" e o arquivamento
  ([`desenho-banco.md`](desenho-banco.md)). Quem quer jogar de novo cria uma mesa nova.
- Epílogo escrito pelo autor, ranking, estatísticas por jogador.
- Arquivar a partir do cartão: já existe na lista de mesas ("Voltar às mesas").

## A mesa encerra sozinha (2026-12-13)

Com vitória ou derrota o servidor leva a fase da mesa a "encerrada" ao gravar a partida (`finish_if_over`, em
`game/lifecycle.py`; o evento é `table_finished`, "A história chegou ao fim."): o relógio de jogo para, o convite e o convite
direto deixam de valer (`table_ended`) e a mesa vira só leitura, como na encerrada pelo anfitrião. O cartão não muda: vitória e
derrota continuam mandando sobre "encerrada". Quem tenta agir depois recebe `ended` ("A partida foi encerrada."), não mais `game_over`.
O anfitrião não encerra à mão uma história que já acabou.
