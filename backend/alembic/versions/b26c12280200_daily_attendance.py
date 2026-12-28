"""Diárias por funcionário/obra/data; preserva eventos legados sem os converter."""
from alembic import op
import sqlalchemy as sa

revision = 'b26c12280200'
down_revision = 'a26c12280100'
branch_labels = None
depends_on = None


def upgrade():
    op.add_column('face_attendance_sessions', sa.Column('work_date', sa.Date(), nullable=True))
    op.add_column('face_attendance_marks', sa.Column('work_date', sa.Date(), nullable=True))
    op.create_index('uq_face_daily_person_site_date', 'face_attendance_marks', ['user_id', 'obra_id', 'work_date'], unique=True)


def downgrade():
    op.drop_index('uq_face_daily_person_site_date', table_name='face_attendance_marks')
    op.drop_column('face_attendance_marks', 'work_date')
    op.drop_column('face_attendance_sessions', 'work_date')
