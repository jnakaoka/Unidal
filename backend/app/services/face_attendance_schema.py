"""Atualização aditiva/idempotente para bases faciais de testes já preparadas."""
from sqlalchemy import inspect

DAILY_INDEX = 'uq_face_daily_person_site_date'


def ensure_daily_schema(connection):
    tables = set(inspect(connection).get_table_names())
    if not {'face_attendance_sessions', 'face_attendance_marks'} <= tables:
        raise RuntimeError('Prepare primeiro as tabelas faciais de testes.')
    for name in ('face_attendance_sessions', 'face_attendance_marks'):
        columns = {c['name'] for c in inspect(connection).get_columns(name)}
        if 'work_date' not in columns:
            # NULL preserva os eventos legados: não inventa uma diária para entrada/saída.
            connection.exec_driver_sql(f'ALTER TABLE {name} ADD COLUMN work_date DATE NULL')
    inspector = inspect(connection)
    indexes = inspector.get_indexes('face_attendance_marks') + inspector.get_unique_constraints('face_attendance_marks')
    existing = next((i for i in indexes if i['name'] == DAILY_INDEX), None)
    if existing:
        if existing['column_names'] != ['user_id', 'obra_id', 'work_date'] or not bool(existing.get('unique', True)):
            raise RuntimeError('Índice das diárias incompatível; é necessária revisão da estrutura.')
    else:
        connection.exec_driver_sql(f'CREATE UNIQUE INDEX {DAILY_INDEX} ON face_attendance_marks (user_id, obra_id, work_date)')
