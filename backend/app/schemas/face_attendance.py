from app.schemas.registro_hora import IntervencaoMaquinasOpcoes
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, AwareDatetime


class LocationFix(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra='forbid')
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    accuracy_m: float = Field(gt=0, le=10000)
    timestamp: AwareDatetime
    mocked: bool = False


class SiteConfig(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False, extra='forbid')
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)
    radius_m: float = Field(ge=10, le=1000)
    max_accuracy_m: float = Field(ge=1, le=100)
    leader_ids: list[int] = Field(default_factory=list, max_length=100)


class SessionCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    id: UUID
    obra_id: int = Field(gt=0)


class SessionComplete(BaseModel):
    model_config = ConfigDict(extra='forbid')
    capture_ids: list[UUID] = Field(min_length=1, max_length=500)


class ApontamentoMember(BaseModel):
    model_config = ConfigDict(extra='forbid')
    user_id: int = Field(gt=0)
    intemperie: bool = False
    double_journey: bool = False


class ApontamentoCreate(BaseModel):
    model_config = ConfigDict(extra='forbid')
    equipa: list[ApontamentoMember] = Field(min_length=1, max_length=500)
    metros_quadrados: str = Field(default='', max_length=255)
    preparacao: bool = False
    bruto: bool = False
    colagem: bool = False
    acabamento: bool = False
    serragem: bool = False
    coli: bool = False
    optipav: bool = False
    double_journey_lider: bool = False
    observacao: str = Field(default='', max_length=5000)
    intervencao_maquinas: bool = False
    intervencao_maquinas_opcoes: IntervencaoMaquinasOpcoes | None = None
