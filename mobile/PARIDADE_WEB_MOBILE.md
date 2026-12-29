# Funcionalidades nativas alinhadas com o web

Referência auditada: rotas ativas de `frontend/src/App.tsx`, Sidebar, páginas e contratos
FastAPI da main `8b021b1da0e94969647553f6ade1163a03c8fffa`. Não são usadas páginas web
no menu novo. O reconhecimento facial continua exclusivo do mobile, complementar ao
Registo de Trabalho e sujeito aos bloqueios do piloto existentes.

## Cobertura implementada no código

| Módulo | Fluxos nativos | Acesso |
| --- | --- | --- |
| Resumo | Consulta dos próprios registos ou de todos para admin; resumo calculado | Perfis existentes |
| Registo de Trabalho | Listar, pesquisar, filtrar, criar, editar; equipa por nome, intempérie, dupla jornada, etapas, observações, intervenção e múltiplos maquinistas, veículo/máquinas transportadas e origem/destino detalhados | Admin; operador/motorista nos próprios registos; eliminação só admin |
| Obras e Produção | Período, responsável, cliente, obra, empresa, etapas e opções de máquina; ordenação, paginação, resumo separado de trabalhadores/manobradores, PDF e CSV | Admin |
| Motoristas | Transporte, veículo, máquina, origem/destino, matrícula, quilómetros, filtros, PDF/CSV | Admin |
| Dias Trabalhados | Resultado da API existente: dias, obras por dia, dupla jornada, intempéries, período, PDF/CSV | Admin |
| Utilizadores | Criar, editar, ativar/desativar, perfil, funções operacionais, eliminar e redefinir palavra-passe pela API existente | Admin |
| Clientes / Obras / Máquinas | Cadastro, pesquisa, consulta e edição; estado ativo onde existe; eliminação de clientes/obras segundo API | Admin |
| Documentos | Categorias autorizadas, publicar ficheiro, consultar versões, descarregar versão, nova versão e arquivar | Leitura conforme categoria; gestão admin |
| Categorias de documentos | Criar/editar visibilidade por todos, perfis, utilizadores ou admin | Admin |
| Notificações | Listagem paginada, alterações, marcar leitura e histórico do apontamento | Admin |
| Ocorrências | Criar, consultar próprias, escolher funcionário/chefe/testemunhas por nome; editar/eliminar conforme API | Admin ou operador com função ativa; edição/eliminação só admin |
| Armazém | Catálogo, tamanhos, estoque físico/reservado/disponível, entrada, ajuste com motivo, edição de material | Admin / responsável de estaleiro; consulta também chefe |
| Pedidos de materiais | Criar vários itens, preparar item com substituição/tamanho/motivo, conclusão parcial e consulta de movimentos | Pedido: admin/chefe; preparação e movimentos: admin/responsável |
| Controlo de cartões | Criar/editar cartão, estado, validade e alerta até dois meses; veículos, seguros, associações, transferência, desassociação e históricos | Admin |
| Veículo / Condutor | Selecionar condutor existente, associar, transferir, desassociar e histórico | Admin |
| Palavra-passe | Alterar própria e redefinição administrativa | Perfis existentes; redefinição só admin |

As mesmas APIs guardam os mesmos dados. Não existe base mobile paralela em produção,
nem importação automática dos dados fictícios do laboratório. A política do menu aceita
as funções ativas CHEFE_EQUIPE e RESPONSAVEL_ESTALEIRO, para além dos perfis. Ocultar
botões não substitui autorização: mantêm-se as verificações existentes no servidor.
Esta alteração não amplia permissões das rotas legadas nem altera o backend de produção.

## Organização e verificações

`src/native/modules.ts` descreve campos/ações; `NativeModuleScreen` e `Fields` usam
componentes React Native, sem HTML/WebView, com pesquisa de nomes, erros explícitos,
confirmação de gravação e bloqueio de duplo toque. As ações auxiliares partilham a
política do respetivo módulo. A documentação é cobertura de implementação, não um
certificado de homologação de todos os fluxos num dispositivo real.

O registo facial confirmado continua protegido pelo backend: não se pode alterar por
edição manual a identidade da equipa, obra/data/cliente nem eliminar o vínculo. A edição
nativa normal permite corrigir produção e máquinas respeitando essa validação.

Não reproduzir as estatísticas fictícias do dashboard antigo: o resumo mobile é calculado
sobre os registos reais devolvidos pela API. CSV/PDF usam o conjunto filtrado completo,
não apenas a página visível. O relatório de dias usa o cálculo canónico do servidor;
o de produção separa maquinistas da restante equipa, como o web. Impressão/partilha
usa os recursos nativos do dispositivo. Downloads autenticados reutilizam a renovação
de sessão da API; o token não é colocado na URL.

Testes em mobile:

```bash
npm ci
npx tsc --noEmit
node --test tests/*.test.cjs
```

Na raiz, com dependências Python/Node instaladas:

```bash
PYTHONPATH=backend python -m pytest --noconftest backend/tests/test_mobile_contracts.py -q
```

O teste cruza os payloads realmente serializados de 13 formulários com os modelos
Pydantic existentes. O teste de rotas sinaliza adições ao App web sem correspondência
nativa; o teste não prova sozinho a paridade de cada nova ação dentro de uma página.
Alterações futuras em campos/regras/ações também precisam rever o catálogo e testes.

## Atualização e homologação

Preservar configurações locais e o perfil EAS; atualizar dependências e gerar APK novo.
Foram adicionados expo-document-picker, expo-file-system, expo-sharing e expo-print,
compatíveis com SDK 54. Não usar apenas reload de um APK antigo, pois faltam os módulos
nativos. Não há migração adicional da base nesta alteração mobile.

A base usada deve ter o schema completo do sistema web. Não executar bootstrap, restore
ou upgrade automático na base real para testar o mobile. O laboratório mantém API e
credenciais isoladas; os novos módulos usam a API configurada da própria instalação.
Flags do piloto permanecem desativadas em produção até ao procedimento aprovado.

Homologar no APK com admin, operador, motorista, chefe e responsável de estaleiro:
criar/editar apontamento completo, materiais com tamanhos/substituição/parcial, categoria
restrita e versões de ficheiro, transferência/desassociação e seguro/validade, relatórios
com legados e perdas de ligação. Validar PDFs, seleção e partilha no Android físico.
Nenhuma publicação, migração ou acesso à base de produção foi realizado por esta entrega.

## Módulos adicionais integrados em 29/12/2026

| Módulo | Mobile nativo | Permissões da API |
|---|---|---|
| Vídeos de formação | Lista, publicação por link/ficheiro, edição/ativação, reprodução autenticada e abertura de links HTTPS | Leitura por categoria; gestão administrativa |
| Férias | Calendário mensal com nomes e estados, pesquisa/período, pedidos, edição, decisão e cancelamento | Chefes ativos pedem; administrativo decide; restantes consultam apenas os próprios períodos |
| Frota | Cadastro existente, validades, cartões e associações, quilometragem, verificações, fotografias, marcações, alertas, PDF/Excel/ICS | Exclusivo de administradores ativos |

As verificações usam três estados (por verificar/presente/em falta). Na nova verificação, o botão de carregar cartões consulta as associações da viatura na data indicada; a edição mantém o snapshot histórico. As fotos existentes podem ser consultadas e retiradas; as novas são enviadas em multipart. A API valida limites e permissões.

É necessário gerar e instalar um novo APK: foi adicionado `expo-video` compatível com SDK 54. A publicação do backend/frontend não atualiza o APK instalado. Validar reprodução, seleção de fotografias, partilha de ficheiros e calendário num dispositivo antes da distribuição geral. Os testes automatizados não substituem esta validação.
