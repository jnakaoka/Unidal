"""Cria exclusivamente as quatro tabelas novas na base facial isolada.

Alguns portáteis têm uma baseline de testes sem histórico Alembic completo.
Não cria nem altera tabelas preexistentes e recusa bases de produção.
"""
import os
from sqlalchemy import inspect, text
from app.database import engine
from app.models.face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark


def main():
    if os.getenv('DB_NAME') != 'unidal_face_mobile' or os.getenv('FACE_ATTENDANCE_ENABLED', '').lower() != 'true':
        raise SystemExit('Operação permitida apenas em unidal_face_mobile com FACE_ATTENDANCE_ENABLED=true.')
    with engine.begin() as connection:
        if connection.execute(text('SELECT DATABASE()')).scalar_one() != 'unidal_face_mobile':
            raise SystemExit('Base ligada não corresponde à base facial isolada.')
        for model in (FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark):
            model.__table__.create(connection, checkfirst=True)
            actual = {c['name'] for c in inspect(connection).get_columns(model.__tablename__)}
            if actual != set(model.__table__.columns.keys()):
                raise SystemExit('Estrutura incompatível: ' + model.__tablename__ + '. Não prossiga sem rever a migração.')
    print('Quatro tabelas de ponto facial verificadas na base isolada. Dados existentes preservados.')


if __name__ == '__main__':
    main()
