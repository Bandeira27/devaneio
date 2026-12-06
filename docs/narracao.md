# Narração

Como a prosa é gerada a partir dos eventos.

A narração é uma camada de exibição: o estado guarda só o texto mecânico de cada evento, e
`devaneio.narration.Narrator` transforma evento em prosa a partir de um **pacote de narração**
(JSON, estilo Tracery): regras com alternativas, expansão recursiva de `#simbolo#` e variáveis
do evento (`#ator#`, `#alvo#`, `#arma#`, ...). A regra é escolhida por tipo e variante
(`check.success`, `damage.golpe_queda`, `director.tenso`...); evento sem regra sai com o texto
mecânico. A variedade vem de um RNG próprio semeado por (semente da partida, índice do evento):
reproduzível, e sem tocar na aleatoriedade do jogo. Pacotes são validados na carga: toda
referência precisa ser regra ou variável do tipo de evento. Quando houver LLM, ele entra por
este mesmo contrato: evento entra, prosa sai.

**Conversa com NPC.** O evento `talk` tem as variáveis `#ator#`, `#npc#`, `#assunto#` e `#fala#` e as variantes `talk.fala` (o NPC responde) e
`talk.silencio` (o teste do assunto falhou e o NPC não cede). A fala vem do evento (a do autor ou a gerada pelo LLM, já limpa e
com teto); a conversa sem assunto (`free`) usa o texto mecânico do evento. Desenho em [`desenho-dialogo.md`](desenho-dialogo.md).
