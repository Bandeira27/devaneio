# Fluxo no GitHub

Como o trabalho é organizado: nas **Issues do GitHub deste repositório** (via `gh`), no Project
[Devaneio](https://github.com/users/Bandeira27/projects/1). No repositório fica só documentação técnica. A visão geral do
produto e o histórico de etapas ficam na issue fixada [Visão geral e histórico](https://github.com/Bandeira27/devaneio/issues/41).
Templates em `.github/ISSUE_TEMPLATE/`. O que a IA faz em cada passo está no [`AGENTS.md`](../AGENTS.md).

- **Tipo, por rótulo:** `tipo: épico`, `tipo: story`, `tipo: técnica`, `tipo: bug`. Story é sub-issue do épico; técnica e
  bug ficam soltos, com "Épico: #N" no corpo quando fizer sentido.
- **Status, no Project [Devaneio](https://github.com/users/Bandeira27/projects/1)** (campo Status, nesta ordem: A fazer,
  Em design, Em desenvolvimento, Concluído). Concluído é marcado sozinho ao fechar a issue; as demais mudanças são
  manuais (`gh project item-edit`). Uma story só vai para "Em desenvolvimento" com a sub-issue de Design fechada (ou
  com "Design: não se aplica" na issue).
- **Subtarefas são sub-issues** da story, técnica ou bug, com título `[Área] - verbo + objeto` e o rótulo `área: design`,
  `área: frontend`, `área: backend` ou `área: llm`. Testes fazem parte do "pronto" de cada subtarefa, nunca viram subtarefa.
- **Prioridade, por rótulo:** `prioridade: alta`, `prioridade: normal`, `prioridade: baixa`. A ordem vem dela; sem pontos
  nem sprints.
- **Protótipo de design:** o Storybook do `frontend/app`, publicado no GitHub Pages a cada push na `main`
  (<https://bandeira27.github.io/devaneio/>). O link da story fica na seção "Design" da story do GitHub. O Figma foi
  descontinuado: ninguém o usa nem o atualiza.
