"""Pré-produção: política fechada, dados existentes e retorno ao fluxo manual."""
import pytest
from sqlalchemy import event, text
from test_face_attendance import flow
from test_face_apontamento import integration, confirmed, payload, convert, manual
from app.models.face_attendance import FaceAttendanceIntegration
from app.models.registro_hora import RegistroHora
from app.routes import face_profile
from app.services import face_rollout as rollout
from app.services.face_readiness import check


@pytest.fixture
def pilot(integration, monkeypatch):
    f = integration
    monkeypatch.setenv('DB_NAME', 'unidal')
    monkeypatch.setenv('FACE_DEPLOYMENT_MODE', 'pilot')
    monkeypatch.setenv('FACE_SCHEMA_READY', 'true')
    monkeypatch.setenv('FACE_PILOT_APPROVED', 'true')
    for key, values in [('FACE_PILOT_SITE_IDS', [f.obra.id]), ('FACE_PILOT_ACTOR_IDS', [f.actor.id, f.leader.id]), ('FACE_PILOT_EMPLOYEE_IDS', [f.target.id])]:
        monkeypatch.setenv(key, ','.join(map(str, values)))
    f.app.include_router(face_profile.router, prefix='/biometrics')
    return f


@pytest.mark.parametrize('key', ['FACE_DEPLOYMENT_MODE', 'FACE_SCHEMA_READY', 'FACE_PILOT_APPROVED', 'FACE_PILOT_SITE_IDS', 'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS', 'FACE_BIOMETRICS_ENABLED', 'FACE_ATTENDANCE_ENABLED'])
def test_falta_de_configuracao_ou_aprovacao_bloqueia_piloto(pilot, monkeypatch, key):
    f=pilot;monkeypatch.delenv(key)
    assert f.start().status_code==503
    assert f.db.query(RegistroHora).count()==0


@pytest.mark.parametrize('value', ['', '0', '-1', '1,x', '*'])
def test_lista_invalida_falha_fechado(pilot,monkeypatch,value):
    monkeypatch.setenv('FACE_PILOT_SITE_IDS',value)
    assert not rollout.attendance_enabled()


def test_piloto_usa_cadastros_existentes_e_protege_edicao(pilot, monkeypatch):
    f=pilot;row=confirmed(f);response=convert(f,row)
    assert response.status_code==200,response.text
    rid=response.json()['apontamento_id']
    reg=f.db.get(RegistroHora,rid)
    assert reg.obra_id==f.obra.id and reg.usuario_id==f.actor.id
    assert {m.user_id for m in reg.equipa}=={f.target.id}
    assert f.db.query(FaceAttendanceIntegration).count()==1
    update=manual(f,[f.target],metros_quadrados='250',observacao='Revisão normal')
    assert f.client.put(f'/registro-horas/{rid}',json=update).status_code==200
    for flag in ['FACE_BIOMETRICS_ENABLED','FACE_ATTENDANCE_ENABLED','FACE_ATTENDANCE_INTEGRATION_ENABLED','FACE_PILOT_APPROVED']:
        monkeypatch.setenv(flag,'false')
    assert f.start().status_code==503
    # Desligar o piloto não duplica nem apaga apontamentos anteriores.
    assert f.client.post('/registro-horas/',json=manual(f,[f.target])).status_code==409
    assert f.client.delete(f'/registro-horas/{rid}').status_code==409
    assert f.client.put(f'/registro-horas/{rid}',json=manual(f,[f.target2])).status_code==409
    assert f.client.put(f'/registro-horas/{rid}',json=update).status_code==200
    assert f.db.query(RegistroHora).count()==1


def test_admin_nao_contorna_listas_do_piloto(pilot,monkeypatch):
    f=pilot
    monkeypatch.setenv('FACE_PILOT_SITE_IDS',str(f.obra.id+100))
    assert f.start().status_code==403
    assert f.client.get('/face-attendance/sites').json()==[]
    monkeypatch.setenv('FACE_PILOT_SITE_IDS',str(f.obra.id))
    row=f.start().json()
    assert f.capture(row['id'],f.target2.id).status_code==403
    people=f.client.get('/biometrics/enrollment/users').json()
    assert [p['id'] for p in people]==[f.target.id]
    assert f.client.post(f'/biometrics/users/{f.target2.id}/enroll',files={'images':('face.jpg',b'photo','image/jpeg')}).status_code==403
    assert f.client.post('/face-attendance/catalog/clientes',json={'nome':'Não criar'}).status_code==403
    f.state.actor=f.outsider
    assert f.client.get('/face-attendance/sites').status_code==403
    f.state.actor=f.actor
    monkeypatch.setenv('FACE_PILOT_ACTOR_IDS',str(f.leader.id))
    assert f.client.get('/face-attendance/sites').status_code==403


def test_pessoas_nao_piloto_mantem_fluxo_manual_preexistente(pilot):
    f=pilot
    assert f.client.post('/registro-horas/',json=manual(f,[f.target2])).status_code==200
    assert f.client.post('/registro-horas/',json=manual(f,[f.target2])).status_code==200


def test_capabilities_sem_tabelas_faciais_nem_ddl(integration,monkeypatch):
    f=integration;monkeypatch.setenv('DB_NAME','unidal')
    monkeypatch.setenv('FACE_BIOMETRICS_ENABLED','false')
    monkeypatch.delenv('FACE_DEPLOYMENT_MODE',raising=False)
    statements=[]
    bind=f.db.get_bind()
    def record(conn,cursor,statement,parameters,context,many): statements.append(statement)
    event.listen(bind,'before_cursor_execute',record)
    try:
        # Autenticação existente continua necessária; o endpoint não consulta tabelas faciais.
        result=f.client.get('/face-attendance/capabilities')
        assert result.status_code==200 and result.json()['enabled'] is False
        assert f.client.post('/registro-horas/',json=manual(f,[f.target])).status_code==200
    finally:
        event.remove(bind,'before_cursor_execute',record)
    assert not any('face_' in s.lower() for s in statements)
    assert not any(s.strip().lower().startswith(('create ','alter ','drop ')) for s in statements)


def test_precheck_somente_leitura_identifica_schema_e_configuracao(pilot):
    f=pilot;count=f.db.query(RegistroHora).count()
    before=f.db.query(FaceAttendanceIntegration).count()
    result=check(f.db)
    assert result['schema_ready'] is True
    assert result['pilot_configuration_issues']==[]
    assert result['release_checks_pending']
    assert f.db.query(RegistroHora).count()==count
    assert f.db.query(FaceAttendanceIntegration).count()==before
    f.db.execute(text('DROP TABLE face_attendance_integrations'));f.db.commit()
    result=check(f.db)
    assert result['schema_ready'] is False
    assert 'face_attendance_integrations' in result['missing_tables']


def test_alembic_tem_um_so_head_e_merge_nao_altera_dados():
    from pathlib import Path
    from alembic.config import Config
    from alembic.script import ScriptDirectory
    cfg=Config()
    cfg.set_main_option('script_location',str(Path(__file__).parents[1]/'alembic'))
    scripts=ScriptDirectory.from_config(cfg)
    assert scripts.get_heads()==['c5a7f0831e2d']
    revision=scripts.get_revision('d26c12290100')
    assert set(revision.down_revision)=={'a72c4e9b6100','c26c12280300'}
    assert revision.module.upgrade() is None


def test_readiness_aceita_migracoes_posteriores_sem_aceitar_revisoes_incompletas():
    from app.services.face_readiness import migration_includes_facial
    for revision in ['d26c12290100', 'a6c34e29b715', 'b48d91c73e6f', 'c5a7f0831e2d']:
        assert migration_includes_facial([revision])
    for revisions in [[], ['a72c4e9b6100'], ['c26c12280300'], ['inexistente'], ['d26c12290100', 'a6c34e29b715']]:
        assert not migration_includes_facial(revisions)
