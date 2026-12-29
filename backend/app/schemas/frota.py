from datetime import date, time
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.schemas.veiculo import VeiculoCreate

EMPRESAS = ("UNIDAL", "UNISOL", "HPR", "HPNC", "ARUNCA", "FLORIDAMPLITUDE")
CHECKLIST = {
    "dua": ("Documentação", "Documento Único Automóvel (DUA)"),
    "seguro": ("Documentação", "Certificado de seguro / carta verde"),
    "inspecao": ("Documentação", "Comprovativo de inspeção"),
    "declaracao": ("Documentação", "Declaração amigável de acidente"),
    "extintor": ("Segurança", "Extintor"),
    "kit": ("Segurança", "Kit de primeiros socorros"),
    "colete": ("Segurança", "Colete refletor"),
    "triangulo": ("Segurança", "Triângulo de sinalização"),
}


class Validades(BaseModel):
    revisao_data: date | None = None
    revisao_km: int | None = Field(default=None, ge=0, le=9_999_999)
    seguro_validade: date | None = None
    inspecao_validade: date | None = None
    extintor_validade: date | None = None
    kit_validade: date | None = None


class ViaturaInput(VeiculoCreate, Validades):
    empresa: str | None = Field(default=None, max_length=120)
    ativo: bool = True

    @model_validator(mode="after")
    def empresa_valida(self):
        if self.empresa is not None:
            self.empresa = self.empresa.strip().upper() or None
            if self.empresa and self.empresa not in EMPRESAS:
                raise ValueError("Selecione uma empresa da Unidal.")
        # Keep the existing insurance field as the sole source.
        if self.seguro_validade is not None and self.seguro_vencimento is not None and self.seguro_validade != self.seguro_vencimento:
            raise ValueError("As validades do seguro não coincidem.")
        if self.seguro_validade is not None:
            self.seguro_vencimento = self.seguro_validade
        return self


class KmInput(BaseModel):
    data: date
    km: int = Field(ge=0, le=9_999_999)


class CartaoVerificado(BaseModel):
    cartao_id: int | None = Field(default=None, gt=0)
    presente: bool | None = None
    emissor: str | None = Field(default=None, max_length=80)
    ultimos_quatro: str | None = Field(default=None, pattern=r"^\d{4}$")

    @model_validator(mode="after")
    def validar(self):
        if self.cartao_id is None:
            self.emissor = (self.emissor or "").strip()
            if not self.emissor:
                raise ValueError("Indique o emissor do cartão adicional.")
            if self.presente is not True:
                raise ValueError("Um cartão adicional tem de estar presente.")
        return self


class MarcacaoInput(BaseModel):
    id: int | None = Field(default=None, gt=0)
    tipo: Literal["revisao", "oficina", "inspecao", "seguro", "outro"]
    descricao: str = Field(default="", max_length=500)
    data: date
    hora: time | None = None


class MarcacaoUpdate(MarcacaoInput):
    estado: Literal["agendada", "concluida", "cancelada"] = "agendada"


class VerificacaoInput(Validades):
    responsavel_id: int | None = Field(default=None, gt=0)
    veiculo_id: int = Field(gt=0)
    data: date
    km: int | None = Field(default=None, ge=0, le=9_999_999)
    itens: dict[str, bool | None] = Field(default_factory=dict)
    cartoes: list[CartaoVerificado] = Field(default_factory=list, max_length=30)
    observacao: str = Field(default="", max_length=5000)
    marcacoes: list[MarcacaoInput] = Field(default_factory=list, max_length=15)
    remover_fotos: list[int] = Field(default_factory=list, max_length=8)

    @model_validator(mode="after")
    def validar(self):
        if set(self.itens) - set(CHECKLIST):
            raise ValueError("Item de verificação desconhecido.")
        self.itens = {k: self.itens.get(k) for k in CHECKLIST}
        ids = [c.cartao_id for c in self.cartoes if c.cartao_id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("Cartão repetido na verificação.")
        ids = [m.id for m in self.marcacoes if m.id is not None]
        if len(set(ids)) != len(ids):
            raise ValueError("Marcação repetida na verificação.")
        return self
