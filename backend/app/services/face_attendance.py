"""Validação no servidor, rascunhos recuperáveis e conclusão atómica/idempotente."""
from datetime import datetime, timedelta, timezone
import os
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError
from hashlib import sha256
from math import asin, cos, radians, sin, sqrt
from uuid import uuid4
from fastapi import HTTPException
from sqlalchemy.exc import IntegrityError
from app.models.face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark, FaceAttendanceIntegration
from app.models.face_profile import FaceProfile
from app.models.obra import Obra
from app.models.user import User
from app.services import face_profile, face_rollout as rollout
from app.utils.text import normalizar_texto_busca


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def daily_date(at=None):
    try:
        zone = ZoneInfo(os.getenv('FACE_ATTENDANCE_TIMEZONE', 'Europe/Lisbon'))
    except (ZoneInfoNotFoundError, ValueError):
        raise HTTPException(503, 'Fuso horário das diárias inválido.')
    return (at or now()).replace(tzinfo=timezone.utc).astimezone(zone).date()


def require_daily(row):
    if row.kind != 'diaria' or row.work_date is None:
        raise HTTPException(409, 'Esta sessão antiga de entrada/saída não é uma diária. Inicie uma nova sessão.')


def require_capture_date(row, received_at):
    require_daily(row)
    if row.work_date != daily_date(received_at):
        raise HTTPException(409, 'A data mudou. Conclua ou cancele esta lista e inicie uma sessão para a nova diária.')


def daily_exists(db, row, user_id):
    return db.query(FaceAttendanceMark.id).filter_by(
        user_id=user_id, obra_id=row.obra_id, work_date=row.work_date).first() is not None


def utc(value):
    return value.replace(tzinfo=timezone.utc).isoformat()


def admin(actor):
    return actor.perfil.nome.strip().lower() == 'admin'


def site_for(db, obra_id, actor, lock=False):
    rollout.require_site(obra_id)
    query = db.query(FaceAttendanceSite).filter_by(obra_id=obra_id)
    site = (query.with_for_update() if lock else query).populate_existing().first()
    if not site:
        raise HTTPException(409, 'A obra ainda não tem localização configurada por um administrador.')
    if not admin(actor) and actor.id not in site.leader_ids:
        raise HTTPException(403, 'Não está autorizado a confirmar diárias nesta obra.')
    return site


def distance_m(lat1, lon1, lat2, lon2):
    dlat, dlon = radians(lat2-lat1), radians(lon2-lon1)
    a = sin(dlat/2)**2 + cos(radians(lat1))*cos(radians(lat2))*sin(dlon/2)**2
    return 6371000 * 2 * asin(sqrt(min(1., max(0., a))))


def validate_location(site, fix, received_at):
    age = (received_at - fix.timestamp.astimezone(timezone.utc).replace(tzinfo=None)).total_seconds()
    if fix.mocked:
        raise HTTPException(422, 'Localização simulada não permitida.')
    if age < -15 or age > 60:
        raise HTTPException(422, 'Localização desatualizada. Obtenha uma nova leitura GPS.')
    if fix.accuracy_m > site.max_accuracy_m:
        raise HTTPException(422, 'GPS impreciso. Vá para uma zona aberta e tente novamente.')
    distance = distance_m(site.latitude, site.longitude, fix.latitude, fix.longitude)
    # Toda a área de incerteza tem de caber na zona autorizada.
    if distance + fix.accuracy_m > site.radius_m:
        raise HTTPException(422, 'Localização fora da zona autorizada da obra ou demasiado próxima do limite.')
    return distance


def session_for(db, session_id, actor, lock=False):
    query = db.query(FaceAttendanceSession).filter(FaceAttendanceSession.id == str(session_id))
    row = (query.with_for_update() if lock else query).populate_existing().first()
    if not row:
        raise HTTPException(404, 'Sessão não encontrada.')
    if row.leader_id != actor.id:
        raise HTTPException(403, 'Esta sessão pertence a outro chefe de equipa.')
    site_for(db, row.obra_id, actor)
    require_daily(row)
    return row


def require_open(row):
    if row.status != 'open':
        raise HTTPException(409, 'Esta sessão já foi concluída ou cancelada.')
    if row.expires_at <= now():
        raise HTTPException(409, 'Sessão expirada. Inicie uma nova sessão de capturas.')


def snapshot(db, row):
    captures = db.query(FaceAttendanceCapture).filter_by(session_id=row.id).order_by(FaceAttendanceCapture.captured_at).all()
    obra = db.get(Obra, row.obra_id)
    from app.services.face_attendance_duplicates import enabled
    integration = db.get(FaceAttendanceIntegration, row.id) if rollout.protections_enabled() else None
    return dict(integration_enabled=rollout.integration_enabled(), apontamento_id=integration.registro_id if integration else None, id=row.id, obra_id=row.obra_id, obra_name=obra.nome, work_date=row.work_date.isoformat(), status=row.status,
                started_at=utc(row.started_at), expires_at=utc(row.expires_at),
                completed_at=utc(row.completed_at) if row.completed_at else None,
                captures=[dict(id=c.id, user_id=c.user_id, user_name=c.user_name,
                               captured_at=utc(c.captured_at), distance_m=round(c.distance_m, 1),
                               accuracy_m=c.accuracy_m) for c in captures])


def employees(db, query):
    needle = normalizar_texto_busca(query)
    if len(needle) < 2:
        return []
    # SQL restringe os campos/perfis elegíveis; normalização Python é independente da collation MySQL/SQLite.
    rows = db.query(User.id, User.name, User.empresa).join(FaceProfile, FaceProfile.user_id == User.id).filter(
        User.is_active.is_(True), FaceProfile.is_active.is_(True),
        FaceProfile.revoked_at.is_(None), FaceProfile.embedding.isnot(None)).order_by(User.name).all()
    return [dict(id=r.id, name=r.name, empresa=r.empresa) for r in rows
            if rollout.person_allowed(r.id) and needle in normalizar_texto_busca(r.name)][:30]


def profile_stamp(profile):
    return sha256((profile.embedding or b'') + (profile.model_version or '').encode()).hexdigest()


def add_capture(db, session_id, actor, user_id, embedding, fix, received_at):
    rollout.require_person(user_id)
    row = session_for(db, session_id, actor, lock=True)
    require_open(row)
    require_capture_date(row, received_at)
    site = site_for(db, row.obra_id, actor, lock=True)
    if daily_exists(db, row, user_id):
        raise HTTPException(409, "A diária deste funcionário já está confirmada nesta obra e data.")
    distance = validate_location(site, fix, received_at)
    if db.query(FaceAttendanceCapture).filter_by(session_id=row.id, user_id=user_id).first():
        raise HTTPException(409, 'Este funcionário já está na lista. Consulte a sessão antes de repetir.')
    if db.query(FaceAttendanceCapture).filter_by(session_id=row.id).count() >= 500:
        raise HTTPException(409, 'Limite de 500 funcionários por sessão atingido.')
    result = face_profile.verify(db, user_id, embedding)
    if not result['matched']:
        raise HTTPException(422, 'O rosto não corresponde ao funcionário selecionado. Repita a captura.')
    profile = db.query(FaceProfile).filter_by(user_id=user_id).first()
    db.add(FaceAttendanceCapture(id=str(uuid4()), session_id=row.id, user_id=user_id,
        user_name=result['user_name'], captured_at=received_at,
        latitude=fix.latitude, longitude=fix.longitude, accuracy_m=fix.accuracy_m,
        location_at=fix.timestamp.astimezone(timezone.utc).replace(tzinfo=None), distance_m=distance,
        similarity=result['similarity'], threshold=result['threshold'], model_version=result['model_version'],
        profile_stamp=profile_stamp(profile)))
    db.commit()
    return snapshot(db, row)


def complete(db, session_id, actor, requested_ids):
    row = session_for(db, session_id, actor, lock=True)
    captures = db.query(FaceAttendanceCapture).filter_by(session_id=row.id).order_by(FaceAttendanceCapture.user_id).all()
    expected = {c.id for c in captures}
    requested = [str(x) for x in requested_ids]
    if len(set(requested)) != len(requested) or set(requested) != expected or not expected:
        raise HTTPException(409, 'A lista foi alterada. Atualize e confirme todos os funcionários novamente.')
    if row.status == 'completed':
        return snapshot(db, row)  # retry após perda de resposta: nenhuma nova marcação
    require_open(row)
    site = site_for(db, row.obra_id, actor, lock=True)
    from app.services.face_attendance_duplicates import enabled, lock_obras, legacy_conflicts, fail_conflict
    if enabled():
        lock_obras(db, row.obra_id)
        fail_conflict(db, legacy_conflicts(db, row.obra_id, row.work_date, {c.user_id for c in captures}),
                      'já tem apontamento nesta obra e data; a diária facial não foi duplicada.')
    for c in captures:
        rollout.require_person(c.user_id)
        user = db.query(User).filter_by(id=c.user_id).with_for_update().populate_existing().first()
        profile = db.query(FaceProfile).filter_by(user_id=c.user_id).with_for_update().populate_existing().first()
        if not user or not user.is_active or not profile or not profile.is_enrolled or profile_stamp(profile) != c.profile_stamp:
            raise HTTPException(409, f'Perfil de {c.user_name} alterado ou inativo. Retire a captura e valide novamente.')
        if c.accuracy_m > site.max_accuracy_m or distance_m(site.latitude, site.longitude, c.latitude, c.longitude) + c.accuracy_m > site.radius_m:
            raise HTTPException(409, 'A zona da obra foi alterada. Retire as capturas e valide novamente.')
    for c in captures:
        if daily_exists(db, row, c.user_id):
            raise HTTPException(409, f'A diária de {c.user_name} já está confirmada nesta obra e data. Retire a captura da lista.')
    recorded_at = now()
    for c in captures:
        db.add(FaceAttendanceMark(capture_id=c.id, session_id=row.id, user_id=c.user_id,
            obra_id=row.obra_id, leader_id=actor.id, kind='diaria', work_date=row.work_date,
            marked_at=c.captured_at, recorded_at=recorded_at))
    row.status = 'completed'
    row.completed_at = recorded_at
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, 'Uma diária já foi confirmada nesta obra e data. Atualize a sessão antes de repetir.') from exc
    except Exception:
        db.rollback()
        raise
    return snapshot(db, row)
