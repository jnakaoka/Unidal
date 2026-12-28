"""Rascunhos validados e confirmações de diárias; nunca guardam fotografias."""
from sqlalchemy import Column, Integer, String, Float, Date, DateTime, ForeignKey, JSON, UniqueConstraint
from app.database import Base


class FaceAttendanceSite(Base):
    __tablename__ = 'face_attendance_sites'
    obra_id = Column(Integer, ForeignKey('obras.id', ondelete='RESTRICT'), primary_key=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    radius_m = Column(Float, nullable=False)
    max_accuracy_m = Column(Float, nullable=False)
    leader_ids = Column(JSON, nullable=False, default=list)
    updated_by = Column(Integer, ForeignKey('users.id', ondelete='RESTRICT'), nullable=False)
    updated_at = Column(DateTime, nullable=False)


class FaceAttendanceSession(Base):
    __tablename__ = 'face_attendance_sessions'
    id = Column(String(36), primary_key=True)
    leader_id = Column(Integer, ForeignKey('users.id', ondelete='RESTRICT'), nullable=False, index=True)
    obra_id = Column(Integer, ForeignKey('obras.id', ondelete='RESTRICT'), nullable=False)
    kind = Column(String(10), nullable=False, default='diaria')  # discrimina dados legados
    work_date = Column(Date, nullable=True)  # NULL apenas em registos legados
    status = Column(String(12), nullable=False, default='open')
    started_at = Column(DateTime, nullable=False)
    expires_at = Column(DateTime, nullable=False)
    completed_at = Column(DateTime)


class FaceAttendanceCapture(Base):
    __tablename__ = 'face_attendance_captures'
    __table_args__ = (UniqueConstraint('session_id', 'user_id', name='uq_face_capture_person'),)
    id = Column(String(36), primary_key=True)
    session_id = Column(String(36), ForeignKey('face_attendance_sessions.id', ondelete='RESTRICT'), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='RESTRICT'), nullable=False)
    user_name = Column(String(255), nullable=False)
    captured_at = Column(DateTime, nullable=False)  # hora de receção no servidor (UTC)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    accuracy_m = Column(Float, nullable=False)
    location_at = Column(DateTime, nullable=False)
    distance_m = Column(Float, nullable=False)
    similarity = Column(Float, nullable=False)
    threshold = Column(Float, nullable=False)
    model_version = Column(String(100), nullable=False)
    profile_stamp = Column(String(64), nullable=False)


class FaceAttendanceMark(Base):
    __tablename__ = 'face_attendance_marks'
    __table_args__ = (UniqueConstraint('user_id', 'obra_id', 'work_date', name='uq_face_daily_person_site_date'),)
    id = Column(Integer, primary_key=True)
    capture_id = Column(String(36), ForeignKey('face_attendance_captures.id', ondelete='RESTRICT'), nullable=False, unique=True)
    session_id = Column(String(36), ForeignKey('face_attendance_sessions.id', ondelete='RESTRICT'), nullable=False, index=True)
    user_id = Column(Integer, ForeignKey('users.id', ondelete='RESTRICT'), nullable=False, index=True)
    obra_id = Column(Integer, ForeignKey('obras.id', ondelete='RESTRICT'), nullable=False)
    leader_id = Column(Integer, ForeignKey('users.id', ondelete='RESTRICT'), nullable=False)
    kind = Column(String(10), nullable=False, default='diaria')
    work_date = Column(Date, nullable=True)  # NULL preserva eventos legados sem os converter
    marked_at = Column(DateTime, nullable=False)  # hora de validação, só para auditoria
    recorded_at = Column(DateTime, nullable=False)


class FaceAttendanceIntegration(Base):
    __tablename__ = 'face_attendance_integrations'
    session_id = Column(String(36), ForeignKey('face_attendance_sessions.id', ondelete='RESTRICT'), primary_key=True)
    registro_id = Column(Integer, ForeignKey('registros_hora.id', ondelete='RESTRICT'), nullable=False, unique=True)
    created_by = Column(Integer, ForeignKey('users.id', ondelete='RESTRICT'), nullable=False)
    created_at = Column(DateTime, nullable=False)
    request_hash = Column(String(64), nullable=False)
