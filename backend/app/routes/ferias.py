from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import or_
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies.auth import get_current_user, require_role
from app.models.ferias import Ferias, agora
from app.models.user import User

router = APIRouter(prefix="/ferias", tags=["Calendário de férias"])
ESTADOS_ABERTOS = ("pendente", "aprovada")


class PeriodoInput(BaseModel):
    data_inicio: date
    data_fim: date
    observacao: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def validar_periodo(self):
        if self.data_fim < self.data_inicio:
            raise ValueError("A data de fim não pode ser anterior à data de início.")
        self.observacao = self.observacao.strip()
        return self


class FeriasInput(PeriodoInput):
    usuario_id: int = Field(gt=0)


class DecisaoInput(BaseModel):
    estado: Literal["aprovada", "reprovada"]
    motivo: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def validar_motivo(self):
        self.motivo = self.motivo.strip()
        if self.estado == "reprovada" and not self.motivo:
            raise ValueError("Informe o motivo da recusa.")
        return self


def utilizador_ativo(user=Depends(get_current_user)):
    if not user.is_active:
        raise HTTPException(403, "Utilizador inativo.")
    return user


def admin_ativo(user=Depends(require_role("admin"))):
    return utilizador_ativo(user)


def e_admin(user):
    return bool(user.perfil and (user.perfil.nome or "").strip().lower() == "admin")


def e_chefe(user):
    return any(f.is_active and (f.codigo or "").strip().upper() == "CHEFE_EQUIPE" for f in (user.funcoes or []))


def pode_registar(user):
    return e_admin(user) or e_chefe(user)


def chefe_ou_admin(user=Depends(utilizador_ativo)):
    if not pode_registar(user):
        raise HTTPException(403, "Apenas chefes de equipa e administradores podem gerir o calendário.")
    return user


def chefe_ativo(user=Depends(utilizador_ativo)):
    if not e_chefe(user):
        raise HTTPException(403, "Apenas chefes de equipa podem registar ou editar pedidos.")
    return user


def privado(ferias, user):
    return e_admin(user) or user.id in (ferias.usuario_id, ferias.criado_por)


def representar(ferias, funcionario, user, nomes=None):
    detalhes = privado(ferias, user)
    nomes = nomes or {}
    return {
        "id": ferias.id,
        "usuario_id": ferias.usuario_id,
        "nome": funcionario.name,
        "empresa": funcionario.empresa,
        "funcionario_ativo": bool(funcionario.is_active),
        "data_inicio": ferias.data_inicio,
        "data_fim": ferias.data_fim,
        "estado": ferias.estado,
        "observacao": ferias.observacao if detalhes else None,
        "motivo_decisao": ferias.motivo_decisao if detalhes else None,
        "criado_por": ferias.criado_por if detalhes else None,
        "criado_por_nome": nomes.get(ferias.criado_por) if detalhes else None,
        "decidido_por_nome": nomes.get(ferias.decidido_por) if detalhes else None,
        "decidido_em": ferias.decidido_em if detalhes else None,
        "pode_editar": ferias.estado == "pendente" and e_chefe(user) and ferias.criado_por == user.id,
        "pode_cancelar": (e_admin(user) and ferias.estado in ESTADOS_ABERTOS) or (
            e_chefe(user) and ferias.criado_por == user.id and ferias.estado == "pendente"
        ),
    }


@router.get("/funcionarios")
def funcionarios(db: Session = Depends(get_db), user=Depends(chefe_ou_admin)):
    # Only the administrative calendar needs the employee directory.
    return [
        {"id": u.id, "nome": u.name, "empresa": u.empresa, "ativo": bool(u.is_active)}
        for u in db.query(User).order_by(User.name, User.id).all()
        if e_admin(user) or u.is_active
    ]


@router.get("/")
def listar(
    inicio: date, fim: date, incluir_encerradas: bool = False,
    db: Session = Depends(get_db), user=Depends(utilizador_ativo),
):
    if fim < inicio or (fim - inicio).days > 365:
        raise HTTPException(422, "Selecione um intervalo válido de até 366 dias.")
    query = db.query(Ferias, User).join(User, Ferias.usuario_id == User.id).filter(
        Ferias.data_inicio <= fim, Ferias.data_fim >= inicio,
    )
    if not pode_registar(user):
        query = query.filter(Ferias.usuario_id == user.id)
    elif not e_admin(user):
        # Chefs see the collective active calendar but only the history of
        # their own requests and their own vacations.
        query = query.filter(or_(
            Ferias.estado.in_(ESTADOS_ABERTOS),
            Ferias.criado_por == user.id,
            Ferias.usuario_id == user.id,
        ))
    if not incluir_encerradas:
        query = query.filter(Ferias.estado.in_(ESTADOS_ABERTOS))
    registros = query.order_by(Ferias.data_inicio, User.name, Ferias.id).all()
    ids = {i for f, _ in registros if privado(f, user) for i in (f.criado_por, f.decidido_por) if i is not None}
    nomes = dict(db.query(User.id, User.name).filter(User.id.in_(ids)).all()) if ids else {}
    return [representar(f, u, user, nomes) for f, u in registros]


def bloquear_funcionario(db, usuario_id):
    # All mutations for an employee acquire the same row lock first. MySQL
    # then serializes checks/inserts for overlapping periods for that employee.
    u = db.query(User).filter(User.id == usuario_id).with_for_update().populate_existing().first()
    if not u:
        raise HTTPException(404, "Funcionário não encontrado.")
    return u


def verificar_sobreposicao(db, usuario_id, dados, ignorar_id=None):
    query = db.query(Ferias).filter(
        Ferias.usuario_id == usuario_id, Ferias.estado.in_(ESTADOS_ABERTOS),
        Ferias.data_inicio <= dados.data_fim, Ferias.data_fim >= dados.data_inicio,
    )
    if ignorar_id is not None:
        query = query.filter(Ferias.id != ignorar_id)
    if query.with_for_update().first():
        raise HTTPException(409, "Já existe um pedido pendente ou férias aprovadas sobrepostas para este funcionário.")


def resultado_mutacao(db, ferias, funcionario, user):
    ids = {i for i in (ferias.criado_por, ferias.decidido_por) if i is not None}
    nomes = dict(db.query(User.id, User.name).filter(User.id.in_(ids)).all()) if ids else {}
    return representar(ferias, funcionario, user, nomes)


@router.post("/", status_code=201)
def agendar(dados: FeriasInput, db: Session = Depends(get_db), user=Depends(chefe_ativo)):
    funcionario = bloquear_funcionario(db, dados.usuario_id)
    if not funcionario.is_active:
        raise HTTPException(422, "Não é possível agendar férias para um funcionário inativo.")
    verificar_sobreposicao(db, funcionario.id, dados)
    ferias = Ferias(**dados.model_dump(), criado_por=user.id, alterado_por=user.id, estado="pendente")
    db.add(ferias)
    db.flush()
    resultado = resultado_mutacao(db, ferias, funcionario, user)
    db.commit()
    return resultado


def periodo_bloqueado(db, ferias_id):
    anterior = db.get(Ferias, ferias_id)
    if not anterior:
        raise HTTPException(404, "Período de férias não encontrado.")
    funcionario = bloquear_funcionario(db, anterior.usuario_id)
    ferias = db.query(Ferias).filter(Ferias.id == ferias_id).with_for_update().populate_existing().first()
    if not ferias:
        raise HTTPException(404, "Período de férias não encontrado.")
    return ferias, funcionario


def autorizar_edicao(ferias, user):
    if ferias.criado_por != user.id:
        raise HTTPException(403, "Só pode gerir os pedidos que registou.")
    if ferias.estado != "pendente":
        raise HTTPException(409, "Só os pedidos pendentes podem ser editados.")


@router.put("/{ferias_id}")
def editar(ferias_id: int, dados: PeriodoInput, db: Session = Depends(get_db), user=Depends(chefe_ativo)):
    ferias, funcionario = periodo_bloqueado(db, ferias_id)
    autorizar_edicao(ferias, user)
    verificar_sobreposicao(db, funcionario.id, dados, ignorar_id=ferias_id)
    ferias.data_inicio = dados.data_inicio
    ferias.data_fim = dados.data_fim
    ferias.observacao = dados.observacao
    ferias.alterado_por = user.id
    ferias.alterado_em = agora()
    resultado = resultado_mutacao(db, ferias, funcionario, user)
    db.commit()
    return resultado


@router.patch("/{ferias_id}/decisao")
def decidir(ferias_id: int, dados: DecisaoInput, db: Session = Depends(get_db), user=Depends(admin_ativo)):
    ferias, funcionario = periodo_bloqueado(db, ferias_id)
    if ferias.estado != "pendente":
        raise HTTPException(409, "Este pedido já foi decidido ou cancelado.")
    if dados.estado == "aprovada":
        if not funcionario.is_active:
            raise HTTPException(422, "Não é possível aprovar férias de um funcionário inativo.")
        verificar_sobreposicao(db, funcionario.id, ferias, ignorar_id=ferias_id)
    ferias.estado = dados.estado
    ferias.motivo_decisao = dados.motivo
    ferias.decidido_por = user.id
    ferias.decidido_em = agora()
    ferias.alterado_por = user.id
    ferias.alterado_em = agora()
    resultado = resultado_mutacao(db, ferias, funcionario, user)
    db.commit()
    return resultado


@router.delete("/{ferias_id}", status_code=204)
def cancelar(ferias_id: int, db: Session = Depends(get_db), user=Depends(chefe_ou_admin)):
    ferias, _ = periodo_bloqueado(db, ferias_id)
    if not e_admin(user):
        autorizar_edicao(ferias, user)
    if ferias.estado == "cancelada":
        return Response(status_code=204)
    if ferias.estado not in ESTADOS_ABERTOS:
        raise HTTPException(409, "Este pedido já foi encerrado.")
    ferias.estado = "cancelada"
    ferias.alterado_por = user.id
    ferias.alterado_em = agora()
    db.commit()
    return Response(status_code=204)
