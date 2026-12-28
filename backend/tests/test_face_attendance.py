"""Fluxo HTTP completo com SQLite isolado e motor facial simulado.
PYTHONPATH=backend python -m pytest --noconftest backend/tests/test_face_attendance.py -q
"""
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from uuid import uuid4
import pytest
from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.database import Base
from app.dependencies.auth import get_current_user
from app.models.cliente import Cliente
from app.models.face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark
from app.models.face_profile import FaceProfile
from app.models.obra import Obra
from app.models.perfil import Perfil
from app.models.user import User
from app.routes import face_attendance as route
from app.services import face_profile
from app.services.face_engine import FaceEmbedding, FaceEngine, FaceEngineError, get_face_engine


class Engine(FaceEngine):
    def extract_embedding(self, image):
        if image == b'none':
            raise FaceEngineError('Nenhum rosto detetado.')
        return FaceEmbedding([0., 1.] if image == b'other' else [1., 0.], 'test')


@pytest.fixture
def flow(monkeypatch):
    monkeypatch.setenv('FACE_BIOMETRICS_ENABLED', 'true')
    monkeypatch.setenv('FACE_ATTENDANCE_ENABLED', 'true')
    monkeypatch.setenv('FACE_EMBEDDING_KEY', Fernet.generate_key().decode())
    engine = create_engine('sqlite://', poolclass=StaticPool, connect_args={'check_same_thread': False})
    Base.metadata.create_all(engine)
    db = Session(engine)
    admin_role = Perfil(nome='admin', is_active=True)
    operator_role = Perfil(nome='operador', is_active=True)
    driver_role = Perfil(nome='motorista', is_active=True)
    def person(name, role):
        return User(name=name, email=str(uuid4())+'@example.com', empresa='TESTE', hashed_password='unused', is_active=True, perfil=role)
    actor = person('Chefe', admin_role)
    leader = person('Chefe autorizado', operator_role)
    outsider = person('Outro chefe', operator_role)
    target = person('João da Silva', driver_role)
    target2 = person('Maria Teste', driver_role)
    client_row = Cliente(nome='Cliente')
    obra = Obra(nome='Obra A', cliente=client_row)
    db.add_all([actor, leader, outsider, target, target2, obra]);db.flush()
    profiles = [FaceProfile(user_id=u.id, embedding=face_profile._serialize_embedding([1., 0.]), model_version='test', is_active=True) for u in [target, target2]]
    site = FaceAttendanceSite(obra_id=obra.id, latitude=39.7, longitude=-8.8, radius_m=100, max_accuracy_m=30, leader_ids=[leader.id], updated_by=actor.id, updated_at=datetime.now(timezone.utc).replace(tzinfo=None))
    db.add_all([site, *profiles]);db.commit()
    state = SimpleNamespace(actor=actor)
    app = FastAPI();app.include_router(route.router, prefix='/face-attendance')
    app.dependency_overrides[get_current_user] = lambda: state.actor
    app.dependency_overrides[route.get_db] = lambda: db
    app.dependency_overrides[get_face_engine] = Engine
    with TestClient(app) as client:
        def start(**kw):
            return client.post('/face-attendance/sessions', json={'id':str(uuid4()), 'obra_id':obra.id, 'kind':'entrada', **kw})
        def capture(sid, uid=None, data=b'photo', **fix_kw):
            fix = {'latitude':39.7, 'longitude':-8.8, 'accuracy_m':5, 'timestamp':datetime.now(timezone.utc).isoformat(), 'mocked':False, **fix_kw}
            import json
            return client.post(f'/face-attendance/sessions/{sid}/captures', data={'user_id':uid or target.id, 'location':json.dumps(fix)}, files={'image':('photo.jpg',data,'image/jpeg')})
        def complete(row, **kw):
            return client.post(f'/face-attendance/sessions/{row["id"]}/complete', json={'capture_ids':[c['id'] for c in row['captures']], **kw})
        yield SimpleNamespace(db=db, app=app, client=client, actor=actor, leader=leader, outsider=outsider, target=target, target2=target2, site=site, obra=obra, profiles=profiles, state=state, start=start, capture=capture, complete=complete)
    db.close();engine.dispose()


def test_so_grava_pontos_na_conclusao_e_preserva_horas(flow):
    f=flow
    row=f.start().json()
    row=f.capture(row['id']).json()
    row=f.capture(row['id'], f.target2.id).json()
    assert f.db.query(FaceAttendanceCapture).count()==2
    assert f.db.query(FaceAttendanceMark).count()==0
    response=f.complete(row)
    assert response.status_code==200,response.text
    assert response.json()['status']=='completed'
    marks=f.db.query(FaceAttendanceMark).all()
    assert len(marks)==2
    for mark in marks:
        capture=f.db.get(FaceAttendanceCapture,mark.capture_id)
        assert mark.marked_at==capture.captured_at
        assert mark.recorded_at>=mark.marked_at
        assert mark.leader_id==f.actor.id and mark.obra_id==f.obra.id
    assert f.complete(row).status_code==200
    assert f.db.query(FaceAttendanceMark).count()==2
    assert f.capture(row['id']).status_code==409


@pytest.mark.parametrize('fix', [dict(latitude=40), dict(accuracy_m=31), dict(mocked=True), dict(timestamp='2020-01-01T00:00:00Z'), dict(timestamp='2099-01-01T00:00:00Z'), dict(latitude=100), dict(accuracy_m=0),dict(timestamp='2026-01-01T00:00:00')])
def test_gps_invalido_nunca_entra_na_lista(flow,fix):
    row=flow.start().json()
    assert flow.capture(row['id'],**fix).status_code==422
    assert flow.db.query(FaceAttendanceCapture).count()==0
    assert flow.db.query(FaceAttendanceMark).count()==0


@pytest.mark.parametrize('data',[b'other',b'none'])
def test_rosto_rejeitado_nao_fica_pendente(flow,data):
    row=flow.start().json()
    assert flow.capture(row['id'],data=data).status_code==422
    assert flow.db.query(FaceAttendanceCapture).count()==0


def test_recuperacao_lista_duplicados_e_remocao(flow):
    f=flow;row=f.start().json();row=f.capture(row['id']).json()
    assert f.capture(row['id']).status_code==409
    loaded=f.client.get('/face-attendance/sessions').json()[0]
    assert loaded['captures']==row['captures']
    removed=f.client.delete(f'/face-attendance/sessions/{row["id"]}/captures/{row["captures"][0]["id"]}')
    assert removed.status_code==200 and removed.json()['captures']==[]
    assert f.db.query(FaceAttendanceMark).count()==0
    assert f.capture(row['id']).status_code==200


def test_confirmacao_exige_lista_exata_sem_pontos_parciais(flow):
    f=flow;row=f.start().json();row=f.capture(row['id']).json();row2=f.capture(row['id'],f.target2.id).json()
    assert f.complete(row).status_code==409
    assert f.db.query(FaceAttendanceMark).count()==0
    ids=[c['id'] for c in row2['captures']]
    assert f.complete(row2,capture_ids=ids+ids).status_code==409
    assert f.db.query(FaceAttendanceMark).count()==0


@pytest.mark.parametrize('fault',['revoked','inactive','reenrolled','site'])
def test_revalida_perfis_e_zona_antes_da_conclusao(flow,fault):
    f=flow;row=f.start().json();row=f.capture(row['id']).json();row=f.capture(row['id'],f.target2.id).json()
    if fault=='revoked':f.profiles[1].is_active=False
    elif fault=='inactive':f.target2.is_active=False
    elif fault=='reenrolled':f.profiles[1].embedding=face_profile._serialize_embedding([1.,0.])
    else:f.site.latitude=40
    f.db.commit()
    assert f.complete(row).status_code==409
    assert f.db.query(FaceAttendanceMark).count()==0
    assert f.db.get(FaceAttendanceSession,row['id']).status=='open'


def test_chefes_autorizados_na_obra_e_propriedade_da_sessao(flow):
    f=flow;f.state.actor=f.leader
    row=f.start().json();assert 'id' in row
    assert f.capture(row['id']).status_code==200
    assert len(f.client.get('/face-attendance/sites').json())==1
    f.state.actor=f.outsider
    assert f.start().status_code==403
    assert f.client.get('/face-attendance/sites').json()==[]
    assert f.client.get(f'/face-attendance/sessions/{row["id"]}').status_code==403
    assert f.client.put(f'/face-attendance/sites/{f.obra.id}',json={'latitude':0,'longitude':0,'radius_m':100,'max_accuracy_m':30}).status_code==403


def test_perfil_inativo_ou_motorista_nao_pode_operar(flow):
    f=flow;f.state.actor=f.target
    assert f.start().status_code==403
    f.state.actor=f.leader;f.leader.is_active=False
    assert f.start().status_code==403


def test_sem_autenticacao_e_funcionalidades_desativadas(flow,monkeypatch):
    f=flow;monkeypatch.setenv('FACE_ATTENDANCE_ENABLED','false');assert f.start().status_code==503
    monkeypatch.setenv('FACE_ATTENDANCE_ENABLED','true');monkeypatch.setenv('FACE_BIOMETRICS_ENABLED','false');assert f.start().status_code==503
    monkeypatch.setenv('FACE_BIOMETRICS_ENABLED','true');f.app.dependency_overrides.pop(get_current_user)
    assert f.start().status_code==401


def test_busca_por_nome_sem_acento_so_perfis_ativos(flow):
    f=flow;row=f.start().json()
    result=f.client.get('/face-attendance/employees',params={'q':'joao','session_id':row['id']})
    assert result.status_code==200
    assert result.json()==[dict(id=f.target.id,name='João da Silva',empresa='TESTE')]
    f.profiles[0].is_active=False;f.db.commit()
    assert f.client.get('/face-attendance/employees',params={'q':'joao','session_id':row['id']}).json()==[]


def test_cancelamento_e_expiracao_nao_gravam(flow):
    f=flow;row=f.start().json();row=f.capture(row['id']).json()
    assert f.client.post(f'/face-attendance/sessions/{row["id"]}/cancel').status_code==200
    assert f.complete(row).status_code==409
    row=f.start().json();row=f.capture(row['id']).json()
    f.db.get(FaceAttendanceSession,row['id']).expires_at=datetime.now(timezone.utc).replace(tzinfo=None)-timedelta(seconds=1);f.db.commit()
    assert f.complete(row).status_code==409
    assert f.db.query(FaceAttendanceMark).count()==0


def test_inicio_idempotente_e_obra_sem_configuracao(flow):
    f=flow;sid=str(uuid4());assert f.start(id=sid).status_code==200
    assert f.start(id=sid).json()['id']==sid
    assert f.db.query(FaceAttendanceSession).count()==1
    f.db.delete(f.site);f.db.commit()
    assert f.start().status_code==409


def test_configuracao_admin_e_limites(flow):
    f=flow
    payload={'latitude':39.7,'longitude':-8.8,'radius_m':100,'max_accuracy_m':30,'leader_ids':[f.leader.id]}
    assert f.client.put(f'/face-attendance/sites/{f.obra.id}',json=payload).status_code==200
    for change in [dict(radius_m=5),dict(max_accuracy_m=100),dict(leader_ids=[f.target.id])]:
        assert f.client.put(f'/face-attendance/sites/{f.obra.id}',json={**payload,**change}).status_code==422


def test_falha_na_gravacao_do_lote_faz_rollback_total(flow):
    from sqlalchemy import event
    f=flow;row=f.start().json();row=f.capture(row['id']).json();row=f.capture(row['id'],f.target2.id).json()
    count=0
    def fail_second(mapper, connection, target):
        nonlocal count
        count+=1
        if count==2:raise RuntimeError('simulated write failure')
    event.listen(FaceAttendanceMark,'before_insert',fail_second)
    try:
        with pytest.raises(RuntimeError,match='simulated write failure'):
            f.complete(row)
    finally:event.remove(FaceAttendanceMark,'before_insert',fail_second)
    assert f.db.query(FaceAttendanceMark).count()==0
    assert f.db.get(FaceAttendanceSession,row['id']).status=='open'
    assert f.complete(row).status_code==200
    assert f.db.query(FaceAttendanceMark).count()==2


def test_migration_cria_e_remove_somente_tabelas_novas():
    import importlib.util
    from pathlib import Path
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import inspect
    file=Path(__file__).parents[1]/'alembic/versions/a26c12280100_face_attendance_sessions.py'
    spec=importlib.util.spec_from_file_location('attendance_migration',file)
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    engine=create_engine('sqlite://')
    names={'face_attendance_sites','face_attendance_sessions','face_attendance_captures','face_attendance_marks'}
    with engine.begin() as conn:
        Base.metadata.create_all(conn,tables=[t for t in Base.metadata.sorted_tables if t.name not in names])
        module.op=Operations(MigrationContext.configure(conn))
        module.upgrade()
        for name in names:
            assert {c['name'] for c in inspect(conn).get_columns(name)}==set(Base.metadata.tables[name].columns.keys())
        assert len(inspect(conn).get_unique_constraints('face_attendance_captures'))==1
        module.downgrade()
        assert not names.intersection(inspect(conn).get_table_names())
        assert 'users' in inspect(conn).get_table_names()
    engine.dispose()


def test_historico_recupera_conclusao_apos_perda_de_resposta(flow):
    f=flow;row=f.start().json();row=f.capture(row['id']).json();assert f.complete(row).status_code==200
    assert f.client.get('/face-attendance/sessions').json()==[]
    history=f.client.get('/face-attendance/history').json()
    assert len(history)==1 and history[0]['status']=='completed'
    assert history[0]['captures']==row['captures']
    f.state.actor=f.leader
    assert f.client.get('/face-attendance/history').json()==[]
