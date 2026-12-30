"""Ativação explícita: laboratório, piloto limitado ou utilização operacional."""
import os
from fastapi import HTTPException


def flag(name):
    return os.getenv(name, '').strip().lower() in {'1', 'true', 'yes'}


def laboratory():
    return os.getenv('DB_NAME') == 'unidal_face_mobile'


def pilot_mode():
    return os.getenv('FACE_DEPLOYMENT_MODE', '').strip().lower() == 'pilot' and not laboratory()


def production_mode():
    return os.getenv('FACE_DEPLOYMENT_MODE', '').strip().lower() == 'production' and not laboratory()


def production_configured():
    return production_mode() and flag('FACE_SCHEMA_READY')


def ids(name):
    raw = os.getenv(name, '').strip()
    if not raw:
        return set()
    try:
        result = {int(v.strip()) for v in raw.split(',')}
        return result if all(v > 0 for v in result) else set()
    except ValueError:
        return set()


def pilot_configured():
    return pilot_mode() and flag('FACE_SCHEMA_READY') and flag('FACE_PILOT_APPROVED') and all(
        ids(name) for name in ('FACE_PILOT_SITE_IDS', 'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS'))


def biometrics_enabled():
    return flag('FACE_BIOMETRICS_ENABLED') and (
        laboratory() or pilot_configured() or production_configured())


def attendance_enabled():
    return biometrics_enabled() and flag('FACE_ATTENDANCE_ENABLED')


def integration_enabled():
    return attendance_enabled() and flag('FACE_ATTENDANCE_INTEGRATION_ENABLED')


def protections_enabled():
    # Mantém os vínculos e as diárias protegidos mesmo com as capturas desligadas.
    return (
        laboratory() and flag('FACE_ATTENDANCE_INTEGRATION_ENABLED')
    ) or ((pilot_mode() or production_mode()) and flag('FACE_SCHEMA_READY'))


def actor_allowed(user_id):
    return laboratory() or production_configured() or user_id in ids('FACE_PILOT_ACTOR_IDS')


def site_allowed(obra_id):
    return laboratory() or production_configured() or obra_id in ids('FACE_PILOT_SITE_IDS')


def person_allowed(user_id):
    return laboratory() or production_configured() or user_id in ids('FACE_PILOT_EMPLOYEE_IDS')


def require_actor(actor):
    if not actor.is_active or not actor.perfil or not actor.perfil.is_active or not actor_allowed(actor.id):
        raise HTTPException(403, 'Utilizador não autorizado no reconhecimento facial.')


def require_site(obra_id):
    if not site_allowed(obra_id):
        raise HTTPException(403, 'Obra não incluída no piloto facial.')


def require_person(user_id):
    if not person_allowed(user_id):
        raise HTTPException(403, 'Funcionário não incluído no piloto facial.')
