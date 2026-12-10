"""Imaging studies, images, report versions, alerts, hospital reading instructions; scan chat (M5).

Revision ID: 0019
Revises: 0018
Create Date: 2026-12-10 12:16:32.895341
"""
from alembic import op
import sqlalchemy as sa

import app.db


revision = '0019'
down_revision = '0018'
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table('imaging_prompts',
    sa.Column('id', sa.String(length=32), nullable=False),
    sa.Column('discipline', sa.String(length=20), nullable=False),
    sa.Column('modality', sa.String(length=20), nullable=True),
    sa.Column('department_id', sa.String(length=32), nullable=True),
    sa.Column('mode', sa.String(length=10), nullable=False),
    sa.Column('instructions', sa.Text(), nullable=False),
    sa.Column('is_active', sa.Boolean(), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('updated_by', sa.String(length=32), nullable=True),
    sa.Column('hospital_id', sa.String(length=32), nullable=False),
    sa.Column('created_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.Column('updated_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['department_id'], ['departments.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['hospital_id'], ['hospitals.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['updated_by'], ['users.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('imaging_prompts', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_imaging_prompts_hospital_id'), ['hospital_id'], unique=False)

    op.create_table('imaging_studies',
    sa.Column('id', sa.String(length=32), nullable=False),
    sa.Column('patient_id', sa.String(length=32), nullable=False),
    sa.Column('number', sa.String(length=40), nullable=True),
    sa.Column('order_id', sa.String(length=32), nullable=True),
    sa.Column('encounter_id', sa.String(length=32), nullable=True),
    sa.Column('department_id', sa.String(length=32), nullable=True),
    sa.Column('discipline', sa.String(length=20), nullable=False),
    sa.Column('modality', sa.String(length=20), nullable=False),
    sa.Column('body_part', sa.String(length=80), nullable=True),
    sa.Column('title', sa.String(length=200), nullable=False),
    sa.Column('clinical_question', sa.Text(), nullable=True),
    sa.Column('study_date', sa.Date(), nullable=True),
    sa.Column('status', sa.String(length=20), nullable=False),
    sa.Column('error', sa.Text(), nullable=True),
    sa.Column('detection', sa.JSON(), nullable=False),
    sa.Column('dicom', sa.JSON(), nullable=False),
    sa.Column('report_text', sa.Text(), nullable=True),
    sa.Column('has_red_flag', sa.Boolean(), nullable=False),
    sa.Column('has_discrepancy', sa.Boolean(), nullable=False),
    sa.Column('uploaded_by', sa.String(length=32), nullable=True),
    sa.Column('assigned_to', sa.String(length=32), nullable=True),
    sa.Column('signed_at', app.db.UTCDateTime(timezone=True), nullable=True),
    sa.Column('signed_by', sa.String(length=32), nullable=True),
    sa.Column('result_document_id', sa.String(length=32), nullable=True),
    sa.Column('hospital_id', sa.String(length=32), nullable=False),
    sa.Column('created_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.Column('updated_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.ForeignKeyConstraint(['assigned_to'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['department_id'], ['departments.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['encounter_id'], ['encounters.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['hospital_id'], ['hospitals.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['order_id'], ['orders.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['result_document_id'], ['documents.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['signed_by'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['uploaded_by'], ['users.id'], ondelete='SET NULL'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('imaging_studies', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_imaging_studies_department_id'), ['department_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_studies_has_red_flag'), ['has_red_flag'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_studies_hospital_id'), ['hospital_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_studies_number'), ['number'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_studies_order_id'), ['order_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_studies_patient_id'), ['patient_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_studies_status'), ['status'], unique=False)

    op.create_table('imaging_images',
    sa.Column('id', sa.String(length=32), nullable=False),
    sa.Column('study_id', sa.String(length=32), nullable=False),
    sa.Column('position', sa.Integer(), nullable=False),
    sa.Column('kind', sa.String(length=16), nullable=False),
    sa.Column('filename', sa.String(length=300), nullable=False),
    sa.Column('mime_type', sa.String(length=100), nullable=False),
    sa.Column('size_bytes', sa.Integer(), nullable=False),
    sa.Column('sha256', sa.String(length=64), nullable=False),
    sa.Column('storage_path', sa.String(length=500), nullable=False),
    sa.Column('frames', sa.Integer(), nullable=False),
    sa.Column('key_frames', sa.JSON(), nullable=False),
    sa.Column('meta', sa.JSON(), nullable=False),
    sa.Column('created_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.Column('hospital_id', sa.String(length=32), nullable=False),
    sa.ForeignKeyConstraint(['hospital_id'], ['hospitals.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['study_id'], ['imaging_studies.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('imaging_images', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_imaging_images_hospital_id'), ['hospital_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_images_sha256'), ['sha256'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_images_study_id'), ['study_id'], unique=False)

    op.create_table('imaging_reports',
    sa.Column('id', sa.String(length=32), nullable=False),
    sa.Column('study_id', sa.String(length=32), nullable=False),
    sa.Column('version', sa.Integer(), nullable=False),
    sa.Column('source', sa.String(length=10), nullable=False),
    sa.Column('status', sa.String(length=12), nullable=False),
    sa.Column('technique', sa.Text(), nullable=True),
    sa.Column('image_quality', sa.String(length=20), nullable=True),
    sa.Column('findings', sa.JSON(), nullable=False),
    sa.Column('findings_text', sa.Text(), nullable=True),
    sa.Column('impression', sa.Text(), nullable=True),
    sa.Column('recommendation', sa.Text(), nullable=True),
    sa.Column('comparison', sa.Text(), nullable=True),
    sa.Column('red_flags', sa.JSON(), nullable=False),
    sa.Column('measurements', sa.JSON(), nullable=False),
    sa.Column('differentials', sa.JSON(), nullable=False),
    sa.Column('checks', sa.JSON(), nullable=False),
    sa.Column('answers_question', sa.Text(), nullable=True),
    sa.Column('ai_run_id', sa.String(length=32), nullable=True),
    sa.Column('author_id', sa.String(length=32), nullable=True),
    sa.Column('signed_by', sa.String(length=32), nullable=True),
    sa.Column('signed_at', app.db.UTCDateTime(timezone=True), nullable=True),
    sa.Column('amend_reason', sa.String(length=500), nullable=True),
    sa.Column('created_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.Column('hospital_id', sa.String(length=32), nullable=False),
    sa.ForeignKeyConstraint(['ai_run_id'], ['ai_runs.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['author_id'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['hospital_id'], ['hospitals.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['signed_by'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['study_id'], ['imaging_studies.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('imaging_reports', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_imaging_reports_hospital_id'), ['hospital_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_reports_study_id'), ['study_id'], unique=False)

    op.create_table('imaging_alerts',
    sa.Column('id', sa.String(length=32), nullable=False),
    sa.Column('study_id', sa.String(length=32), nullable=False),
    sa.Column('patient_id', sa.String(length=32), nullable=False),
    sa.Column('report_id', sa.String(length=32), nullable=True),
    sa.Column('kind', sa.String(length=30), nullable=False),
    sa.Column('severity', sa.String(length=10), nullable=False),
    sa.Column('title', sa.String(length=255), nullable=False),
    sa.Column('detail', sa.Text(), nullable=True),
    sa.Column('acknowledged_by', sa.String(length=32), nullable=True),
    sa.Column('acknowledged_at', app.db.UTCDateTime(timezone=True), nullable=True),
    sa.Column('created_at', app.db.UTCDateTime(timezone=True), nullable=False),
    sa.Column('hospital_id', sa.String(length=32), nullable=False),
    sa.ForeignKeyConstraint(['acknowledged_by'], ['users.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['hospital_id'], ['hospitals.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['patient_id'], ['patients.id'], ondelete='CASCADE'),
    sa.ForeignKeyConstraint(['report_id'], ['imaging_reports.id'], ondelete='SET NULL'),
    sa.ForeignKeyConstraint(['study_id'], ['imaging_studies.id'], ondelete='CASCADE'),
    sa.PrimaryKeyConstraint('id')
    )
    with op.batch_alter_table('imaging_alerts', schema=None) as batch_op:
        batch_op.create_index(batch_op.f('ix_imaging_alerts_hospital_id'), ['hospital_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_alerts_patient_id'), ['patient_id'], unique=False)
        batch_op.create_index(batch_op.f('ix_imaging_alerts_study_id'), ['study_id'], unique=False)

    with op.batch_alter_table('conversations', schema=None) as batch_op:
        batch_op.add_column(sa.Column('study_id', sa.String(length=32), nullable=True))
        batch_op.create_index(batch_op.f('ix_conversations_study_id'), ['study_id'], unique=False)
        batch_op.create_foreign_key('fk_conversations_study_id', 'imaging_studies', ['study_id'], ['id'], ondelete='CASCADE')



def downgrade() -> None:
    with op.batch_alter_table('conversations', schema=None) as batch_op:
        batch_op.drop_constraint('fk_conversations_study_id', type_='foreignkey')
        batch_op.drop_index(batch_op.f('ix_conversations_study_id'))
        batch_op.drop_column('study_id')

    with op.batch_alter_table('imaging_alerts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_imaging_alerts_study_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_alerts_patient_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_alerts_hospital_id'))

    op.drop_table('imaging_alerts')
    with op.batch_alter_table('imaging_reports', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_imaging_reports_study_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_reports_hospital_id'))

    op.drop_table('imaging_reports')
    with op.batch_alter_table('imaging_images', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_imaging_images_study_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_images_sha256'))
        batch_op.drop_index(batch_op.f('ix_imaging_images_hospital_id'))

    op.drop_table('imaging_images')
    with op.batch_alter_table('imaging_studies', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_imaging_studies_status'))
        batch_op.drop_index(batch_op.f('ix_imaging_studies_patient_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_studies_order_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_studies_number'))
        batch_op.drop_index(batch_op.f('ix_imaging_studies_hospital_id'))
        batch_op.drop_index(batch_op.f('ix_imaging_studies_has_red_flag'))
        batch_op.drop_index(batch_op.f('ix_imaging_studies_department_id'))

    op.drop_table('imaging_studies')
    with op.batch_alter_table('imaging_prompts', schema=None) as batch_op:
        batch_op.drop_index(batch_op.f('ix_imaging_prompts_hospital_id'))

    op.drop_table('imaging_prompts')
