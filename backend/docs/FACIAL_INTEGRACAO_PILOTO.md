# Preparação da integração facial e publicação gradual

Estado: código preparado no branch facial; nenhuma publicação, migração, cópia de base
ou ativação foi executada em produção. O laboratório continua separado.

## Compatibilidade e cadastros

A preparação incorporou os oito ficheiros de relatórios/notificações alterados na main
até `8b021b1da0e94969647553f6ade1163a03c8fffa`. Antes de integrar o branch, comparar
novamente com a main, pois podem surgir novas alterações. Não substituir main pelo
conteúdo antigo do branch nem usar force-push. A reconciliação de conteúdo não constitui
uma publicação nem substitui a revisão/merge final.

Funcionários são `users`; clientes e obras são os cadastros existentes. Não importar
utilizadores, clientes, obras, projetos, sessões ou embeddings fictícios do laboratório.
Configurar GPS e responsáveis para a obra real e cadastrar os rostos autorizados nessa
instalação, com uma chave própria. Os apontamentos usam `registros_hora` e a equipa
atual, incluindo intervenção de máquinas e relatórios de dias trabalhados. Não se
calcula uma duração a partir de fotografias. O campo legado horas recebe zero.

## Ativação fechada por padrão

`docker-compose.face-pilot.yml` é um overlay FUTURO para o serviço `api` existente.
Não cria serviço de base ou frontend. `.env.face-pilot.example` mantém todas as flags
falsas e listas vazias. Não aplicar o overlay agora à produção ou ao compose facial.

| Configuração | Função |
| --- | --- |
| FACE_DEPLOYMENT_MODE=pilot | Identifica a instalação preparada para piloto |
| FACE_SCHEMA_READY=false | Só mudar depois da migração e inspeção da base correta |
| FACE_PILOT_APPROVED=false | Aprovação operacional explícita após os ensaios pendentes |
| FACE_BIOMETRICS_ENABLED=false | Bloqueia cadastro/comparação facial |
| FACE_ATTENDANCE_ENABLED=false | Bloqueia capturas e confirmação de diárias |
| FACE_ATTENDANCE_INTEGRATION_ENABLED=false | Bloqueia conversão em apontamentos |
| FACE_PILOT_SITE_IDS | IDs de obras existentes, separados por vírgula |
| FACE_PILOT_ACTOR_IDS | IDs de administradores/operadores autorizados no piloto |
| FACE_PILOT_EMPLOYEE_IDS | IDs dos funcionários autorizados para cadastro e validação |
| FACE_ATTENDANCE_PROJETO_ID | Projeto existente e ativo, sem criação automática |

Listas vazias, IDs inválidos ou flags ausentes bloqueiam o piloto. Os três conjuntos
são obrigatórios, incluindo para administradores. Responsáveis também precisam do
perfil ativo adequado e da autorização geográfica existente da obra. Os cadastros
experimentais `/face-attendance/catalog/*` permanecem exclusivos do laboratório.

A chave Fernet deve ser própria da instalação, mantida em segredo e com backup seguro;
não gerar outra a cada reinício. Disponibilizar os modelos locais verificados nos paths
configurados (ver download_face_models.py). Logs SQL estão desligados por padrão para
não registar parâmetros biométricos. Não publicar chaves, embeddings ou coordenadas em
logs/relatórios de diagnóstico. A comparação/GPS continua experimental e não substitui
prova de vida ou proteção de localização no dispositivo.

## Aplicação móvel

O APK de laboratório conserva `EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED=true` e a API local;
continua impedido de enviar biometria para produção. Para um APK piloto separado será
necessário definir explicitamente `EXPO_PUBLIC_FACE_PILOT_ENABLED=true`, a flag biométrica
e `EXPO_PUBLIC_API_BASE_URL=https://api.unidal.pt`. HTTP, credenciais na URL, portas
alternativas ou outros destinos são recusados nesse modo. Não alterar o perfil faceTest
local nem publicar uma build piloto nesta preparação.

O servidor continua a decidir autorização e ativação. `/face-attendance/capabilities`
usa a autenticação existente, mas não consulta tabelas faciais: permite publicar o código
antes da migração com flags desligadas. Os cartões faciais só aparecem na home após
resposta autorizada/ativa. No piloto, os módulos web existentes usam o ambiente real;
os tokens de laboratório continuam impedidos de abrir módulos de produção.

## Pré-verificação e ensaio sem interromper o serviço atual

1. Rever a main atual e o alvo exato de publicação. Preparar um candidato isolado da
   pasta de código montada na API em funcionamento: o compose atual monta backend por
   volume. Alterar essa pasta durante a preparação pode afetar imports em execução.
2. Confirmar backup recente e verificado (já foi efetuado pelo utilizador). Nenhum
   restauro na produção faz parte deste procedimento. O ensaio deve usar base isolada,
   com dados de teste ou uma cópia autorizada, sem ligação ao serviço real.
3. Construir a imagem candidata antes da janela. Usar o mesmo nome de projeto Compose
   e as redes/volumes já existentes na publicação futura; não adivinhar o nome a partir
   de uma nova pasta. Nunca usar `down`, `down -v`, ou recriar o serviço db neste fluxo.
4. Inspecionar base, versão Alembic e estado antes da migração. No candidato, o comando
   abaixo é somente de leitura e exige o nome exato esperado:

   ```bash
   python scripts/check_face_rollout.py --expect-db NOME_EXATO_DA_BASE
   ```

   Mostra versão, tabelas/colunas/índices em falta, projeto/listas e problemas dos modelos
   ou chave; não imprime embeddings ou segredos. Exit 2 indica schema ou revisão Alembic em falta. Não
   ativa flags nem corrige cadastros automaticamente.
5. A sequência facial parte de `f83a2d6c9100` e passa por `a26c12280100`,
   `b26c12280200` e `c26c12280300`. A revisão `d26c12290100` une este ramo ao
   `a72c4e9b6100` (observações, já existente), sem DDL adicional. Para a janela facial,
   exigir a observação já migrada (`a72c4e9b6100`); se a base estiver noutro estado,
   parar e rever as migrações anteriores numa etapa separada. Não fazer stamp nem aplicar upgrade head às cegas. A tabela face_profiles
   é uma migração anterior e deve ser conferida; o preparador do laboratório não serve
   para preparar produção.
6. Gerar SQL offline do intervalo e ensaiar num MySQL isolado. Exemplo no candidato:

   ```bash
   alembic -c alembic.ini upgrade a72c4e9b6100:d26c12290100 --sql
   ```

   O ensaio deve medir tempo, locks e preservar contagens de users, clientes, obras,
   registros_hora e equipa. Partindo de a72c4e9b6100, a cadeia só acrescenta estruturas faciais: não transforma
   apontamentos históricos, não atribui datas a sessões antigas e não importa dados.
   MySQL executa DDL com commits próprios; uma falha requer inspecionar o schema antes
   de repetir, não presumir rollback completo de DDL.
7. O overlay arranca apenas uvicorn, substituindo o arranque que aplicava migrações
   automaticamente. Após ensaio e aprovação da janela, executar a migração exata numa
   tarefa separada com a imagem candidata, depois verificar schema e só então substituir
   o serviço api (`--no-deps`). Não reiniciar db/frontend/proxy. Nenhum desses comandos
   foi executado nesta preparação.

Não existe medição de downtime real nesta entrega: Docker/MySQL de produção não estão
acessíveis a este executor. A exportação Android não equivale a uma build EAS instalada.
A janela deve ser definida a partir do ensaio MySQL, não de uma estimativa genérica.

## Validação e liberação

Com todas as flags públicas desligadas, verificar login, apontamento manual, edição,
relatórios e notificações. Depois da migração, manter schema_ready=true e o piloto
operacional desligado até concluir:

- Ensaio MySQL: migração, concorrência manual/facial, duas confirmações concorrentes,
  perda de resposta e integridade de apontamento/equipa/vínculo.
- Prova de vida e teste com fotografia/ecrã, mais participantes e dispositivos.
- Intervenção de máquinas com o maquinista autorizado e relatório sem diária duplicada.
- Requisitos operacionais de cadastro autorizado, retenção e revogação.

A flag de aprovação não implementa prova de vida; é um bloqueio de liberação que só
pode ser levantado após a validação. Ativar inicialmente uma obra e poucos responsáveis.

## Desativação e recuperação

Desligar biometria, attendance, integration e approved e reiniciar apenas api; manter
FACE_SCHEMA_READY=true, FACE_DEPLOYMENT_MODE=pilot, tabelas e chave. Assim não entram
novas capturas, mas os vínculos e diárias já gravadas mantêm proteção contra duplicação,
substituição de equipa/data/obra e eliminação. Editar produção/opções pelo fluxo normal,
com as permissões atuais. Apontamentos manuais sem participantes do piloto conservam
comportamento anterior. Uma diária facial já confirmada não deve ser repetida manualmente;
resolver a sessão pendente de conversão antes de criar outro registo.

Não fazer downgrade/dropar tabelas para desligar a funcionalidade. Não voltar para uma
API antiga que desconhece esses vínculos depois de gravar apontamentos faciais. O botão
Recarregar dados apenas consulta o registo; não edita apontamentos confirmados.
