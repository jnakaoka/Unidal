"""Sessões faciais e configuração geográfica das obras (sem imagens)."""
from alembic import op
import sqlalchemy as sa

revision = 'a26c12280100'
down_revision = 'f83a2d6c9100'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('face_attendance_sites',
        sa.Column('obra_id', sa.Integer(), sa.ForeignKey('obras.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('latitude', sa.Float(), nullable=False), sa.Column('longitude', sa.Float(), nullable=False),
        sa.Column('radius_m', sa.Float(), nullable=False), sa.Column('max_accuracy_m', sa.Float(), nullable=False),
        sa.Column('leader_ids', sa.JSON(), nullable=False),
        sa.Column('updated_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('updated_at', sa.DateTime(), nullable=False))
    op.create_table('face_attendance_sessions',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('leader_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('obra_id', sa.Integer(), sa.ForeignKey('obras.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False), sa.Column('status', sa.String(12), nullable=False),
        sa.Column('started_at', sa.DateTime(), nullable=False), sa.Column('expires_at', sa.DateTime(), nullable=False),
        sa.Column('completed_at', sa.DateTime()))
    op.create_index('ix_face_attendance_sessions_leader_id', 'face_attendance_sessions', ['leader_id'])
    op.create_table('face_attendance_captures',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('session_id', sa.String(36), sa.ForeignKey('face_attendance_sessions.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('user_name', sa.String(255), nullable=False), sa.Column('captured_at', sa.DateTime(), nullable=False),
        sa.Column('latitude', sa.Float(), nullable=False), sa.Column('longitude', sa.Float(), nullable=False),
        sa.Column('accuracy_m', sa.Float(), nullable=False), sa.Column('location_at', sa.DateTime(), nullable=False),
        sa.Column('distance_m', sa.Float(), nullable=False), sa.Column('similarity', sa.Float(), nullable=False),
        sa.Column('threshold', sa.Float(), nullable=False), sa.Column('model_version', sa.String(100), nullable=False),
        sa.Column('profile_stamp', sa.String(64), nullable=False),
        sa.UniqueConstraint('session_id', 'user_id', name='uq_face_capture_person'))
    op.create_index('ix_face_attendance_captures_session_id', 'face_attendance_captures', ['session_id'])
    op.create_table('face_attendance_marks',
        sa.Column('id', sa.Integer(), primary_key=True),
        sa.Column('capture_id', sa.String(36), sa.ForeignKey('face_attendance_captures.id', ondelete='RESTRICT'), nullable=False, unique=True),
        sa.Column('session_id', sa.String(36), sa.ForeignKey('face_attendance_sessions.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('obra_id', sa.Integer(), sa.ForeignKey('obras.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('leader_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False), sa.Column('marked_at', sa.DateTime(), nullable=False),
        sa.Column('recorded_at', sa.DateTime(), nullable=False))
    op.create_index('ix_face_attendance_marks_session_id', 'face_attendance_marks', ['session_id'])
    op.create_index('ix_face_attendance_marks_user_id', 'face_attendance_marks', ['user_id'])


def downgrade():
    for table in ('face_attendance_marks', 'face_attendance_captures', 'face_attendance_sessions', 'face_attendance_sites'):
        op.drop_table(table)
