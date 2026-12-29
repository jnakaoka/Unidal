"""Vídeos educativos com acesso por categoria."""
from alembic import op
import sqlalchemy as sa

revision = "a6c34e29b715"
down_revision = "d26c12290100"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "videos_formacao",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("categoria_id", sa.Integer(), sa.ForeignKey("documento_categorias.id"), nullable=False),
        sa.Column("titulo", sa.String(200), nullable=False),
        sa.Column("descricao", sa.Text(), nullable=False),
        sa.Column("ativo", sa.Boolean(), nullable=False),
        sa.Column("url_externa", sa.String(2048)),
        sa.Column("chave", sa.String(80), unique=True),
        sa.Column("tipo_mime", sa.String(30)),
        sa.Column("tamanho", sa.Integer()),
        sa.Column("criado_por", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_videos_formacao_categoria_id", "videos_formacao", ["categoria_id"])


def downgrade():
    op.drop_table("videos_formacao")
