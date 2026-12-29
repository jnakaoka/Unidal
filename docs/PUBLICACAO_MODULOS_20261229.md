# Publicação dos módulos adicionais

O código integra os menus de Registo de Trabalho, vídeos, férias e frota. A API em produção continua na imagem facial `6331b3f`, com o recurso facial desativado, até à troca explícita de imagens. Fazer pull não substitui essa imagem.

## Migrações

| Revisão | Acrescenta | Tabelas acumuladas desde a base com 34 tabelas |
|---|---|---|
| d26c12290100 | Base facial já aplicada | 34 |
| a6c34e29b715 | Vídeos de formação | 35 |
| b48d91c73e6f | Férias | 36 |
| c5a7f0831e2d | Cinco tabelas de frota | 41 |

As três migrações novas foram encadeadas porque ainda não tinham sido aplicadas nesta produção. Não foi alterada nenhuma revisão facial já aplicada. Há apenas uma head. Se outro ambiente já tiver aplicado as branches antigas isoladamente, verificar as revisões e o esquema antes de o atualizar; não fazer stamp automático.

As alterações são aditivas. O teste SQLite executa upgrade/downgrade das três e confirma que os dados preexistentes ficam intactos. É necessário repetir o ensaio MySQL com uma cópia recente da produção antes de migrar o servidor. Confirmar contagens de utilizadores, clientes, obras, apontamentos e membros de equipa, além de testar autenticação, relatórios e novos módulos com cada perfil. SQLite não mede locks nem tempo de DDL no MySQL.

## Sequência no servidor

1. Manter as imagens e ficheiros de rollback existentes. Criar um novo dump consistente e backup de `/app/data` antes da publicação. Guardar a revisão Alembic e as contagens atuais.
2. Preparar um worktree do commit final e construir API/frontend candidatos sem recriar serviços. O frontend usa `VITE_API_URL=https://api.unidal.pt`; não mudar URLs públicas. Manter os modelos verificados da imagem API.
3. Restaurar o dump numa rede interna de ensaio. Aplicar **exatamente** `c5a7f0831e2d` com a imagem candidata. Confirmar uma head, 41 tabelas (se a base anterior mantiver as 34 conhecidas), contagens e testes HTTP. Ensaiar a imagem anterior contra o esquema migrado.
4. Criar descritores Compose de publicação/rollback com imagens fixas e os mesmos mounts/redes da publicação anterior. Preservar o ambiente efetivo de autenticação sem imprimir segredos. Continuar a montar só os dados na API candidata. Não executar o bootstrap do `start.sh` como parte deste ensaio.
5. Aplicar as migrações em produção com uma tarefa única e identidade MySQL/revisão esperadas, tal como no ensaio facial. Não alterar nem recriar o MySQL, proxy, túnel ou frontend neste passo.
6. Trocar só a API (`--no-deps --no-build`) e verificar HTTP/autenticação. Em seguida trocar só o frontend e verificar os novos menus e operações. Não usar `down`, `--remove-orphans` ou um `up` geral.
7. O APK de produção deve apontar para a API pública e ser instalado separadamente. Validar num dispositivo as funcionalidades nativas novas. O reconhecimento facial mantém as flags e listas de piloto já definidas; este merge não o ativa.

## Recuperação

Em caso de falha, voltar às imagens fixas anteriores pelos descritores de rollback já ensaiados. Não fazer downgrade das novas tabelas: depois de utilizadas, isso apagaria vídeos, férias ou verificações. Manter o esquema aditivo é a primeira opção de recuperação do código. Restaurar o dump exigiria tratar também quaisquer registos criados depois do backup, portanto não é uma ação automática.

O erro anterior de montagem do rollback foi resolvido criando o destino `backend/data` dentro da cópia do código antes de montar `/app` em modo só de leitura e `/app/data` em leitura/escrita. Preservar essa estrutura nos próximos descritores.

## Validações reproduzíveis

- `PYTHONPATH=backend python -m pytest --noconftest backend/tests/test_face_engine.py backend/tests/test_face_enrollment_api.py backend/tests/test_face_verification.py backend/tests/test_face_attendance.py backend/tests/test_face_apontamento.py backend/tests/test_face_rollout.py -q`
- `python -m pytest tests -q`
- Em `frontend`: `npm ci` e `npm run build`.
- Em `mobile`: `npm ci`, `npx tsc --noEmit` e `node --test tests/*.test.cjs`.

As fixtures de integração MySQL de `backend/tests/conftest.py` exigem a base isolada `unidal_test`. Nunca apontar esses testes para produção.
