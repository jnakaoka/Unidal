"""Converte uma sessão concluída num apontamento normal, apenas no laboratório."""
import json
import os
from hashlib import sha256
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from app.models.face_attendance import FaceAttendanceIntegration, FaceAttendanceMark
from app.models.registro_hora import RegistroHora
from app.models.projeto import Projeto
from app.models.obra import Obra
from app.models.cliente import Cliente
from app.models.user import User
from app.schemas.registro_hora import RegistroHoraCreate
from app.services import face_attendance as attendance, face_rollout as rollout
from app.services import face_attendance_duplicates as duplicates

FIELDS = ('metros_quadrados', 'preparacao', 'bruto', 'colagem', 'acabamento', 'serragem', 'coli', 'optipav', 'double_journey_lider', 'observacao', 'intervencao_maquinas', 'intervencao_maquinas_opcoes')


def require_integration():
    if not rollout.integration_enabled():
        raise HTTPException(503, 'Integração facial desativada ou piloto não configurado.')


def project(db):
    try:
        project_id = int(os.getenv('FACE_ATTENDANCE_PROJETO_ID', '1'))
    except ValueError:
        raise HTTPException(503, 'Projeto padrão do apontamento inválido na configuração de testes.')
    row = db.get(Projeto, project_id)
    if not row or not row.is_active:
        raise HTTPException(409, 'O projeto padrão dos apontamentos não está configurado/ativo nesta base de testes.')
    return row


def marks_for(db, session):
    return db.query(FaceAttendanceMark).filter_by(session_id=session.id, kind='diaria', work_date=session.work_date).order_by(FaceAttendanceMark.user_id).with_for_update().all()


def request_hash(payload):
    data = payload.model_dump(mode='json')
    if not data['intervencao_maquinas'] and not data['intervencao_maquinas_opcoes']:
        data.pop('intervencao_maquinas')
        data.pop('intervencao_maquinas_opcoes')
    data['equipa'] = sorted(data['equipa'], key=lambda m: m['user_id'])
    return sha256(json.dumps(data, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def preview(db, session_id, actor):
    require_integration()
    row = attendance.session_for(db, session_id, actor, lock=True)
    if row.status != 'completed':
        raise HTTPException(409, 'Conclua e confirme as diárias antes de preparar o apontamento.')
    marks = marks_for(db, row)
    if not marks:
        raise HTTPException(409, 'A sessão não tem diárias confirmadas.')
    obra = db.get(Obra, row.obra_id)
    client = db.get(Cliente, obra.cliente_id)
    leader = db.get(User, row.leader_id)
    link = db.get(FaceAttendanceIntegration, row.id)
    reg = db.get(RegistroHora, link.registro_id) if link else None
    if link and not reg:
        raise HTTPException(409, 'O vínculo do apontamento precisa de revisão.')
    configured_project = project(db) if not reg else db.get(Projeto, reg.projeto_id)
    conflicts = duplicates.legacy_conflicts(db, row.obra_id, row.work_date, {m.user_id for m in marks}, reg.id if reg else None)
    equipa = []
    for mark in marks:
        person = db.get(User, mark.user_id)
        member = next((m for m in reg.equipa if m.user_id == mark.user_id), None) if reg else None
        equipa.append(dict(user_id=mark.user_id, name=person.name, empresa=person.empresa,
                           intemperie=bool(member and member.intemperie), double_journey=bool(member and member.double_journey)))
    return dict(session_id=row.id, work_date=row.work_date.isoformat(), obra_id=obra.id, obra_name=obra.nome,
        cliente_id=client.id, cliente_name=client.nome, leader_name=leader.name, projeto_name=configured_project.nome,
        apontamento_id=reg.id if reg else None, equipa=equipa,
        values={key: getattr(reg, key) if reg else (None if key == 'intervencao_maquinas_opcoes' else '' if key in {'metros_quadrados', 'observacao'} else False) for key in FIELDS},
        conflicts=[dict(user_id=user_id, name=db.get(User, user_id).name, registro_ids=sorted(ids)) for user_id, ids in conflicts.items()])


def create(db, session_id, actor, payload):
    require_integration()
    row = attendance.session_for(db, session_id, actor, lock=True)
    if row.status != 'completed':
        raise HTTPException(409, 'A sessão ainda não tem diárias confirmadas.')
    link = db.get(FaceAttendanceIntegration, row.id)
    digest = request_hash(payload)
    if link:
        if link.request_hash != digest:
            raise HTTPException(409, 'Já existe um apontamento para esta sessão. Reveja o apontamento existente em vez de criar outro.')
        return {'apontamento_id': link.registro_id, 'already_created': True}
    attendance.site_for(db, row.obra_id, actor, lock=True)
    duplicates.lock_obras(db, row.obra_id)
    marks = marks_for(db, row)
    expected = {m.user_id for m in marks}
    incoming = [m.user_id for m in payload.equipa]
    if not expected or set(incoming) != expected or len(set(incoming)) != len(incoming):
        raise HTTPException(409, 'A equipa deve corresponder exatamente aos funcionários com diária confirmada nesta sessão.')
    for user_id in sorted(expected):
        rollout.require_person(user_id)
        person = db.query(User).filter_by(id=user_id).with_for_update().populate_existing().first()
        if not person or not person.is_active:
            raise HTTPException(409, 'Há um funcionário inativo na equipa. Reveja a sessão antes de integrar.')
    duplicates.fail_conflict(db, duplicates.legacy_conflicts(db, row.obra_id, row.work_date, expected),
                            'já tem apontamento nesta obra e data. Nenhum apontamento foi criado.')
    obra = db.get(Obra, row.obra_id)
    client = db.get(Cliente, obra.cliente_id)
    if not client or not client.is_active:
        raise HTTPException(409, 'O cliente da obra está inativo ou indisponível.')
    options = payload.intervencao_maquinas_opcoes
    from app.services.registro_hora import _manobradores_opcoes
    raw_options = options.model_dump() if options else {}
    if not payload.intervencao_maquinas and any(
        (isinstance(value, dict) and value.get('checked')) or (key == 'manobradores' and bool(value))
        for key, value in raw_options.items()
    ):
        raise HTTPException(422, 'Ative intervenção de máquinas antes de selecionar opções.')
    operators = _manobradores_opcoes(raw_options)
    if any(item.get('user_id') not in expected for item in operators):
        raise HTTPException(409, 'O maquinista deve ter uma diária facial confirmada nesta sessão.')
    for key in ('laserComManobrador', 'poComManobrador', 'laserWS940CComManobrador', 'lazerYZ30ComManobrador'):
        if raw_options.get(key, {}).get('checked') and not any(item.get('opcao') == key for item in operators):
            raise HTTPException(422, 'Selecione pelo nome o maquinista da opção de máquina.')
    data = RegistroHoraCreate(projeto_id=project(db).id, usuario_id=row.leader_id, data=row.work_date,
        horas=0, cliente_id=obra.cliente_id, obra_id=row.obra_id, **payload.model_dump())
    from app.services.registro_hora import criar_registro_hora
    try:
        reg = criar_registro_hora(db, data, commit=False, face_session_id=row.id)
        db.add(FaceAttendanceIntegration(session_id=row.id, registro_id=reg.id, created_by=actor.id,
            created_at=attendance.now(), request_hash=digest))
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, 'A sessão já foi integrada ou foi alterada entretanto. Atualize antes de repetir.') from exc
    except Exception:
        db.rollback()
        raise
    return {'apontamento_id': reg.id, 'already_created': False}
