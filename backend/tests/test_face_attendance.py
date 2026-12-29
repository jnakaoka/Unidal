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
    monkeypatch.setenv('DB_NAME', 'unidal_face_mobile')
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
            return client.post('/face-attendance/sessions', json={'id':str(uuid4()), 'obra_id':obra.id, **kw})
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
    names={'face_attendance_sites','face_attendance_sessions','face_attendance_captures','face_attendance_marks','face_attendance_integrations'}
    with engine.begin() as conn:
        Base.metadata.create_all(conn,tables=[t for t in Base.metadata.sorted_tables if t.name not in names])
        module.op=Operations(MigrationContext.configure(conn))
        module.upgrade()
        spec2=importlib.util.spec_from_file_location('daily_migration', file.with_name('b26c12280200_daily_attendance.py'))
        daily=importlib.util.module_from_spec(spec2);spec2.loader.exec_module(daily)
        daily.op=module.op
        daily.upgrade()
        spec3=importlib.util.spec_from_file_location('integration_migration', file.with_name('c26c12280300_attendance_apontamento.py'))
        integration=importlib.util.module_from_spec(spec3);spec3.loader.exec_module(integration)
        integration.op=module.op
        integration.upgrade()
        for name in names:
            assert {c['name'] for c in inspect(conn).get_columns(name)}==set(Base.metadata.tables[name].columns.keys())
        assert len(inspect(conn).get_unique_constraints('face_attendance_captures'))==1
        integration.downgrade()
        daily.downgrade()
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


def test_diaria_tem_data_do_servidor_sem_entrada_saida_ou_horas(flow):
    from app.services.face_attendance import daily_date
    f=flow;row=f.start().json()
    assert row['work_date']==daily_date().isoformat()
    assert 'kind' not in row and 'horas' not in row
    assert f.start(kind='entrada').status_code==422
    assert f.start(work_date='2020-01-01').status_code==422
    row=f.capture(row['id']).json();assert f.complete(row).status_code==200
    mark=f.db.query(FaceAttendanceMark).one()
    assert mark.kind=='diaria' and mark.work_date.isoformat()==row['work_date']


def test_impede_diaria_duplicada_entre_sessoes_e_chefes(flow):
    f=flow;first=f.start().json();first=f.capture(first['id']).json()
    f.state.actor=f.leader
    second=f.start().json();second=f.capture(second['id']).json();second=f.capture(second['id'],f.target2.id).json()
    f.state.actor=f.actor;assert f.complete(first).status_code==200
    f.state.actor=f.leader
    response=f.complete(second)
    assert response.status_code==409 and 'já está confirmada' in response.text
    assert f.db.query(FaceAttendanceMark).count()==1  # Maria não foi confirmada parcialmente
    third=f.start().json()
    assert f.capture(third['id']).status_code==409
    assert f.db.query(FaceAttendanceCapture).filter_by(session_id=third['id']).count()==0
    cid=next(c['id'] for c in second['captures'] if c['user_id']==f.target.id)
    row=f.client.delete(f'/face-attendance/sessions/{second["id"]}/captures/{cid}').json()
    assert f.complete(row).status_code==200
    assert f.db.query(FaceAttendanceMark).count()==2


def test_indice_da_base_impede_duas_diarias_mesmo_sem_rota(flow):
    from sqlalchemy.exc import IntegrityError
    f=flow;row=f.start().json();row=f.capture(row['id']).json();assert f.complete(row).status_code==200
    first=f.db.query(FaceAttendanceMark).one()
    other=f.start().json()
    # Outra captura distinta não pode contornar a unicidade funcionário/obra/data.
    capture=FaceAttendanceCapture(id=str(uuid4()),session_id=other['id'],user_id=f.target.id,user_name=f.target.name,
        captured_at=first.marked_at,latitude=39.7,longitude=-8.8,accuracy_m=5,location_at=first.marked_at,
        distance_m=0,similarity=1,threshold=.5,model_version='test',profile_stamp='unused')
    f.db.add(capture);f.db.flush()
    f.db.add(FaceAttendanceMark(capture_id=capture.id,session_id=other['id'],user_id=first.user_id,obra_id=first.obra_id,
        leader_id=first.leader_id,kind='diaria',work_date=first.work_date,marked_at=first.marked_at,recorded_at=first.recorded_at))
    with pytest.raises(IntegrityError):f.db.commit()
    f.db.rollback();assert f.db.query(FaceAttendanceMark).count()==1


def test_data_e_fuso_e_conclusao_depois_da_meia_noite(flow,monkeypatch):
    from datetime import date
    from app.services import face_attendance as service
    f=flow
    monkeypatch.setenv('FACE_ATTENDANCE_TIMEZONE','Europe/Lisbon')
    before=datetime(2026,6,10,22,59)  # 23:59 em Portugal, horário de verão
    monkeypatch.setattr(service,'now',lambda:before)
    row=f.start().json();assert row['work_date']=='2026-06-10'
    row=f.capture(row['id'],timestamp=before.replace(tzinfo=timezone.utc).isoformat()).json()
    after=before+timedelta(minutes=2)
    monkeypatch.setattr(service,'now',lambda:after)
    assert service.daily_date()==date(2026,6,11)
    assert f.capture(row['id'],f.target2.id,timestamp=after.replace(tzinfo=timezone.utc).isoformat()).status_code==409
    assert f.complete(row).status_code==200
    assert f.db.query(FaceAttendanceMark).one().work_date==date(2026,6,10)
    next_row=f.start().json();next_row=f.capture(next_row['id'],timestamp=after.replace(tzinfo=timezone.utc).isoformat()).json()
    assert f.complete(next_row).status_code==200
    assert {m.work_date for m in f.db.query(FaceAttendanceMark).all()}=={date(2026,6,10),date(2026,6,11)}


def test_sessoes_legadas_nao_se_transformam_em_diarias(flow):
    f=flow
    legacy=FaceAttendanceSession(id=str(uuid4()),leader_id=f.actor.id,obra_id=f.obra.id,kind='entrada',
        work_date=None,status='open',started_at=datetime.now(timezone.utc).replace(tzinfo=None),
        expires_at=datetime.now(timezone.utc).replace(tzinfo=None)+timedelta(hours=1))
    f.db.add(legacy);f.db.commit()
    assert f.client.get('/face-attendance/sessions').json()==[]
    response=f.client.get(f'/face-attendance/sessions/{legacy.id}')
    assert response.status_code==409 and 'antiga' in response.text
    assert f.db.query(FaceAttendanceMark).count()==0


def test_preparacao_diaria_repetivel_preserva_legados():
    from sqlalchemy import text, inspect
    from app.services.face_attendance_schema import ensure_daily_schema
    engine=create_engine('sqlite://')
    with engine.begin() as conn:
        conn.exec_driver_sql('CREATE TABLE face_attendance_sessions (id INTEGER PRIMARY KEY, kind VARCHAR(10))')
        conn.exec_driver_sql('CREATE TABLE face_attendance_marks (id INTEGER PRIMARY KEY, user_id INTEGER, obra_id INTEGER, kind VARCHAR(10))')
        conn.exec_driver_sql("INSERT INTO face_attendance_sessions VALUES (1,'entrada')")
        conn.exec_driver_sql("INSERT INTO face_attendance_marks VALUES (1,7,9,'entrada'),(2,7,9,'saida')")
        ensure_daily_schema(conn);ensure_daily_schema(conn)
        assert conn.execute(text('SELECT kind, work_date FROM face_attendance_marks ORDER BY id')).all()==[('entrada',None),('saida',None)]
        indexes=inspect(conn).get_indexes('face_attendance_marks')
        assert len(indexes)==1 and indexes[0]['unique']==1
    engine.dispose()


def test_diaria_em_outra_obra_na_mesma_data_e_permitida(flow):
    f=flow;row=f.start().json();row=f.capture(row['id']).json();assert f.complete(row).status_code==200
    other_obra=Obra(nome='Obra B',cliente_id=f.obra.cliente_id)
    f.db.add(other_obra);f.db.flush()
    f.db.add(FaceAttendanceSite(obra_id=other_obra.id,latitude=39.7,longitude=-8.8,radius_m=100,
        max_accuracy_m=30,leader_ids=[f.leader.id],updated_by=f.actor.id,updated_at=datetime.now(timezone.utc).replace(tzinfo=None)))
    f.db.commit()
    other=f.start(obra_id=other_obra.id).json();other=f.capture(other['id']).json()
    assert f.complete(other).status_code==200
    assert f.db.query(FaceAttendanceMark).count()==2


def test_fuso_invalido_recusa_criacao_de_diaria(flow,monkeypatch):
    monkeypatch.setenv('FACE_ATTENDANCE_TIMEZONE','Invalid/Timezone')
    assert flow.start().status_code==503
    assert flow.db.query(FaceAttendanceSession).count()==0


def test_catalogos_nativos_partilham_cadastros_com_diarias(flow):
    f=flow
    client=f.client.post('/face-attendance/catalog/clientes',json={'nome':' Cliente nativo '})
    assert client.status_code==200,client.text
    cid=client.json()['id']
    assert f.db.get(Cliente,cid).nome=='Cliente nativo'
    work=f.client.post('/face-attendance/catalog/obras',json={'nome':'Obra nativa','cliente_id':cid,'descricao':'Teste'})
    assert work.status_code==200,work.text
    wid=work.json()['id']
    assert f.db.get(Obra,wid).cliente_id==cid
    config=f.client.get('/face-attendance/configuration').json()
    assert {'id':wid,'name':'Obra nativa'} in config['obras']
    assert any(o['id']==wid and o['cliente']['id']==cid for o in f.client.get('/face-attendance/catalog/obras').json())
    assert any(c['id']==cid for c in f.client.get('/face-attendance/catalog/clientes').json())


def test_catalogos_exigem_admin_flags_e_nomes_validos(flow,monkeypatch):
    f=flow
    assert f.client.post('/face-attendance/catalog/clientes',json={'nome':'   '}).status_code==422
    assert f.client.post('/face-attendance/catalog/obras',json={'nome':'Obra','cliente_id':99999}).status_code==400
    f.state.actor=f.leader
    assert f.client.get('/face-attendance/catalog/clientes').status_code==403
    assert f.client.post('/face-attendance/catalog/obras',json={'nome':'Obra','cliente_id':f.obra.cliente_id}).status_code==403
    f.state.actor=f.actor;monkeypatch.setenv('FACE_ATTENDANCE_ENABLED','false')
    assert f.client.get('/face-attendance/catalog/obras').status_code==503


def test_nome_do_cadastro_existente_pode_receber_foto_e_depois_confirmar_diaria(flow):
    from app.routes import face_profile as face_routes
    f=flow;f.app.include_router(face_routes.router,prefix='/biometrics')
    person=User(name='João Associar',email='joao-associar@example.com',empresa='UNIDAL TESTE',
        hashed_password='unused',is_active=True,perfil=f.target.perfil)
    f.db.add(person);f.db.commit()
    count=f.db.query(User).count()
    result=f.client.get('/biometrics/enrollment/users',params={'q':'joao associar'})
    assert result.status_code==200,result.text
    assert result.json()==[dict(id=person.id,name='João Associar',empresa='UNIDAL TESTE',is_enrolled=False)]
    row=f.start().json()
    assert f.client.get('/face-attendance/employees',params={'q':'joao associar','session_id':row['id']}).json()==[]
    response=f.client.post(f'/biometrics/users/{person.id}/enroll',files={'images':('face.jpg',b'photo','image/jpeg')})
    assert response.status_code==200,response.text
    assert response.json()['user_id']==person.id
    assert f.db.query(User).count()==count  # não cria outro cadastro de funcionário
    assert f.db.query(FaceProfile).filter_by(user_id=person.id).one().is_enrolled
    result=f.client.get('/biometrics/enrollment/users',params={'q':'joao associar','enrolled_only':'true'}).json()
    assert result[0]['id']==person.id and result[0]['is_enrolled'] is True
    assert f.client.get('/face-attendance/employees',params={'q':'joao associar','session_id':row['id']}).json()[0]['id']==person.id
    captured=f.capture(row['id'],person.id)
    assert captured.status_code==200,captured.text
    assert f.complete(captured.json()).status_code==200
    assert f.db.query(FaceAttendanceMark).one().user_id==person.id


def test_pesquisa_facial_por_nome_sem_expor_email_ou_template(flow,monkeypatch):
    from app.routes import face_profile as face_routes
    f=flow;f.app.include_router(face_routes.router,prefix='/biometrics')
    f.target2.is_active=False
    f.profiles[0].is_active=False
    f.db.commit()
    rows=f.client.get('/biometrics/enrollment/users').json()
    assert not any(row['id']==f.target2.id for row in rows)
    assert any(row['id']==f.target.id and row['is_enrolled'] is False for row in rows)
    assert all(set(row)=={'id','name','empresa','is_enrolled'} for row in rows)
    assert f.client.get('/biometrics/enrollment/users',params={'q':'joao','enrolled_only':'true'}).json()==[]
    f.state.actor=f.leader
    assert f.client.get('/biometrics/enrollment/users').status_code==403
    f.state.actor=f.actor;f.actor.is_active=False
    assert f.client.get('/biometrics/enrollment/users').status_code==403
    f.actor.is_active=True;monkeypatch.setenv('FACE_BIOMETRICS_ENABLED','false')
    assert f.client.get('/biometrics/enrollment/users').status_code==503
