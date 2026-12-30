"""Protege diárias/vínculos faciais e preserva o fluxo manual independente."""
from app.services import face_rollout as rollout
from fastapi import HTTPException
from app.models.obra import Obra
from app.models.registro_hora import RegistroHora, RegistroHoraEquipa
from app.models.face_attendance import FaceAttendanceMark, FaceAttendanceIntegration, FaceAttendanceSession
from app.models.user import User


def enabled():
    return rollout.protections_enabled()


def lock_obras(db, *ids):
    ids = sorted({i for i in ids if i is not None})
    if ids:
        db.query(Obra).filter(Obra.id.in_(ids)).order_by(Obra.id).with_for_update().populate_existing().all()


def legacy_conflicts(db, obra_id, work_date, users, exclude_id=None):
    if not users or obra_id is None:
        return {}
    base = [RegistroHora.obra_id == obra_id, RegistroHora.data == work_date]
    if exclude_id is not None:
        base.append(RegistroHora.id != exclude_id)
    # Leituras correntes sob o lock da obra, incluindo os membros: evita snapshot antigo no MySQL.
    found = {}
    members = db.query(RegistroHoraEquipa.user_id, RegistroHora.id).join(
        RegistroHora, RegistroHora.id == RegistroHoraEquipa.registro_id).filter(
        *base, RegistroHoraEquipa.user_id.in_(users)).with_for_update().all()
    for user_id, rid in members:
        found.setdefault(user_id, set()).add(rid)
    from app.services.registro_hora import _manobradores_opcoes
    records = db.query(RegistroHora.id, RegistroHora.intervencao_maquinas_opcoes).filter(*base).with_for_update().all()
    for rid, options in records:
        for item in _manobradores_opcoes(options):
            if item.get('user_id') in users:
                found.setdefault(item['user_id'], set()).add(rid)
    return found


def fail_conflict(db, conflicts, message):
    if conflicts:
        user_id = sorted(conflicts)[0]
        person = db.get(User, user_id)
        raise HTTPException(409, f'{person.name if person else "Funcionário"}: {message}')


def validate_record(db, obra_id, work_date, users, exclude_id=None, source_session=None):
    if not enabled():
        return
    lock_obras(db, obra_id)
    if rollout.production_mode():
        # A remoção das listas do piloto não deve impor uma nova regra global
        # aos apontamentos exclusivamente manuais. As rotas faciais validam
        # conflitos com apontamentos existentes na conclusão e conversão;
        # as diárias já confirmadas continuam protegidas abaixo para todos.
        scoped_users = users if source_session else set()
    else:
        scoped_users = users if rollout.laboratory() else users & rollout.ids('FACE_PILOT_EMPLOYEE_IDS')
    scoped_users = scoped_users if rollout.site_allowed(obra_id) else set()
    fail_conflict(db, legacy_conflicts(db, obra_id, work_date, scoped_users, exclude_id),
                  'já tem apontamento nesta obra e data. Reveja o registo existente; não foi gravado outro.')
    query = db.query(FaceAttendanceMark.user_id).filter(
        FaceAttendanceMark.obra_id == obra_id, FaceAttendanceMark.work_date == work_date,
        FaceAttendanceMark.user_id.in_(users))
    if source_session:
        query = query.filter(FaceAttendanceMark.session_id != source_session)
    marked = {row[0]: set() for row in query.with_for_update().all()}
    fail_conflict(db, marked, 'tem diária facial confirmada. Crie o apontamento a partir da respetiva sessão.')


def validate_linked_update(db, reg, data, users):
    if not enabled():
        return None
    link = db.query(FaceAttendanceIntegration).filter_by(registro_id=reg.id).with_for_update().first()
    if not link:
        return None
    session = db.get(FaceAttendanceSession, link.session_id)
    expected = {r[0] for r in db.query(FaceAttendanceMark.user_id).filter_by(session_id=link.session_id).with_for_update().all()}
    if data['data'] != session.work_date or data.get('obra_id', reg.obra_id) != session.obra_id or data.get('cliente_id', reg.cliente_id) != reg.cliente_id or users != expected:
        raise HTTPException(409, 'Este apontamento tem validação facial. Data, cliente, obra e equipa não podem ser substituídos por edição manual.')
    return link.session_id
