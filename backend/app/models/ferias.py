from datetime import datetime, timezone

from sqlalchemy import CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, Text

from app.database import Base


def agora():
    return datetime.now(timezone.utc)


class Ferias(Base):
    __tablename__ = "ferias"
    __table_args__ = (
        CheckConstraint("data_fim >= data_inicio", name="ck_ferias_datas"),
        CheckConstraint("estado IN ('pendente', 'aprovada', 'reprovada', 'cancelada')", name="ck_ferias_estado"),
        Index("ix_ferias_usuario_periodo", "usuario_id", "data_inicio", "data_fim"),
        Index("ix_ferias_periodo", "data_inicio", "data_fim"),
    )

    id = Column(Integer, primary_key=True)
    usuario_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    data_inicio = Column(Date, nullable=False)
    data_fim = Column(Date, nullable=False)
    observacao = Column(Text, nullable=False, default="")
    estado = Column(String(16), nullable=False, default="pendente")
    motivo_decisao = Column(Text, nullable=False, default="")
    decidido_por = Column(Integer, ForeignKey("users.id"), nullable=True)
    decidido_em = Column(DateTime(timezone=True), nullable=True)
    criado_por = Column(Integer, ForeignKey("users.id"), nullable=False)
    alterado_por = Column(Integer, ForeignKey("users.id"), nullable=False)
    criado_em = Column(DateTime(timezone=True), nullable=False, default=agora)
    alterado_em = Column(DateTime(timezone=True), nullable=False, default=agora)
