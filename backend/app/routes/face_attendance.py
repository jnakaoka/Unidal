import os
from datetime import timedelta
from uuid import UUID
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile
from pydantic import ValidationError
from sqlalchemy.orm import Session
from app.database import get_db
from app.dependencies.auth import get_current_user
from app.models.face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture
from app.models.obra import Obra
from app.models.user import User
from app.schemas.face_attendance import LocationFix, SiteConfig, SessionCreate, SessionComplete
from app.services import face_attendance as service
from app.services.face_engine import FaceEngine, get_face_engine
from app.routes.face_profile import require_face_feature_enabled, _read_face_image, _run_face_engine

from app.services import face_rollout as rollout

router = APIRouter()


def require_attendance_actor(actor: User = Depends(get_current_user)):
    require_face_feature_enabled()
    if not rollout.attendance_enabled():
        raise HTTPException(503, 'Marcações faciais experimentais desativadas.')
    if not actor.is_active or not actor.perfil or not actor.perfil.is_active or actor.perfil.nome.strip().lower() not in {'admin', 'operador'}:
        raise HTTPException(403, 'Acesso reservado aos responsáveis autorizados.')
    rollout.require_actor(actor)
    return actor


@router.get('/sites')
def sites(db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    rows = db.query(FaceAttendanceSite, Obra).join(Obra, Obra.id == FaceAttendanceSite.obra_id).order_by(Obra.nome).all()
    return [dict(obra_id=s.obra_id, name=o.nome, latitude=s.latitude, longitude=s.longitude,
                 radius_m=s.radius_m, max_accuracy_m=s.max_accuracy_m, leader_ids=s.leader_ids)
            for s, o in rows if rollout.site_allowed(s.obra_id) and (service.admin(actor) or actor.id in s.leader_ids)]


@router.get('/configuration')
def configuration(db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    if not service.admin(actor):
        raise HTTPException(403, 'Apenas administradores configuram as obras.')
    return dict(obras=[dict(id=o.id, name=o.nome) for o in db.query(Obra).order_by(Obra.nome).all() if rollout.site_allowed(o.id)],
                leaders=[dict(id=u.id, name=u.name, empresa=u.empresa) for u in db.query(User).filter(User.is_active.is_(True)).all()
                         if rollout.actor_allowed(u.id) and u.perfil and u.perfil.is_active and u.perfil.nome.strip().lower() in {'admin', 'operador'}])


@router.put('/sites/{obra_id}')
def configure_site(obra_id: int, payload: SiteConfig, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    if not service.admin(actor):
        raise HTTPException(403, 'Apenas administradores configuram as obras.')
    rollout.require_site(obra_id)
    if not db.get(Obra, obra_id):
        raise HTTPException(404, 'Obra não encontrada.')
    if payload.max_accuracy_m >= payload.radius_m:
        raise HTTPException(422, 'A precisão máxima deve ser menor que o raio da obra.')
    for user_id in set(payload.leader_ids):
        if not rollout.actor_allowed(user_id):
            raise HTTPException(422, 'Responsável fora do piloto facial.')
        user = db.get(User, user_id)
        if not user or not user.is_active or not user.perfil or not user.perfil.is_active or user.perfil.nome.strip().lower() not in {'admin', 'operador'}:
            raise HTTPException(422, 'Responsável inválido ou inativo.')
    row = db.query(FaceAttendanceSite).filter_by(obra_id=obra_id).with_for_update().populate_existing().first()
    if not row:
        row = FaceAttendanceSite(obra_id=obra_id)
        db.add(row)
    for key, value in payload.model_dump().items():
        setattr(row, key, value)
    row.updated_by = actor.id
    row.updated_at = service.now()
    db.commit()
    return {'configured': True}


@router.get('/employees')
def employees(q: str = Query(min_length=2, max_length=100), session_id: UUID = Query(),
              db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    row = service.session_for(db, session_id, actor)
    service.require_open(row)
    return service.employees(db, q)


@router.get('/sessions')
def sessions(db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    rows = db.query(FaceAttendanceSession).filter_by(leader_id=actor.id, status='open', kind='diaria').filter(
        FaceAttendanceSession.expires_at > service.now()).order_by(FaceAttendanceSession.started_at.desc()).all()
    return [service.snapshot(db, r) for r in rows
            if rollout.site_allowed(r.obra_id) and (service.admin(actor) or actor.id in (db.get(FaceAttendanceSite, r.obra_id).leader_ids))]


@router.get('/history')
def history(db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    rows = db.query(FaceAttendanceSession).filter_by(leader_id=actor.id, status='completed', kind='diaria').order_by(
        FaceAttendanceSession.completed_at.desc()).limit(20).all()
    return [service.snapshot(db, r) for r in rows
            if rollout.site_allowed(r.obra_id) and (service.admin(actor) or actor.id in db.get(FaceAttendanceSite, r.obra_id).leader_ids)]


@router.post('/sessions')
def create_session(payload: SessionCreate, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    service.site_for(db, payload.obra_id, actor)
    existing = db.get(FaceAttendanceSession, str(payload.id))
    if existing:
        row = service.session_for(db, payload.id, actor)
        if row.obra_id != payload.obra_id:
            raise HTTPException(409, 'Identificador de sessão já utilizado.')
        return service.snapshot(db, row)
    started_at = service.now()
    row = FaceAttendanceSession(id=str(payload.id), leader_id=actor.id, obra_id=payload.obra_id,
        kind='diaria', work_date=service.daily_date(started_at), status='open',
        started_at=started_at, expires_at=started_at+timedelta(hours=4))
    db.add(row)
    db.commit()
    return service.snapshot(db, row)


@router.get('/sessions/{session_id}')
def get_session(session_id: UUID, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    return service.snapshot(db, service.session_for(db, session_id, actor))


@router.post('/sessions/{session_id}/captures')
async def capture(session_id: UUID, user_id: int = Form(gt=0), location: str = Form(), image: UploadFile = File(),
                  db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor),
                  engine: FaceEngine = Depends(get_face_engine)):
    received_at = service.now()
    try:
        fix = LocationFix.model_validate_json(location)
    except (ValidationError, ValueError):
        raise HTTPException(422, 'Leitura GPS inválida.')
    row = service.session_for(db, session_id, actor)
    service.require_open(row)
    service.require_capture_date(row, received_at)
    service.validate_location(service.site_for(db, row.obra_id, actor), fix, received_at)
    image_bytes = await _read_face_image(image)
    embedding, _, _ = await _run_face_engine('attendance_capture', engine.extract_embedding, image_bytes)
    return service.add_capture(db, session_id, actor, user_id, embedding, fix, received_at)


@router.delete('/sessions/{session_id}/captures/{capture_id}')
def remove_capture(session_id: UUID, capture_id: UUID, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    row = service.session_for(db, session_id, actor, lock=True)
    service.require_open(row)
    capture = db.query(FaceAttendanceCapture).filter_by(id=str(capture_id), session_id=row.id).first()
    if capture:
        db.delete(capture)
        db.commit()
    return service.snapshot(db, row)


@router.post('/sessions/{session_id}/complete')
def complete(session_id: UUID, payload: SessionComplete, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    return service.complete(db, session_id, actor, payload.capture_ids)


@router.post('/sessions/{session_id}/cancel')
def cancel(session_id: UUID, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    row = service.session_for(db, session_id, actor, lock=True)
    if row.status == 'completed':
        raise HTTPException(409, 'As diárias desta sessão já foram confirmadas.')
    row.status = 'cancelled'
    db.commit()
    return service.snapshot(db, row)


# Os cadastros nativos de teste reutilizam as tabelas/serviços existentes.
# Estas rotas são protegidas pelas mesmas flags e por administrador ativo.
from app.schemas.cliente import ClienteCreate, ClienteOut
from app.schemas.obra import ObraCreate, ObraOut
from app.services import cliente as cliente_service, obra as obra_service


def require_catalog_admin(actor: User = Depends(require_attendance_actor)):
    if not rollout.laboratory():
        raise HTTPException(403, 'Cadastros experimentais disponíveis apenas no laboratório. Use os cadastros existentes do sistema.')
    if not service.admin(actor):
        raise HTTPException(403, 'Apenas administradores gerem clientes e obras.')
    return actor


@router.get('/catalog/clientes', response_model=list[ClienteOut])
def catalog_clients(db: Session = Depends(get_db), actor: User = Depends(require_catalog_admin)):
    return cliente_service.get_clientes(db)


@router.post('/catalog/clientes', response_model=ClienteOut)
def catalog_create_client(payload: ClienteCreate, db: Session = Depends(get_db), actor: User = Depends(require_catalog_admin)):
    name = ' '.join(payload.nome.split())
    if not name or len(name) > 255:
        raise HTTPException(422, 'Indique um nome de cliente entre 1 e 255 caracteres.')
    return cliente_service.create_cliente(db, ClienteCreate(nome=name, is_active=payload.is_active))


@router.get('/catalog/obras', response_model=list[ObraOut])
def catalog_works(db: Session = Depends(get_db), actor: User = Depends(require_catalog_admin)):
    return obra_service.get_all(db)


@router.post('/catalog/obras', response_model=ObraOut)
def catalog_create_work(payload: ObraCreate, db: Session = Depends(get_db), actor: User = Depends(require_catalog_admin)):
    return obra_service.create(db, payload)


from app.schemas.face_attendance import ApontamentoCreate
from app.services import face_attendance_apontamento as apontamento_service


@router.get('/sessions/{session_id}/apontamento')
def prepare_apontamento(session_id: UUID, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    return apontamento_service.preview(db, session_id, actor)


@router.post('/sessions/{session_id}/apontamento')
def create_apontamento(session_id: UUID, payload: ApontamentoCreate, db: Session = Depends(get_db), actor: User = Depends(require_attendance_actor)):
    return apontamento_service.create(db, session_id, actor, payload)


@router.get('/capabilities')
def capabilities(actor: User = Depends(get_current_user)):
    allowed = bool(actor.is_active and actor.perfil and actor.perfil.is_active and
                   actor.perfil.nome.strip().lower() in {'admin', 'operador'} and rollout.actor_allowed(actor.id))
    return {'enabled': allowed and rollout.attendance_enabled(),
            'integration_enabled': allowed and rollout.integration_enabled(),
            'mode': 'laboratory' if rollout.laboratory() else 'production' if rollout.production_mode() else 'pilot',
            'site_ids': sorted(rollout.ids('FACE_PILOT_SITE_IDS')) if allowed and rollout.attendance_enabled() and rollout.pilot_mode() else []}
