"""Vínculo auditável e único entre sessão facial e apontamento normal."""
from alembic import op
import sqlalchemy as sa
revision = 'c26c12280300'
down_revision = 'b26c12280200'
branch_labels = None
depends_on = None


def upgrade():
    op.create_table('face_attendance_integrations',
        sa.Column('session_id', sa.String(36), sa.ForeignKey('face_attendance_sessions.id', ondelete='RESTRICT'), primary_key=True),
        sa.Column('registro_id', sa.Integer(), sa.ForeignKey('registros_hora.id', ondelete='RESTRICT'), nullable=False, unique=True),
        sa.Column('created_by', sa.Integer(), sa.ForeignKey('users.id', ondelete='RESTRICT'), nullable=False),
        sa.Column('created_at', sa.DateTime(), nullable=False),
        sa.Column('request_hash', sa.String(64), nullable=False))


def downgrade():
    op.drop_table('face_attendance_integrations')
