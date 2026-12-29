"""Calendário de férias dos funcionários."""
from alembic import op
import sqlalchemy as sa

revision = "b48d91c73e6f"
down_revision = "a72c4e9b6100"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "ferias",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("usuario_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("data_inicio", sa.Date(), nullable=False),
        sa.Column("data_fim", sa.Date(), nullable=False),
        sa.Column("observacao", sa.Text(), nullable=False),
        sa.Column("estado", sa.String(16), nullable=False),
        sa.Column("motivo_decisao", sa.Text(), nullable=False),
        sa.Column("decidido_por", sa.Integer(), sa.ForeignKey("users.id"), nullable=True),
        sa.Column("decidido_em", sa.DateTime(timezone=True), nullable=True),
        sa.Column("criado_por", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("alterado_por", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("alterado_em", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("data_fim >= data_inicio", name="ck_ferias_datas"),
        sa.CheckConstraint("estado IN ('pendente', 'aprovada', 'reprovada', 'cancelada')", name="ck_ferias_estado"),
    )
    op.create_index("ix_ferias_usuario_periodo", "ferias", ["usuario_id", "data_inicio", "data_fim"])
    op.create_index("ix_ferias_periodo", "ferias", ["data_inicio", "data_fim"])


def downgrade():
    op.drop_table("ferias")
