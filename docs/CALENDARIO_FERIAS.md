# Calendário de férias

O calendário web em `/ferias` usa os funcionários já cadastrados na Unidal.
As datas inicial e final são inclusivas e podem atravessar meses e anos.

## Fluxo e permissões

1. O funcionário solicita as férias diretamente ao chefe de equipa.
2. O chefe cria o pedido no sistema, selecionando um funcionário ativo,
   as datas e uma observação opcional. A função operacional existente
   `CHEFE_EQUIPE` (ativa) é obrigatória para registar pedidos.
3. O pedido fica **Pendente**. Apenas o chefe que o registou pode alterar
   as datas ou cancelar o seu pedido enquanto estiver pendente.
4. Um utilizador com perfil `admin` vê os pedidos pendentes no calendário,
   aprova-os ou reprova-os. Na reprovação é necessário informar o motivo.
   O estado, o autor e a data da decisão são preservados.
5. O administrador pode cancelar um pedido pendente ou férias aprovadas.
   Pedidos aprovados não podem ter datas alteradas silenciosamente:
   cancela-se o período e regista-se um novo pedido.

Administradores e chefes veem o calendário coletivo; os restantes funcionários
apenas os próprios pedidos e suas decisões. Observações e motivos são privados
ao funcionário, ao chefe que registou o pedido e à administração. O sistema
não tem neste momento uma associação fixa entre chefes e equipas, pelo que
o chefe seleciona um funcionário ativo da lista existente. Os chefes não
podem alterar pedidos registados por outros chefes.

É possível consultar por mês e ano, filtrar por empresa, funcionário e estado.
Os dias com férias aprovadas aparecem a verde e os pedidos pendentes a amarelo.
Ao passar o rato (ou clicar num dia), aparecem os nomes dos funcionários e
os estados dos períodos sobrepostos. Sobreposições de pessoas diferentes são
permitidas; pedidos ativos sobrepostos da **mesma pessoa** são bloqueados.
Reprovados e cancelados continuam disponíveis na lista histórica, mas não
preenchem os dias do calendário.

Não estão incluídos nesta versão: saldos de dias de férias, contagem legal
de dias úteis/feriados, notificações automáticas, nem integração com registos
de trabalho ou a aplicação móvel de reconhecimento facial. Os feriados,
sábados e domingos são apresentados como dias do calendário.

## Integração e validação

- Migração Alembic `b48d91c73e6f` (nova tabela `ferias`, não modifica registos).
- A branch é independente e tem a mesma revisão-pai da branch de vídeos
  educativos; depois de integrar reconhecimento facial e funcionalidades,
  verificar `alembic heads` e criar revisão de merge, se necessário, antes
  de executar as migrações em MySQL.
- Fazer backup antes de migrar e reconstruir o backend/frontend.
- Testar chefe com função ativa, outro chefe, administrador e funcionário
  comum. Confirmar que todos os estados e datas aparecem corretamente.
- Testes: `pytest -q tests/test_calendario_ferias.py` (SQLite isolado).
