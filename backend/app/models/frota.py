"""Operational fleet data linked to the existing vehicle/driver/card registry."""
from datetime import datetime, timezone

from sqlalchemy import Boolean, Column, Date, DateTime, ForeignKey, Index, Integer, JSON, LargeBinary, String, Text, Time
from sqlalchemy.dialects.mysql import MEDIUMBLOB

from app.database import Base


def agora():
    return datetime.now(timezone.utc)


class FrotaDados(Base):
    __tablename__ = "frota_dados"
    veiculo_id = Column(Integer, ForeignKey("veiculos.id", ondelete="RESTRICT"), primary_key=True)
    empresa = Column(String(120), nullable=True)
    revisao_data = Column(Date, nullable=True)
    revisao_km = Column(Integer, nullable=True)
    inspecao_validade = Column(Date, nullable=True)
    extintor_validade = Column(Date, nullable=True)
    kit_validade = Column(Date, nullable=True)


class FrotaVerificacao(Base):
    __tablename__ = "frota_verificacoes"
    __table_args__ = (Index("ix_frota_verificacoes_veiculo_data", "veiculo_id", "data", "id"),)
    id = Column(Integer, primary_key=True)
    veiculo_id = Column(Integer, ForeignKey("veiculos.id", ondelete="RESTRICT"), nullable=False)
    data = Column(Date, nullable=False)
    responsavel_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    responsavel_nome = Column(String(255), nullable=False)
    alterado_por = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    empresa = Column(String(120), nullable=True)
    matricula = Column(String(20), nullable=False)
    descricao = Column(String(255), nullable=True)
    tipo = Column(String(30), nullable=False)
    km = Column(Integer, nullable=True)
    revisao_data = Column(Date, nullable=True)
    revisao_km = Column(Integer, nullable=True)
    seguro_validade = Column(Date, nullable=True)
    inspecao_validade = Column(Date, nullable=True)
    extintor_validade = Column(Date, nullable=True)
    kit_validade = Column(Date, nullable=True)
    itens = Column(JSON, nullable=False)
    cartoes = Column(JSON, nullable=False)
    observacao = Column(Text, nullable=False, default="")
    cancelada = Column(Boolean, nullable=False, default=False)
    criado_em = Column(DateTime(timezone=True), nullable=False, default=agora)
    alterado_em = Column(DateTime(timezone=True), nullable=False, default=agora)


class FrotaKm(Base):
    __tablename__ = "frota_km"
    __table_args__ = (Index("ix_frota_km_veiculo_data", "veiculo_id", "data", "id"),)
    id = Column(Integer, primary_key=True)
    veiculo_id = Column(Integer, ForeignKey("veiculos.id", ondelete="RESTRICT"), nullable=False)
    usuario_id = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    usuario_nome = Column(String(255), nullable=False)
    verificacao_id = Column(Integer, ForeignKey("frota_verificacoes.id", ondelete="RESTRICT"), nullable=True, unique=True)
    data = Column(Date, nullable=False)
    km = Column(Integer, nullable=False)
    cancelado = Column(Boolean, nullable=False, default=False)
    criado_em = Column(DateTime(timezone=True), nullable=False, default=agora)


class FrotaMarcacao(Base):
    __tablename__ = "frota_marcacoes"
    id = Column(Integer, primary_key=True)
    veiculo_id = Column(Integer, ForeignKey("veiculos.id", ondelete="RESTRICT"), nullable=False, index=True)
    verificacao_id = Column(Integer, ForeignKey("frota_verificacoes.id", ondelete="RESTRICT"), nullable=True, index=True)
    tipo = Column(String(30), nullable=False)
    descricao = Column(String(500), nullable=False)
    data = Column(Date, nullable=False)
    hora = Column(Time, nullable=True)
    estado = Column(String(20), nullable=False, default="agendada")
    criado_por = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    alterado_por = Column(Integer, ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    criado_em = Column(DateTime(timezone=True), nullable=False, default=agora)


class FrotaFoto(Base):
    __tablename__ = "frota_fotos"
    id = Column(Integer, primary_key=True)
    verificacao_id = Column(Integer, ForeignKey("frota_verificacoes.id", ondelete="RESTRICT"), nullable=False, index=True)
    # JPEG resized on the server; MEDIUMBLOB on MySQL permits images > 64 KiB.
    conteudo = Column(LargeBinary().with_variant(MEDIUMBLOB(), "mysql"), nullable=False)
