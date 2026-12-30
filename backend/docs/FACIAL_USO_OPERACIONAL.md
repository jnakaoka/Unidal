# Reconhecimento facial sem listas de piloto

## Comportamento

`FACE_DEPLOYMENT_MODE=production` e `FACE_SCHEMA_READY=true` permitem utilização operacional sem `FACE_PILOT_SITE_IDS`, `FACE_PILOT_ACTOR_IDS`, `FACE_PILOT_EMPLOYEE_IDS` ou `FACE_PILOT_APPROVED`. As flags de biometria, diárias e conversão continuam independentes. Modo ausente/desconhecido e schema não preparado mantêm a ativação fechada. O modo `pilot` conserva a política anterior para instalações que ainda precisem das listas.

- Administradores ativos cadastram/revogam rostos dos funcionários ativos e configuram as obras existentes e respetivos responsáveis.
- Operadores ativos podem capturar apenas nas obras onde foram autorizados pelo administrador; motoristas não passam automaticamente a responsáveis.
- Todas as obras existentes aparecem na configuração. Para iniciar capturas, cada obra precisa de centro GPS, raio, precisão e responsáveis configurados. Clientes/obras/funcionários continuam nos cadastros normais, sem importações ou criação paralela.
- A pesquisa por nome deixa de se limitar ao Johann Silva. Para capturar uma diária, o funcionário precisa de perfil facial válido e ativo. Não foi acrescentada identificação automática pela imagem.
- GPS recente, precisão, localização simulada, rosto correspondente, data da diária, sessão do responsável, confirmação do lote e limites de recursos continuam validados.
- Confirmação/conversão idempotentes e proteção dos vínculos mantêm-se, incluindo quando o recurso é pausado. Apontamentos exclusivamente manuais conservam as regras existentes; a conclusão/conversão facial verifica conflitos com registos manuais de todos os participantes, e uma diária facial confirmada bloqueia nova marcação manual.

O APK já distribuído aceita o modo devolvido como string e continua a usar HTTPS e a autorização do servidor; esta alteração de backend não exige nova build mobile. A flag mobile `EXPO_PUBLIC_FACE_PILOT_ENABLED=true` continua necessária nesse APK para autorizar o destino de produção; o nome da flag não restringe utilizadores.

## Publicação no servidor

Referência da instalação atual: `C:/Users/johan/backups/unidal/piloto-facial-20261230-105822/publicacao-diarias-jwt.json`. Nunca usar um Compose antigo que perca as chaves JWT/Fernet. O projeto interno é o ID 1, reativado para manter o padrão já usado pelo web/mobile. Não existem migrações novas nesta alteração.

1. Construir uma imagem candidata da revisão que inclui este modo. A imagem antiga `f074c18` não suporta `production`.
2. Guardar o dump atualizado da base, `/app/data`, uma cópia privada do Compose ativo e as referências das imagens atuais. Guardar esses ficheiros fora do repositório, com as chaves existentes; não voltar a gerar chaves.
3. O preparador offline abaixo lê o ficheiro atual e escreve uma cópia nova. Altera apenas a imagem API, o modo e as quatro variáveis de piloto. Preserva todas as flags de ativação, projeto, modelos, chaves, credenciais, frontend, redes e volumes. Recusa sobrescrever o original ou um destino já existente. Usar um nome novo para cada candidato.

   ```bash
   PILOTO_DIR="$HOME/backups/unidal/piloto-facial-20261230-105822"
   PILOTO_WIN="$(cygpath -m "$PILOTO_DIR")"
   # Substituir IMAGEM_CANDIDATA pela imagem construída desta revisão.
   MSYS_NO_PATHCONV=1 docker run --rm --network none \
     --mount "type=bind,source=$PILOTO_WIN,target=/release" \
     --entrypoint python IMAGEM_CANDIDATA \
     /app/scripts/prepare_face_production.py \
     --source /release/publicacao-diarias-jwt.json \
     --destination /release/candidato-operacional.json \
     --image IMAGEM_CANDIDATA
   ```

4. Validar o Compose candidato sem mostrar os valores privados. Testar o arranque completo (`from app.main import app`), não só o relatório de schema: foi uma verificação de arranque JWT omitida que causou a interrupção na primeira ativação do piloto.
5. Ensaiar a imagem contra a cópia MySQL interna, sem redes/portas de produção. Reutilizar os segredos válidos da configuração atual, substituindo apenas o destino MySQL pelas credenciais da cópia. Garantir que o administrador e o projeto ID 1 estão ativos nessa cópia antes dos testes (estavam inativos no backup antigo). Validar os endpoints normais, cadastro de outro funcionário, configuração de outra obra, autorização por obra, rejeição de GPS e criação/repetição da conversão. Não usar contas, palavras-passe ou modelos fictícios no sistema real.
6. Após o ensaio e pré-verificação do candidato, trocar só `api`, com `--no-deps --no-build`, mantendo nome de projeto `unidal`. Não reiniciar o banco, frontend, túnel ou proxy. Verificar HTTP público e autenticação. Preservando as mesmas chaves, não há rotação de sessões nem necessidade de novo login por esta alteração.
7. Depois de confirmar o funcionamento, guardar a versão anterior do Compose como backup e promover a cópia testada ao nome de referência `publicacao-diarias-jwt.json`. O ficheiro ativo precisa de acompanhar a imagem realmente publicada. Não fazer essa promoção antes de confirmar o candidato.

## Recuperação e pausa

Manter o Compose anterior, com a imagem/segredos/restrições anteriores, para recuperação do candidato. Isso não apaga perfis ou apontamentos novos. Não fazer downgrade das tabelas nem regenerar chaves. A API anterior desta instalação já conhece os vínculos faciais e protege diárias confirmadas.

Ao pausar uma instalação operacional, manter `FACE_DEPLOYMENT_MODE=production`, `FACE_SCHEMA_READY=true` e as chaves; desligar as flags de biometria, diárias e conversão. Assim os vínculos continuam protegidos. Gerar uma configuração de pausa coerente com a nova imagem/modo; não copiar automaticamente um ficheiro antigo do piloto.

A comparação facial e o GPS não implementam prova de vida. Os testes contra fotografia/ecrã e com vários participantes continuam pendentes de validação no local; a remoção das listas de teste não constitui essa validação.

## Testes

`PYTHONPATH=backend python -m pytest --noconftest backend/tests/test_face_production.py backend/tests/test_face_production_config.py backend/tests/test_face_rollout.py backend/tests/test_face_attendance.py backend/tests/test_face_apontamento.py -q`
