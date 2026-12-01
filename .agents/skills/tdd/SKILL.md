---
name: tdd
description: Use ao implementar comportamento novo ou corrigir bug no motor, nas regras, no jogo ou na validação de propostas do LLM, escrevendo o teste primeiro (vermelho, verde, refatorar), conforme a rule 04.
---

# Desenvolver com teste primeiro

Vale para `engine/`, `rules/`, `game/` e a validação das propostas do LLM. Em UI e código exploratório o teste pode
vir junto ou depois ([rule 04](../../rules/04-testes.md)). Para uma ação nova do motor, use esta skill dentro do
passo de testes de `add-engine-action`.

## Ciclo

1. **Escolha um comportamento** observável, pequeno, que o pedido, a regra do jogo ou o contrato descrevem
   ("curar além do máximo para no máximo"). Não escolha "a função X".
2. **Vermelho**: escreva o teste pela API pública, no estilo do vizinho (`tests/test_damage.py`), com semente fixa e
   `pytest.raises(..., match=...)` para erro. Rode só ele:
   `cd backend && .venv/bin/pytest tests/test_<nome>.py -q -k <trecho>`.
   Confirme que **falha pelo motivo certo** (a asserção, não um `ImportError` ou typo). Se passou de primeira, o
   teste não prova nada: reveja.
3. **Verde**: o mínimo de código que faz passar. Sem generalizar antes de existir um segundo teste que peça.
4. **Refatorar** com o teste verde: nomes, duplicação, divisão ([09](../../rules/09-responsabilidades.md)).
   Rode o arquivo de teste de novo a cada passo.
5. Volte ao passo 1 para o próximo comportamento: bordas, cada `EngineError`, `rng_draws`, pureza da entrada.
6. `scripts/check` completo verde, e **um** commit atômico com teste e implementação juntos.

## Bug

Reproduza primeiro como teste que falha, mostre a falha, corrija, mostre o verde. É o mesmo ciclo, com o passo 1
dado pelo relato do bug.

## Armadilhas

- Escrever o código e depois o teste "para cobrir": viciado na implementação, passa mesmo quando a lógica está errada.
- Teste que espelha a estrutura interna (mock do motor, asserção sobre atributo privado): quebra em toda refatoração.
- Vários comportamentos num teste só, ou `assert a and b`: a falha não aponta o que quebrou.
- Deixar teste vermelho com `skip`/`xfail` para commitar, ou enfraquecer a asserção para ficar verde.
