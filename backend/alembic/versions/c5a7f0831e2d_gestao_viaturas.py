"""Add operational fleet registry, inspections, odometer, appointments and photos."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.mysql import MEDIUMBLOB

revision = "c5a7f0831e2d"
down_revision = "a72c4e9b6100"
branch_labels = None
depends_on = None


def fk(table, name, nullable=False, **kw):
    return sa.Column(name, sa.Integer(), sa.ForeignKey(f"{table}.id", ondelete="RESTRICT"), nullable=nullable, **kw)


def upgrade():
    op.create_table("frota_dados",
        fk("veiculos", "veiculo_id", primary_key=True),
        sa.Column("empresa", sa.String(120)),
        sa.Column("revisao_data", sa.Date()),
        sa.Column("revisao_km", sa.Integer()),
        sa.Column("inspecao_validade", sa.Date()),
        sa.Column("extintor_validade", sa.Date()),
        sa.Column("kit_validade", sa.Date()))
    op.create_table("frota_verificacoes",
        sa.Column("id", sa.Integer(), primary_key=True),
        fk("veiculos", "veiculo_id"), sa.Column("data", sa.Date(), nullable=False),
        fk("users", "responsavel_id"), sa.Column("responsavel_nome", sa.String(255), nullable=False),
        fk("users", "alterado_por"),
        sa.Column("empresa", sa.String(120)),
        sa.Column("matricula", sa.String(20), nullable=False),
        sa.Column("descricao", sa.String(255)), sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("km", sa.Integer()), sa.Column("revisao_data", sa.Date()),
        sa.Column("revisao_km", sa.Integer()), sa.Column("seguro_validade", sa.Date()),
        sa.Column("inspecao_validade", sa.Date()), sa.Column("extintor_validade", sa.Date()),
        sa.Column("kit_validade", sa.Date()),
        sa.Column("itens", sa.JSON(), nullable=False), sa.Column("cartoes", sa.JSON(), nullable=False),
        sa.Column("observacao", sa.Text(), nullable=False),
        sa.Column("cancelada", sa.Boolean(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False),
        sa.Column("alterado_em", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_frota_verificacoes_veiculo_data", "frota_verificacoes", ["veiculo_id", "data", "id"])
    op.create_table("frota_km",
        sa.Column("id", sa.Integer(), primary_key=True), fk("veiculos", "veiculo_id"),
        fk("users", "usuario_id"), sa.Column("usuario_nome", sa.String(255), nullable=False),
        fk("frota_verificacoes", "verificacao_id", nullable=True, unique=True),
        sa.Column("data", sa.Date(), nullable=False), sa.Column("km", sa.Integer(), nullable=False),
        sa.Column("cancelado", sa.Boolean(), nullable=False),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_frota_km_veiculo_data", "frota_km", ["veiculo_id", "data", "id"])
    op.create_table("frota_marcacoes",
        sa.Column("id", sa.Integer(), primary_key=True), fk("veiculos", "veiculo_id"),
        fk("frota_verificacoes", "verificacao_id", nullable=True),
        sa.Column("tipo", sa.String(30), nullable=False),
        sa.Column("descricao", sa.String(500), nullable=False),
        sa.Column("data", sa.Date(), nullable=False), sa.Column("hora", sa.Time()),
        sa.Column("estado", sa.String(20), nullable=False),
        fk("users", "criado_por"), fk("users", "alterado_por"),
        sa.Column("criado_em", sa.DateTime(timezone=True), nullable=False))
    op.create_index("ix_frota_marcacoes_veiculo_id", "frota_marcacoes", ["veiculo_id"])
    op.create_index("ix_frota_marcacoes_verificacao_id", "frota_marcacoes", ["verificacao_id"])
    op.create_table("frota_fotos",
        sa.Column("id", sa.Integer(), primary_key=True),
        fk("frota_verificacoes", "verificacao_id"),
        sa.Column("conteudo", sa.LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), nullable=False))
    op.create_index("ix_frota_fotos_verificacao_id", "frota_fotos", ["verificacao_id"])


def downgrade():
    for table in ("frota_fotos", "frota_marcacoes", "frota_km", "frota_verificacoes", "frota_dados"):
        op.drop_table(table)
