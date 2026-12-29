# APK experimental facial (portátil, sem produção)

Este fluxo usa exclusivamente a branch `feature/motor-reconhecimento-facial`, a API de testes e dados fictícios/participantes autorizados. Não publicar nem fazer merge em `main`.

## Preparação

1. No portátil: `git status -sb`, depois `git pull --ff-only origin feature/motor-reconhecimento-facial` **somente se não houver conflitos com alterações locais**. Preservar `mobile/.env`, `backend/app/data/documentos/` e `testes-faciais/`.
2. Confirmar que `.env.face-mobile` continua disponível e protegido. Nunca enviar chaves ao Git. Iniciar apenas o compose facial:
   `docker compose --env-file .env.face-mobile -f docker-compose.face-mobile.yml up -d --build`.
3. Verificar `docker compose --env-file .env.face-mobile -f docker-compose.face-mobile.yml ps` e `curl -I http://127.0.0.1:8001/docs` (o endpoint pode responder 405 a HEAD; preferir `curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8001/openapi.json`).
4. **Verificar as tabelas e a migração** antes de cadastrar rostos. O compose não executa migrations automaticamente. Não aplicar `create_all` nem migrations na produção.
5. Criar um administrador e um utilizador fictícios na base isolada, por procedimento controlado. As rotas biométricas exigem autenticação de administrador.

## Acesso pelo Android

A API está publicada apenas em `127.0.0.1:8001` **no portátil**. O telefone não consegue usar esse endereço: `127.0.0.1` no telefone aponta para o próprio telefone. Antes do APK, providenciar um endpoint **HTTPS privado e autenticado**, que encaminhe apenas para a API facial de testes. Não abrir a porta diretamente à Internet nem usar `https://api.unidal.pt`. O URL tem de ser acessível pelo Samsung.

## Gerar APK com Expo EAS

No diretório `mobile`, instalar dependências (`npm ci` se o lockfile estiver consistente), autenticar no Expo (`npx eas-cli login`) e associar/configurar o projeto EAS se necessário. Configurar no ambiente de build `EXPO_PUBLIC_API_BASE_URL` com o **URL HTTPS da API isolada** (nunca a API de produção). O perfil `faceTest` em `eas.json` já define `EXPO_PUBLIC_FACE_BIOMETRICS_ENABLED=true` e saída APK.

Exemplo no Git Bash, substituindo o endereço fictício pelo endpoint privado real:

```bash
export EXPO_PUBLIC_API_BASE_URL="https://SEU-ENDPOINT-PRIVADO-DE-TESTES"
npx eas-cli build --platform android --profile faceTest
```

**Atenção:** builds remotos EAS precisam receber a variável no ambiente de build do EAS; exportar apenas no terminal pode não propagá-la. Configure-a como variável de ambiente no projeto Expo/EAS, no ambiente correto, e confirme que está presente antes de compilar. Não guardar credenciais no APK: variáveis `EXPO_PUBLIC_*` são públicas.

## Atualização para uma fotografia

Atualizar a API de testes antes do aplicativo: reconstruir o serviço com o compose acima e gerar/instalar um novo APK. O cadastro passa a pedir uma fotografia frontal, apresenta a imagem para confirmação e permite refazer. Não exige migração nem novo cadastro dos perfis existentes. A API ainda aceita as 3 a 5 fotografias enviadas por versões anteriores do aplicativo.

## Validação antes de usar

- Confirmar API de testes ativa e `FACE_BIOMETRICS_ENABLED=true` apenas neste compose.
- Testar login de admin, uma captura consentida, validação, pré-visualização, refazer a fotografia, cadastro, consulta de estado e revogação.
- Confirmar que utilizador sem papel admin recebe 403 e que a API de produção não recebe imagens.
- O cadastro **não é reconhecimento 1:N, prova de vida, autenticação ou controlo de ponto**. Não utilizar para registar presença real ainda.
- Se falhar qualquer verificação, não distribuir APK para uso real.

## Próxima fase: localização + equipas

Implementar apenas após revisão funcional e de proteção de dados: permissões de localização explícitas, precisão/idade da leitura GPS, vínculo a obra/equipa, registo auditável e tratamento de falhas de rede. Não confiar apenas em GPS ou biometria para comprovar presença.


## Diagnóstico de captura lenta

Na raiz do repositório, acompanhar `docker compose --env-file .env.face-mobile -f docker-compose.face-mobile.yml logs -f --tail 50 --timestamps api-mobile` enquanto se repete a captura. Comparar `face_detection`, `face_embedding` e `face_request` (cuja referência também aparece nos erros do aplicativo). O tempo de inferência não inclui toda a transferência nem autenticação. O verde na pré-visualização significa validação concluída, não orientação em tempo real.

Verificação do aplicativo, dentro de `mobile`: `node --test tests/auth-api.test.cjs tests/face-capture.test.cjs` e `npx tsc --noEmit`.


## Testar a verificação 1:1

Atualizar a API facial e instalar o novo APK; não há migração de base de dados nem novo cadastro obrigatório. Entrar como administrador, abrir **Verificar rosto**, pesquisar e selecionar o nome de um funcionário com perfil facial ativo e tocar em **Capturar e verificar**. Repetir com a mesma pessoa e depois com outra pessoa, sempre mantendo o cadastro original do mesmo ID. Não recadastrar entre essas tentativas. O resultado não regista presença.

O limiar inicial é 0,5 e pode ser definido na API isolada com `FACE_VERIFICATION_THRESHOLD` em `.env.face-mobile`. Um resultado positivo experimental não é prova de vida nem garantia de identidade. Aguardar a avaliação com pessoas autorizadas antes de associar este fluxo a horas, obra ou equipa.

## Diárias da equipa: capturas e confirmação em lote

Esta versão confirma uma diária por funcionário/obra/data, sem entrada/saída nem cálculo
de horas. A data vem do servidor (Europe/Lisbon por defeito); horas de captura e conclusão
ficam apenas para auditoria. A conversão revista alimenta os apontamentos/relatórios apenas da base isolada.

Atualizar a API e repetir o preparador `scripts/setup_face_attendance.py` no compose
facial, mesmo se as quatro tabelas já existirem; o procedimento aditivo está descrito em
`backend/docs/MOTOR_FACIAL_TESTES.md`. Não apaga cadastros nem converte eventos legados.
Depois de preservar configurações locais e resolver conflitos, dentro de mobile:

```bash
npx tsc --noEmit
npx expo-doctor
npx eas-cli build --platform android --profile faceTest
```

Como administrador, abrir **Diárias da equipa → Configurar obras e responsáveis**.
O chefe escolhe a obra, pesquisa cada funcionário por nome, valida rosto/GPS e revê a
lista. Só **Concluir capturas e confirmar diárias** confirma o lote. A app mostra a data
da diária e identifica os horários como auditoria. Uma segunda diária do mesmo funcionário
na mesma obra/data é recusada, mesmo por outro chefe ou noutra sessão. Falhas não confirmam
parcialmente a equipa. Atualizar a lista antes de repetir após falha de rede.

As capturas pendentes e últimas sessões concluídas são recuperáveis. Perfis faciais e
configurações das obras continuam válidos. Prova de vida e ensaios reais de GPS/permissões
continuam pendentes. Não usar o APK antigo de entrada/saída com o módulo corrigido.

## Clientes e obras na API de testes

No APK facial, os menus **Clientes** e **Obras** abrem ecrãs nativos para listar e criar
cadastros na mesma base usada pelas diárias. Não abrem `apontamento.unidal.pt` nem
partilham a sessão local com a plataforma de produção. Exigem administrador ativo e
as flags da API facial/diárias. Os restantes módulos web de produção não são oferecidos
no menu de testes. O modo normal de produção mantém os menus web existentes.

Criar um cliente, criar uma obra associada a esse cliente e depois configurar a zona em
**Diárias da equipa → Configurar obras e responsáveis**. O ecrã Obras atualiza a lista automaticamente ao regressar do cadastro de clientes.
Também permite atualizar manualmente e pesquisar o cliente pelo nome. Não são precisas
novas tabelas, migração ou recadastro facial para esta correção; atualizar a API e o APK.

## Legibilidade e atualização dos clientes

Textos e campos nativos têm cores explícitas em fundo claro, incluindo placeholders e
seletores de obra, sem depender da cor padrão do tema Android. Os botões mantêm texto
branco sobre azul. O cliente da obra é escolhido numa lista pesquisável por nome.

Regressar de criar um cliente atualiza a lista da obra automaticamente. A lista distingue
carregamento, erro e ausência de clientes; uma falha ao listar obras não apaga clientes
já recebidos. O novo registo confirmado pelo servidor continua visível se a atualização
seguinte perder a rede. Esta correção altera apenas o APK, sem mudanças no banco/API.

Após reaplicar as configurações locais, executar `npm install`, `npx tsc --noEmit`,
`node --test tests/*.test.cjs` e `npx expo-doctor` antes do novo build. O teste de ecrã
usa react-test-renderer 19.1.0 (dependência de desenvolvimento alinhada com React 19.1.0).
Validar também a legibilidade no Samsung em modo claro e escuro.

## Associar a fotografia ao funcionário pelo nome

**Cadastro facial** pesquisa os funcionários ativos do cadastro de apontamentos existente
(`users`) na API configurada. Inclui quem ainda não tem perfil facial; não cria pessoas
paralelas nem pede ID. Selecionar nome/empresa, capturar, verificar a pré-visualização e
tocar em **Associar fotografia ao funcionário**. O nome selecionado é confirmado no
resultado. Trocar de funcionário elimina a captura anterior antes de permitir outro envio.

O vínculo existente `face_profiles.user_id → users.id` é reutilizado; a referência facial
cifrada fica ligada ao funcionário escolhido. Após o cadastro, esse nome pode ser
pesquisado em **Diárias da equipa**. **Verificar rosto** também passa a usar seleção por
nome, apenas entre perfis ativos. **Trocar câmara** permite fotografar outra pessoa.

A lista da base isolada contém apenas os funcionários disponíveis nessa base; os mesmos
cadastros serão usados na integração com apontamentos. Nenhum cadastro é criado em
produção por este ensaio. Não são precisas novas tabelas ou migrações; atualizar API e APK.


## Converter sessão em apontamento

Atualizar API e repetir `scripts/setup_face_attendance.py` no compose facial para criar
também o vínculo `face_attendance_integrations`. Gerar novo APK. Confirmar que
`FACE_ATTENDANCE_PROJETO_ID` indica um projeto existente ativo (padrão 1).

Confirmar diárias → **Preparar apontamento da diária** → rever equipa, produção,
etapas e observações → confirmar. O resultado apresenta o ID normal e aparece nos
relatórios da base isolada. Não há entrada/saída nem horas a preencher. Repetir uma
confirmação recupera o mesmo resultado. Não lançar manualmente a mesma equipa/obra/data.
Produção pode ser corrigida no fluxo normal; identidade da equipa, data e obra de um
registo vinculado ficam protegidas. Intervenção de máquinas está disponível na revisão; transportes continuam no fluxo normal.
A integração exige a flag do compose e a base `unidal_face_mobile`; produção permanece
pendente de testes de campo, concorrência MySQL e prova de vida.


### Opções de máquina

Atualizar API e gerar novo APK (sem migração). Na revisão, ativar **Intervenção de
máquinas**, selecionar opção, empresa/m² ou quantidade e os maquinistas pelo nome.
Só aparecem funcionários com diária confirmada na sessão; inclui o próprio responsável
se estiver validado e autorizado para a obra. As opções são gravadas no apontamento normal.

## Módulos nativos do sistema

O menu passou a abrir ecrãs React Native para os módulos do web. Ver
`PARIDADE_WEB_MOBILE.md` para fluxos/perfis e testes. Depois de preservar configurações
locais e atualizar o branch, executar `npm install` dentro de mobile, validar TypeScript
+ expo doctor e gerar APK novo: existem dependências nativas de documentos e partilha.
O APK anterior não contém esses módulos. Não é necessária migração extra nesta alteração;
a base de testes deve já ter o schema completo dos módulos do sistema.
