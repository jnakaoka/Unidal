# Vídeos educativos — Documentos e Formação

A página `/documentos` tem duas secções: Documentos e Vídeos educativos.
As categorias e respetivas permissões são partilhadas entre as secções.
Os administradores podem criar/editar categorias, publicar vídeos, alterar
título, descrição, categoria e link, e ativar/desativar publicações.
Os restantes utilizadores só veem vídeos ativos das categorias autorizadas.

## Origem e armazenamento

- **Link externo:** URL HTTPS; o navegador abre a página de origem num novo
  separador. A Unidal controla a visibilidade do link, mas não garante a
  privacidade nem revoga o acesso ao vídeo no serviço externo.
- **Ficheiro:** MP4 ou WebM; o servidor verifica a assinatura do contentor,
  o tamanho e a extensão, sem transcodificar. Recomenda-se MP4 H.264/AAC.
  O leitor autentica o pedido pela API e carrega o ficheiro por inteiro antes
  de reproduzir. Vídeos longos devem ser publicados por link.

Por padrão, os carregamentos têm limite de 50 MiB, ajustável através de
`VIDEOS_FORMACAO_MAX_MB` (1–90). Confirme o limite de corpo do pedido do
proxy/Cloudflare, incluindo o overhead do formulário multipart. Os vídeos são
guardados em `VIDEOS_FORMACAO_DIR` (por padrão
`/app/data/videos-formacao`), dentro do volume persistente de dados existente.
Incluir esta pasta nos backups, além da base de dados. Desativar uma publicação
não elimina o ficheiro; para substituir o conteúdo carregado, publique a nova
versão como outro vídeo e desative a anterior.

## Integração

1. Confirmar o novo head Alembic após integrar a branch de reconhecimento facial
   (criar uma revisão de merge se necessário).
2. Fazer backup da base e dos ficheiros persistentes.
3. Aplicar a migração Alembic `a6c34e29b715` pelo procedimento de deploy habitual.
   Ela cria uma tabela nova sem modificar os documentos existentes.
4. Reconstruir/publicar frontend e backend.
5. Validar um administrador, um operador e um motorista, com pelo menos uma
   categoria restrita. Testar um link, um MP4 pequeno, a pesquisa e a ativação/
   desativação. Verificar os limites e a reprodução no telemóvel.

Testes automatizados: `pytest tests/test_videos_formacao.py` (SQLite isolado).
