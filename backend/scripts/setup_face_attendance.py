"""Prepara apenas as tabelas faciais na base isolada, incluindo a correção de diárias.

A atualização é aditiva, repetível e não converte nem apaga eventos legados.
"""
import os
from sqlalchemy import inspect, text
from app.database import engine
from app.services.face_attendance_schema import ensure_daily_schema
from app.models.face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark, FaceAttendanceIntegration


def main():
    if os.getenv('DB_NAME') != 'unidal_face_mobile' or os.getenv('FACE_ATTENDANCE_ENABLED', '').lower() != 'true':
        raise SystemExit('Operação permitida apenas em unidal_face_mobile com FACE_ATTENDANCE_ENABLED=true.')
    with engine.begin() as connection:
        if connection.execute(text('SELECT DATABASE()')).scalar_one() != 'unidal_face_mobile':
            raise SystemExit('Base ligada não corresponde à base facial isolada.')
        for model in (FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark, FaceAttendanceIntegration):
            model.__table__.create(connection, checkfirst=True)
        ensure_daily_schema(connection)
        for model in (FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark, FaceAttendanceIntegration):
            actual = {c['name'] for c in inspect(connection).get_columns(model.__tablename__)}
            if actual != set(model.__table__.columns.keys()):
                raise SystemExit('Estrutura incompatível: ' + model.__tablename__ + '. Não prossiga sem rever a migração.')
    print('Tabelas de diárias faciais e integração verificadas na base isolada. Dados existentes preservados.')


if __name__ == '__main__':
    main()
