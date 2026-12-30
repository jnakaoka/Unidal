"""Inspeção sem DDL, sem carregar fotografias/embeddings nem alterar registos."""
import os
from pathlib import Path
from cryptography.fernet import Fernet
from sqlalchemy import inspect, text
from app.models.face_profile import FaceProfile
from app.models.face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark, FaceAttendanceIntegration
from app.models.projeto import Projeto
from app.models.obra import Obra
from app.models.user import User
from app.services import face_rollout as rollout

MODELS = (FaceProfile, FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark, FaceAttendanceIntegration)
TARGET_REVISION = 'd26c12290100'


def migration_includes_facial(revisions):
    """Accept only known single heads containing the required facial migrations."""
    if len(revisions) != 1:
        return False
    if revisions[0] == TARGET_REVISION:
        return True
    from alembic.script import ScriptDirectory
    from alembic.script.revision import ResolutionError, RangeNotAncestorError
    from alembic.util.exc import CommandError
    try:
        scripts = ScriptDirectory(str(Path(__file__).resolve().parents[2] / "alembic"))
        return any(r.revision == revisions[0] for r in scripts.iterate_revisions(revisions[0], TARGET_REVISION))
    except (ResolutionError, RangeNotAncestorError, CommandError):
        return False


def check(db):
    inspector = inspect(db.get_bind())
    existing = set(inspector.get_table_names())
    missing_tables, missing_columns = [], {}
    for model in MODELS:
        table = model.__table__
        if table.name not in existing:
            missing_tables.append(table.name)
        else:
            missing = set(table.columns.keys()) - {c['name'] for c in inspector.get_columns(table.name)}
            if missing:
                missing_columns[table.name] = sorted(missing)
    missing_unique = []
    unique_requirements = {'face_profiles': [('user_id',)],
        'face_attendance_captures': [('session_id', 'user_id')],
        'face_attendance_marks': [('capture_id',), ('user_id', 'obra_id', 'work_date')],
        'face_attendance_integrations': [('registro_id',), ('session_id',)]}
    for table, required in unique_requirements.items():
        if table not in existing:
            continue
        actual = [set(c['column_names']) for c in inspector.get_unique_constraints(table)]
        actual += [set(c['column_names']) for c in inspector.get_indexes(table) if c.get('unique')]
        actual += [set(inspector.get_pk_constraint(table).get('constrained_columns') or [])]
        missing_unique += [table + ':' + ','.join(columns) for columns in required if set(columns) not in actual]
    runtime_issues = []
    try:
        Fernet(os.getenv('FACE_EMBEDDING_KEY', '').encode())
    except (ValueError, TypeError):
        runtime_issues.append('Chave facial ausente ou inválida.')
    for name in ('FACE_YUNET_MODEL', 'FACE_SFACE_MODEL'):
        path = os.getenv(name, '')
        if not path or not Path(path).is_file():
            runtime_issues.append(name + ' não disponível no contentor.')
    revisions = []
    if 'alembic_version' in existing:
        revisions = sorted(db.execute(text('SELECT version_num FROM alembic_version')).scalars())
    issues = []
    try:
        pid = int(os.getenv('FACE_ATTENDANCE_PROJETO_ID', '1'))
    except ValueError:
        pid = 0
    project = db.get(Projeto, pid) if 'projetos' in existing else None
    if not project or not project.is_active:
        issues.append('Projeto padrão inexistente ou inativo.')
    for name, model in [('FACE_PILOT_SITE_IDS', Obra), ('FACE_PILOT_ACTOR_IDS', User), ('FACE_PILOT_EMPLOYEE_IDS', User)]:
        if rollout.production_mode():
            continue
        selected = rollout.ids(name)
        if not selected:
            issues.append(name + ' vazio ou inválido.')
        for identifier in selected:
            row = db.get(model, identifier) if model.__tablename__ in existing else None
            if not row or getattr(row, 'is_active', True) is False:
                issues.append(name + ': ID inexistente/inativo ' + str(identifier))
            elif name == 'FACE_PILOT_ACTOR_IDS' and (not row.perfil or not row.perfil.is_active or row.perfil.nome.strip().lower() not in {'admin', 'operador'}):
                issues.append('Responsável sem perfil permitido: ' + str(identifier))
    schema_ok = not missing_tables and not missing_columns and not missing_unique
    identity = db.execute(text('SELECT DATABASE()')).scalar() if db.get_bind().dialect.name == 'mysql' else db.get_bind().url.database
    return {'database': identity, 'alembic_revisions': revisions, 'target_revision': TARGET_REVISION,
            'migration_ready': migration_includes_facial(revisions), 'schema_ready': schema_ok, 'missing_tables': missing_tables, 'missing_columns': missing_columns, 'missing_unique_constraints': missing_unique, 'runtime_issues': runtime_issues,
            'pilot_configuration_issues': issues, 'configured_for_pilot': rollout.pilot_configured(),
            'configured_for_production': rollout.production_configured(),
            'attendance_enabled': rollout.attendance_enabled(), 'integration_enabled': rollout.integration_enabled(),
            'release_checks_pending': ['ensaio MySQL numa cópia da base', 'prova de vida', 'validação com participantes e intervenção de máquinas']}
