# Motor de reconhecimento facial (ambiente de testes)

O cadastro facial usa **YuNet** para localizar um único rosto e **SFace** para gerar um vetor normalizado. O aplicativo solicita uma única fotografia, validada antes do envio do cadastro e novamente no servidor ao gerar o vetor. O vetor normalizado é cifrado antes de ser guardado em `face_profiles.embedding`. A API mantém o campo multipart `images` e aceita de 1 a 5 fotografias para compatibilidade com aplicativos anteriores; quando recebe várias, compara os vetores entre si e normaliza a média. Os perfis já cadastrados continuam válidos, sem migração nem novo cadastro obrigatório. As fotografias não são gravadas por este fluxo.

## Configuração

1. Obtenha ficheiros ONNX compatíveis com as APIs OpenCV `FaceDetectorYN` (YuNet) e `FaceRecognizerSF` (SFace) a partir de uma fonte confiável. **Verifique as licenças dos pesos e as permissões de utilização comercial antes de qualquer implantação**.
2. Disponibilize os ficheiros dentro do container da API de testes por um volume **somente de leitura**. Não adicione pesos ao Git.
3. Configure no serviço `api-test`:
   - `FACE_YUNET_MODEL=/caminho/no/container/yunet.onnx`
   - `FACE_SFACE_MODEL=/caminho/no/container/sface.onnx`
   - `FACE_EMBEDDING_KEY=<chave Fernet>`
4. Gere uma chave Fernet de forma segura, por exemplo: `python -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"`. Guarde-a num secret, nunca no Git. Sem essa chave, o cadastro falha fechado com HTTP 503.
5. Reconstrua a imagem de teste e execute `PYTHONPATH=backend python -m pytest --noconftest backend/tests/test_face_engine.py backend/tests/test_face_enrollment_api.py backend/tests/test_face_verification.py -q` na raiz do repositório, no ambiente Python adequado. Estes testes são isolados e dispensam as fixtures globais de MySQL. Os testes automatizados não substituem um ensaio com fotografias consentidas e dados fictícios.

Se os modelos não estiverem configurados, a API continua a devolver HTTP 503 para o cadastro, em vez de simular reconhecimento.

## Limitações importantes

- Uma captura pode ser mais sensível a mudanças de iluminação e posição. Validar a taxa de reconhecimento com participantes autorizados em condições reais antes de uso operacional. A moldura é uma orientação visual: não é deteção em tempo real nem garantia de nitidez ou iluminação.
- O limiar de consistência (similaridade 0,55), aplicado apenas quando são enviadas várias fotografias, é preliminar; exige calibração, avaliação de falsos positivos/negativos e testes em condições reais.
- Este fluxo **não implementa prova de vida**, verificação 1:N nem controlo de ponto. Não o utilize como mecanismo único de autenticação.
- A chave Fernet deve ser conservada e gerida com controlo de acesso e plano de rotação. Perder a chave torna os templates ilegíveis.
- O modelo e os vetores são dados biométricos sensíveis: é necessário avaliar base legal, proporcionalidade, retenção, transparência e requisitos RGPD antes de recolher dados reais de trabalhadores.
- A baseline criada com `create_all` no banco de testes não valida a sequência histórica das migrations. Não aplicar o mesmo procedimento em produção.


## Desempenho e diagnóstico das capturas

- YuNet recebe uma versão com lado maior limitado a 960 píxeis, sem ampliar fotografias menores. A caixa e os cinco landmarks são reescalados para a fotografia original, que continua a alimentar o alinhamento e o embedding SFace. Os limites de formato, tamanho, resolução, rosto único e enquadramento continuam ativos. A versão do embedding e os perfis existentes não mudam.
- A inferência executa numa thread de trabalho para não bloquear o event loop. Um lock por motor protege os objetos OpenCV partilhados entre capturas e cadastros concorrentes.
- Os logs `face_detection` e `face_embedding` mostram resolução, número de rostos e duração. `face_request` mostra a operação, referência, resultado da inferência e duração; na operação `enroll`, isto é anterior à gravação no banco. Os logs novos não incluem imagens, embeddings, nomes ou emails.
- `/biometrics/capture/check` devolve `processing_ms` e `request_id` em caso de sucesso. Erros do motor incluem o cabeçalho `X-Face-Request-ID`. O tempo medido começa depois da autenticação e leitura do upload e inclui a espera pela thread/lock; não mede todo o percurso de rede.
- O aplicativo distingue tempo excedido, falha de ligação, sessão expirada, permissão e rejeição da fotografia. O limite de espera da validação passa a 60 segundos como margem, não como substituto da otimização. Uma validação que falhe por timeout não grava o cadastro.
- A câmara tem área proporcional e a página permite deslocação com margem para a navegação Android. A pré-visualização só ganha contorno verde depois da resposta válida da API. Não existe deteção contínua antes da captura nem envio automático de fotografias.

Após atualizar a API, repetir a captura no Samsung e comparar os tempos nos logs. Testes com stubs e medições locais não garantem o mesmo desempenho no portátil nem substituem a validação de qualidade com fotografias autorizadas.


## Verificação experimental 1:1

`POST /biometrics/users/{user_id}/verify` recebe uma única imagem no campo multipart `image`. Exige administrador e `FACE_BIOMETRICS_ENABLED=true`, como o cadastro. Extrai a nova captura com YuNet/SFace e compara apenas com o perfil cifrado do ID escolhido. Não altera esse perfil nem grava a selfie no servidor ou cria presença. O perfil deve continuar ativo e usar o mesmo modelo e dimensão do vetor.

A resposta HTTP 200 contém `matched` (verdadeiro ou falso), `user_id`, `user_name`, `similarity`, `threshold`, `model_version`, `verified_at`, `request_id` e `processing_ms`. Não devolve o template. `processing_ms` mede a inferência, não a duração total do upload/comparação. Ausência de rosto ou imagem inválida devolve 422; utilizador inexistente, 404; perfil ausente/revogado/inativo ou modelo incompatível, 409; chave/template ilegível ou configuração inválida, 503. Não correspondência é um resultado normal (200 com `matched=false`), não um erro de autenticação.

A semelhança é o cosseno normalizado entre os vetores, limitado a [-1, 1]. Não é uma percentagem de confiança. O limiar inicial experimental é **0,5**, configurável em `.env.face-mobile` por `FACE_VERIFICATION_THRESHOLD` (valor finito maior que 0 e até 1). O compose facial passa esta variável à API; recriar o serviço após alterá-la. O limiar não é o 0,55 de consistência do cadastro. A [documentação do OpenCV](https://docs.opencv.org/4.12.0/d0/dd4/tutorial_dnn_face.html) apresenta resultados com limiares distintos por conjunto de avaliação; nenhum deles substitui a calibração nas condições reais da Unidal. O valor inicial 0,5 é uma escolha de teste, sem taxa de acerto garantida.

No APK experimental, o administrador encontra **Verificar rosto** na página inicial. Pesquisa e seleciona o nome cadastrado, toca em **Capturar e verificar** e vê **Rosto corresponde** ou **Não foi possível confirmar**. A pré-visualização fica verde apenas numa correspondência devolvida pela API. **Nova selfie** repete o teste; mudar o ID limpa o resultado anterior. O ecrã mostra os valores de semelhança/limiar e a referência para diagnosticar os testes, não para validar assiduidade.

### Ensaio no Samsung

Manter o cadastro de referência fixo durante as tentativas; não recadastrar a segunda pessoa sobre o mesmo ID.

| Caso | Resultado a avaliar |
| --- | --- |
| Mesma pessoa, selfie nova, frontal e com boa luz | Correspondência |
| Outra pessoa, comparada com o mesmo ID | Não confirmação |
| Mesma pessoa com pequenas variações naturais e de luz | Medir rejeições e repetir quando necessário |
| Sem rosto, rosto cortado ou várias pessoas | Rejeição da captura |
| Perfil revogado/inativo ou ID inexistente | Erro de perfil, sem correspondência |

Registar apenas caso, resultado, referência e semelhança/limiar numa avaliação consentida. Avaliar falsas aceitações e falsas rejeições antes de decidir um limiar operacional. Os testes automatizados usam vetores sintéticos e SQLite em memória; não medem precisão biométrica com pessoas reais. Este fluxo ainda não fornece prova de vida, identificação 1:N, autenticação autónoma nem registo de ponto.

## Diárias da equipa (experimental, por nome)

O chefe escolhe a obra, pesquisa e seleciona cada funcionário pelo nome, captura e valida
rosto/GPS, revê a lista e toca em **Concluir capturas e confirmar diárias**. Não existem
entrada, saída, intervalo ou cálculo de horas. Cada confirmação representa uma diária
por funcionário/obra/data. A pesquisa continua 1:1 e não identifica pessoas pela imagem.

### Data e auditoria

A data da sessão é definida pelo servidor ao iniciar, no fuso `FACE_ATTENDANCE_TIMEZONE`
(predefinido `Europe/Lisbon`), e apresentada na app. O cliente não pode escolher ou
alterar a data. `work_date` identifica a diária. As horas UTC de receção das capturas e
de conclusão ficam apenas na auditoria, sem efeito em duração ou remuneração. A coluna
histórica `marked_at` conserva o instante da validação para auditoria; não é entrada ou saída.

A sessão expira ao fim de 4 horas. Se o dia mudar, não aceita novas capturas na lista
antiga; permite concluir as capturas já validadas com a data original, dentro do prazo.
Para o novo dia, iniciar outra sessão. Não há retroativos neste módulo experimental.

### Segurança do fluxo e duplicados

As rotas `/face-attendance` exigem as duas flags `FACE_BIOMETRICS_ENABLED=true` e
`FACE_ATTENDANCE_ENABLED=true`, autenticação e conta/perfil ativos. Administradores
configuram o centro GPS, raio (10–1000 m), precisão máxima (1–100 m, inferior ao raio)
e operadores autorizados em cada obra. Um operador não atribuído não pode iniciar,
consultar ou concluir capturas dessa obra. Cada sessão pertence ao seu criador.
As rotas anteriores de cadastro/revogação continuam exclusivas de administrador.

Cada captura exige leitura GPS recente (até 60 s, tolerância futura 15 s), sem indicador
de localização simulada, com precisão aceite e distância ao centro **mais a precisão**
dentro do raio. O servidor recebe a posição com a fotografia e decide. Não usa EXIF nem
a hora indicada pelo cliente para determinar a diária.

`face_attendance_captures` guarda rascunhos validados e metadados de auditoria, sem imagens
nem novos templates. Só `POST /sessions/{id}/complete`, com a lista exata que o chefe reviu,
cria as diárias em `face_attendance_marks`, numa única transação. Não há confirmação parcial.
O servidor revalida perfis e a zona vigente antes de concluir. Remover uma captura não
confirma diária. Repetir a conclusão devolve o resultado anterior sem duplicar.

Além da idempotência da sessão, um índice único por `(user_id, obra_id, work_date)` impede
segunda diária do mesmo funcionário/obra/data, mesmo com outra sessão ou outro chefe.
Se uma diária já foi confirmada entre a captura e a conclusão, o lote é recusado por
inteiro; o chefe retira o funcionário já confirmado e revê os restantes. Uma falha de
rede exige atualizar a lista antes de repetir. Sessões pendentes e as últimas 20 concluídas
podem ser recuperadas na app após reinício.

As diárias confirmadas podem originar um apontamento normal após revisão explícita,
apenas na base isolada. Não há cálculo de duração, salários ou gravação offline.

### Atualização no portátil (apenas compose facial)

Não usar o APK antigo de entrada/saída para esta versão. Depois de preservar e reaplicar
as configurações locais, atualizar a API e repetir o preparador na base isolada:

```bash
docker compose --env-file .env.face-mobile -f docker-compose.face-mobile.yml up -d --build api-mobile
docker compose --env-file .env.face-mobile -f docker-compose.face-mobile.yml exec api-mobile python scripts/setup_face_attendance.py
```

O preparador recusa bases diferentes de `unidal_face_mobile`. Se as quatro tabelas já
existirem, acrescenta apenas as duas colunas `work_date` e o índice único. É repetível e
preserva cadastros, configuração das obras e eventos legados. Não inventa datas para
entrada/saída: os registos antigos mantêm `work_date=NULL` e não contam como diárias.
As sessões legadas não são oferecidas no módulo novo e não podem confirmar diárias.

Em bases com histórico Alembic completo, `a26c12280100` cria as quatro tabelas e
`b26c12280200` faz a correção aditiva das diárias. Não usar os dois procedimentos de
migração/preparação na mesma base nem executar upgrade em produção como parte do ensaio.

O APK usa `expo-location ~19.0.8` no SDK 54 e o respetivo plugin, apenas com permissão em
primeiro plano. Não há rastreamento de fundo. Preservar IPs, package Android, projectId
EAS e permissões locais. Após resolver conflitos, validar e gerar novo build `faceTest`.

Na app, admin → **Diárias da equipa → Configurar obras e responsáveis**. Selecionar
uma obra existente, guardar zona e responsáveis. O chefe inicia a sessão, valida duas
pessoas e confirma **as diárias** no fim. Testar rosto errado, fora da zona, precisão
insuficiente, falta de permissão, perda de resposta e duplicado entre chefes/sessões.
As horas das capturas são apresentadas como auditoria; a data da diária é explícita.

O GPS atesta a posição reportada pelo telemóvel, não prova presença física do funcionário.
O indicador de posição simulada não protege contra adulteração. A prova de vida continua
pendente; o fluxo mantém-se experimental.

```bash
PYTHONPATH=backend python -m pytest --noconftest backend/tests/test_face_attendance.py backend/tests/test_face_engine.py backend/tests/test_face_enrollment_api.py backend/tests/test_face_verification.py -q
```

### Cadastros locais no APK facial

`GET/POST /face-attendance/catalog/clientes` e `/catalog/obras` reutilizam os serviços e
as tabelas `clientes` e `obras`; as novas rotas exigem administrador ativo e as duas flags
do laboratório. O APK facial usa estes cadastros nativos para listar/criar, sem abrir a
plataforma de produção. O acesso web não lê tokens da app quando a API é local ou o
modo facial está ativo. A correção não altera tabelas ou dados da produção e não exige
outra migração. Os cadastros da base isolada continuam independentes dos da produção.

### Seleção por nome no cadastro facial

`GET /biometrics/enrollment/users?q=...&enrolled_only=false` pesquisa utilizadores ativos
do cadastro existente, incluindo os que não têm `face_profiles`. Exige administrador
ativo, perfil ativo e `FACE_BIOMETRICS_ENABLED=true`. Devolve apenas ID interno, nome,
empresa e estado do cadastro, limitado a 30 resultados e com pesquisa sem acentos.
`enrolled_only=true` limita a pesquisa aos perfis faciais ativos para a comparação 1:1.
Não devolve emails, fotografias ou templates e não faz pesquisa por imagem.

A app não apresenta nem pede IDs: o nome/empresa selecionado determina o funcionário
a associar no endpoint de enrollment já existente. Uma troca de seleção limpa a foto
pendente. O nome é o mesmo depois usado na pesquisa da diária. Reutiliza a relação
`face_profiles.user_id` com `users`, sem criar cadastro paralelo, migração ou importar
automaticamente dados de produção para o laboratório. Os testes cobrem a sequência
funcionário sem perfil → cadastro da foto → pesquisa na diária → confirmação da diária.


## Integração revista com apontamentos (apenas laboratório)

Repetir o preparador acima: além das quatro tabelas e da correção de diárias, cria
`face_attendance_integrations` sem apagar dados. Em bases Alembic completas, a revisão
`c26c12280300` cria esse vínculo após `b26c12280200`; não misturar os dois procedimentos.
Instalar novo APK. O compose ativa `FACE_ATTENDANCE_INTEGRATION_ENABLED=true`, mas a
integração e a proteção adicional contra duplicados exigem `DB_NAME=unidal_face_mobile`.

Após confirmar as diárias, tocar **Preparar apontamento da diária**, rever nomes,
produção em m², etapas, observações, intempérie e dupla jornada e confirmar. Data,
cliente, obra e equipa vêm da sessão/cadastro existente. Não há entrada/saída nem horas
calculadas: o campo legado obrigatório `horas` recebe zero por compatibilidade.
`FACE_ATTENDANCE_PROJETO_ID` deve indicar um projeto existente ativo (padrão 1, como
no formulário web atual); o serviço não cria projetos automaticamente.

O registo usa `registros_hora` e a equipa existente, alimentando os relatórios normais
desta base. O chefe é autor, mas só conta como trabalhador se estiver na equipa validada.
A revisão inclui intervenção de máquinas, opções de laser/pó/WS940C/YZ30,
manobrador apenas e quantidade. Os maquinistas são selecionados pelo nome na equipa
com diária validada; podem incluir o próprio responsável autorizado. A API recusa
manobradores externos à sessão. Transportes continuam no fluxo normal.
As regras existentes de dupla jornada entre obras são preservadas.

Cada sessão gera no máximo um apontamento. Registo, equipa e vínculo são gravados numa
transação. Repetir o mesmo pedido devolve o ID existente; após perda de resposta a app
consulta o resultado antes de repetir. No laboratório, o fluxo manual também bloqueia
os mesmos trabalhadores na mesma obra/data. Produção pode ser editada no fluxo normal,
mas o apontamento vinculado não permite mudar equipa, data, obra ou cliente nem eliminar
o registo. O vínculo preserva a origem facial para auditoria.

Testes automatizados usam SQLite. Concorrência em MySQL, prova de vida e validação com
mais participantes/dispositivos permanecem pendentes antes de qualquer produção.


### Intervenção de máquinas na revisão

Ativar **Intervenção de máquinas**, selecionar as opções e preencher empresa e m²
(ou quantidade de manobradores). Nas opções com maquinista, selecionar os nomes
validados; uma opção pode ter vários manobradores. As opções usam o formato normal
`intervencao_maquinas_opcoes`; não criam um cadastro separado nem exigem migração.
O responsável autorizado pode validar-se na própria sessão para lançar a sua diária.
Ter perfil facial não concede permissão para operar na obra: mantém-se a autorização
existente de administrador ou operador associado à obra.

Atualizar API e APK. Apontamentos já confirmados continuam apenas em consulta nesta
revisão; produção/opções podem ser corrigidas no fluxo normal respeitando a equipa
validada. Confirmar no ensaio que a mesma pessoa na equipa e nas opções conta uma diária.
