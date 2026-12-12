"""A memória da partida: o que o grupo já viveu, em linhas curtas, para o LLM não esquecer.

Calculada dos eventos gravados, nunca guardada: sobrevive a fechar a mesa porque sai do log.
É só contexto para narrar; quem decide continua sendo o motor.
"""

from pydantic import Field

from .common import StrictModel


class RecapLine(StrictModel):
    """Uma lembrança: o turno em que aconteceu e o texto em português."""

    turn: int = Field(ge=0)
    text: str


class Recap(StrictModel):
    """A memória em partes, da mais urgente para a menos.

    Cada parte vem da mais antiga para a mais nova, então cortar o início de uma parte tira
    primeiro o que ficou mais para trás. Quem formata (o prompt) corta pela prioridade:
    ``now`` e ``here`` por último, ``elsewhere`` e ``before`` primeiro.
    """

    # O grupo agora: o local, quem está nele e como cada um está.
    now: list[RecapLine] = []
    # A história com quem está aqui, agora.
    here: list[RecapLine] = []
    # Marcos concluídos e falhados.
    beats: list[RecapLine] = []
    # Momentos marcantes de antes: viagens, revelações, quedas.
    before: list[RecapLine] = []
    # A história com NPCs que não estão aqui.
    elsewhere: list[RecapLine] = []
