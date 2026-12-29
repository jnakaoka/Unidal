from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, DateTime, ForeignKey, Integer, String, Text

from app.database import Base


class VideoFormacao(Base):
    __tablename__ = "videos_formacao"

    id = Column(Integer, primary_key=True)
    categoria_id = Column(Integer, ForeignKey("documento_categorias.id"), nullable=False, index=True)
    titulo = Column(String(200), nullable=False)
    descricao = Column(Text, nullable=False, default="")
    ativo = Column(Boolean, nullable=False, default=True)
    url_externa = Column(String(2048), nullable=True)
    chave = Column(String(80), nullable=True, unique=True)
    tipo_mime = Column(String(30), nullable=True)
    tamanho = Column(Integer, nullable=True)
    criado_por = Column(Integer, ForeignKey("users.id"), nullable=False)
    criado_em = Column(DateTime(timezone=True), nullable=False, default=lambda: datetime.now(timezone.utc))
