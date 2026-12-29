# Gestão de viaturas Unidal

## Funcionalidades implementadas

| Funcionalidade observada na aplicação de referência | Implementação |
|---|---|
| Responsável, empresa, matrícula, data | Responsável selecionável entre utilizadores ativos; administrador autenticado por omissão; empresa e matrícula vêm do cadastro único; data da verificação |
| Quilometragem, revisão por data/km | Leitura rápida com data, histórico e alertas de revisão; validação cronológica e cancelamento |
| Seguro, inspeção, extintor, primeiros socorros | Datas de validade; mês/ano para extintor e kit; seguro usa o campo existente |
| Cartões combustível/portagens, incluindo DKV, EDC, Via Verde, Galp Frota, Repsol, BP, Cepsa e Prio | Cadastro existente com qualquer emissor; cartões associados carregados automaticamente; presentes/em falta/por verificar; cartão cadastrado adicional pode ser assinalado ou removido como divergência; ligação para gerir associações; snapshot da associação e histórico |
| Lista de documentação e segurança | Oito itens SIM/NÃO/por verificar; marcar todos SIM; totais de confirmados, faltas e pendentes |
| Observações e fotografias de danos | Texto e até 8 imagens por verificação; JPEG/PNG/WebP até 8 MB de entrada; JPEG redimensionado no servidor, sem EXIF |
| Marcações, oficina/inspeção/revisão, adicionar/remover | Marcações associadas ou independentes; data, hora, descrição, edição, conclusão, cancelamento e exportação ICS com lembrete um dia antes |
| Guardar e partilhar PDF | PDF gerado no servidor com os dados da verificação, cartões, observações, marcações e fotografias; partilha nativa quando suportada e download como alternativa |
| Eliminar verificação | Cancelamento lógico para preservar o histórico |
| Frota, pesquisar matrícula/marca, filtros, criar viatura | Registo único das viaturas existentes e novas; empresa, tipo, descrição, atividade, verificação e estado |
| Quilometragem rápida, inspeções, faltas e histórico | Separadores com filtros por viatura/data; prioridade das faltas e alertas |
| Exportação Excel | XLSX com folhas Frota, Verificações, Quilometragem, Marcações e Faltas e alertas |

O módulo web e todas as rotas/API, incluindo fotografias e exportações, são exclusivamente para utilizadores ativos com perfil admin.
Não é feito nenhum cadastro paralelo de viaturas/cartões. A lista histórica de cartões de uma nova verificação retroativa considera o fim da data escolhida; uma edição conserva o snapshot original. A alteração real de uma associação continua no Controle de cartões, de modo que não se crie um histórico paralelo.

## Regras adotadas

- Alertas visíveis no menu Notificações: vencimentos em 30 dias ou menos, revisão a 1.000 km ou menos, marcações em até 7 dias, faltas e divergências. Informações em falta aparecem no módulo, mas não contam como notificação urgente ou de atenção.
- Cancelar uma verificação cancela apenas a sua leitura e marcações ainda agendadas. Não desfaz automaticamente as validades correntes (poderiam ter sido corrigidas depois); rever estes dados no cadastro da viatura quando necessário. Marcações concluídas são preservadas.
- Leituras na mesma data são admitidas; as de datas diferentes devem ser cronologicamente coerentes. A leitura corrente é a de data mais recente, seguida do maior km.
- Exportar Excel inclui toda a frota e respetivo histórico, incluindo cancelamentos. O ficheiro ICS inclui um lembrete para o calendário do destinatário; não envia emails, SMS nem push.
- As viaturas antigas aparecem imediatamente, com a empresa e demais campos novos por preencher. A matrícula e os cartões existentes não são duplicados nem alterados na migração.
- Apenas funcionalidades observadas no site de referência foram comparadas; comportamentos não acessíveis sem gravar dados nesse site poderão exigir validação complementar.

## Integração e testes

A migração `c5a7f0831e2d` parte de `a72c4e9b6100` e cria cinco tabelas `frota_*` novas, sem alterar tabelas existentes. Após integrar branches independentes com outras migrações, verificar `alembic heads` e criar uma revisão de merge se existir mais de uma head antes de aplicar `alembic upgrade head`.

A base MySQL de teste deve ser usada antes da integração em produção. Fazer backup antes da migração, incluindo as novas fotografias armazenadas em BLOB no MySQL. Downgrade elimina apenas as novas tabelas (e os dados nelas guardados), portanto não é uma estratégia de recuperação após utilização real.

Instalar as dependências atualizadas do backend (Pillow e ReportLab) e reconstruir o frontend. Executar `pytest -q tests` e `npm run build` em frontend. Validar visualmente em computador e telemóvel, testar PDF e a abertura dos lembretes no calendário escolhido. A partilha nativa depende do navegador e de HTTPS.
