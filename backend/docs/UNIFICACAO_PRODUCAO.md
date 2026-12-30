# Uma entrada e uma configuração de produção

## Motivo

A produção foi atualizada com imagens e segredos preservados no Compose privado `C:/Users/johan/backups/unidal/piloto-facial-20261230-105822/publicacao-diarias-jwt.json`. O Compose antigo da raiz ainda definia build/arranque por `start.sh` e mounts de código. Ao ser aplicado novamente, recriou API/frontend antigos sobre a base já migrada, causando erro de revisão Alembic e menus anteriores.

O `docker-compose.yml` do Git passa a ser uma entrada única com `include`. O seletor `UNIDAL_COMPOSE_SOURCE`, guardado apenas no `.env` local do servidor, aponta para o **mesmo ficheiro privado ativo**, agora completo. Não há cópias concorrentes das definições API/frontend. Sem o seletor, o desenvolvimento local mantém o conteúdo anterior em `docker-compose.development.yml`, no mesmo diretório e com os mesmos caminhos relativos. Compose 2.20+ é necessário; no servidor foi verificado 2.31.0.

## Preparação sem interrupção

Usar um worktree da revisão nova para obter o preparador e a nova entrada; não atualizar/copiar primeiro o Compose da raiz de produção.

1. Criar uma pasta privada de unificação dentro da pasta de backup do piloto. Guardar o Compose da raiz, `.env`, ficheiro privado ativo e inventário `docker inspect` dos seis contentores. O inventário e os modelos normalizados contêm segredos; nunca os colar no chat/Git.
2. Capturar o modelo base atual com `docker compose -p unidal -f docker-compose.yml config --format json`. Isso não sobe serviços.
3. Executar `scripts/unify_production_compose.py` com `--base`, `--active`, `--runtime`, `--destination`, `--root-env`, `--env-destination` e `--active-path`. O último argumento é o caminho Windows absoluto do ficheiro privado **final**. O preparador pode executar pela imagem API existente, com Python/stdin e mounts limitados, sem construir outra imagem nem aceder ao banco.
4. O preparador substitui só API/frontend pelas definições ativas. Verifica as chaves/flags/credenciais e imagem da API contra o runtime, impede mounts antigos de código, conserva o volume MySQL realmente em uso, conserva os mounts dos restantes serviços e remapeia nomes lógicos para as redes/volumes físicos existentes. Mantém as dependências de arranque da base original. Se DuckDNS ainda existir como sidecar antigo fora do Compose do Git, preserva a sua configuração a partir do inventário; outros serviços desconhecidos exigem revisão.
5. Validar o Compose candidato com `config --quiet`. Guardar também o modelo normalizado candidato, sem imprimir valores, e verificar serviços, redes e imagens. O preparador recusa sobrescrever ficheiros ativos ou destinos existentes; usar uma pasta nova numa nova tentativa.

## Aplicação

Só depois de validar o candidato:

1. Guardar cópias datadas da entrada antiga, `.env` e ficheiro privado ativo. Não remover imagens, volumes ou contentores.
2. Promover o candidato completo ao caminho de referência `publicacao-diarias-jwt.json`.
3. Promover o `.env` candidato para a raiz do projeto. Todas as variáveis anteriores ficam preservadas; atualizam-se apenas os seletores `UNIDAL_COMPOSE_SOURCE` e `COMPOSE_FILE=docker-compose.yml`.
4. Copiar o novo `docker-compose.yml` e `docker-compose.development.yml` do worktree para a raiz do servidor. Os ficheiros não contêm os segredos de runtime. A entrada privada tem de estar pronta antes de substituir a entrada da raiz.
5. Conferir se existem `compose.yaml`, `compose.yml`, `docker-compose.yaml`, ficheiros override ou `COMPOSE_FILE` que selecionem/alterem outra configuração. Não apagar automaticamente; identificar e fazer backup de qualquer definição antiga antes de a retirar do arranque.
6. Comparar `docker compose -p unidal config --format json` com `docker compose -p unidal -f CAMINHO_PRIVADO config --format json`, por ficheiros privados. Devem resolver o mesmo conjunto de serviços e a mesma configuração efetiva. Não é preciso partilhar os conteúdos.
7. Aplicar **só** `api frontend` com `docker compose -p unidal up -d --no-deps --no-build api frontend`. Conferir HTTP público, login, menus e facial. O banco, NPM, túnel e DuckDNS não são reiniciados nesta aplicação.
8. Conferir scripts de arranque/Tarefas Agendadas: devem usar a entrada da raiz atual ou o caminho privado final, sempre com projeto `unidal`. Não devem restaurar ficheiros de rollback, executar `start.sh` separadamente, fazer downgrade/stamp ou selecionar explicitamente a configuração de desenvolvimento. Usar worktrees para futuras builds, preservando a entrada operacional e o `.env` local.

Os labels Docker podem continuar a mostrar caminhos de entrada diferentes em contentores que não foram recriados; isso não significa dois ambientes se ambos os caminhos resolvem o mesmo ficheiro privado. `C:/.../Unidal` e `C:/.../unidal` também podem referir-se à mesma pasta no Windows.

## Recuperação

Antes da promoção, os ficheiros candidatos não afetam nenhum serviço. Depois da promoção, uma falha de aplicação exige repor os três ficheiros guardados (entrada da raiz, `.env` e Compose privado) e recriar só API/frontend com a configuração anterior validada. Não reconstruir/recriar o MySQL, restaurar a base ou mexer na revisão Alembic por causa de uma diferença de configuração. Preservar as chaves atuais.

## Limites e testes

Os testes offline do preparador validam a preservação das chaves/credenciais, mounts, volume MySQL, serviços protegidos, aliases, sidecar e seletor, além de recusarem fontes divergentes e sobrescrita. A validação real de `include`/Compose e do arranque automático depende do Docker do servidor; não há daemon Docker acessível neste executor.

`python -m unittest discover -s backend/tests -p test_unify_production_compose.py -v`

## Comando de preparação no PC servidor

Na raiz do projeto atual, executar `bash ../WORKTREE/backend/scripts/prepare_production_unification.sh`. O script usa Python da imagem API já existente e o Compose do servidor; não exige nova imagem e não sobe/recria serviços. Guarda backups e inventário numa pasta privada datada, gera os candidatos, valida-os e compara a resolução da entrada nova com o ficheiro explícito. Só depois de receber `UNIFICACAO VALIDADA` se promove a configuração seguindo a sequência acima. Não executar primeiro `git pull` no diretório operacional: obter estes scripts por worktree, para não trocar a entrada antes de preparar o seletor e o Compose privado completo.
