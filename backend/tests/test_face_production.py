"""Uso operacional sem listas de piloto, mantendo autorização e validações."""
import os
import secrets
import subprocess
import sys
from pathlib import Path

import pytest
from test_face_rollout import pilot
from test_face_attendance import flow
from test_face_apontamento import integration, confirmed, convert, manual
from app.models.cliente import Cliente
from app.models.face_attendance import FaceAttendanceIntegration, FaceAttendanceMark
from app.models.obra import Obra
from app.models.registro_hora import RegistroHora
from app.services import face_rollout as rollout
from app.services.face_readiness import check


@pytest.fixture
def production(pilot, monkeypatch):
    monkeypatch.setenv('FACE_DEPLOYMENT_MODE', 'production')
    for key in ('FACE_PILOT_APPROVED', 'FACE_PILOT_SITE_IDS', 'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS'):
        monkeypatch.delenv(key, raising=False)
    return pilot


def test_operacional_dispensa_listas_e_aprovacao_do_piloto(production, monkeypatch):
    f = production
    assert rollout.biometrics_enabled() and rollout.integration_enabled()
    for key in ('FACE_PILOT_SITE_IDS', 'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS'):
        monkeypatch.setenv(key, 'invalid')
    assert rollout.integration_enabled()
    result = f.client.get('/face-attendance/capabilities').json()
    assert result['mode'] == 'production' and result['enabled']
    assert result['integration_enabled'] and result['site_ids'] == []
    people = f.client.get('/biometrics/enrollment/users').json()
    assert {f.target.id, f.target2.id}.issubset({p['id'] for p in people})
    report = check(f.db)
    assert report['configured_for_production'] and not report['configured_for_pilot']
    assert report['pilot_configuration_issues'] == []


def test_outro_cliente_obra_responsavel_e_funcionario(production):
    f = production
    client = Cliente(nome='Outro cliente real')
    obra = Obra(nome='Outra obra', cliente=client)
    f.db.add(obra); f.db.commit()
    config = f.client.get('/face-attendance/configuration').json()
    assert obra.id in {o['id'] for o in config['obras']}
    assert f.outsider.id in {u['id'] for u in config['leaders']}
    assert f.start(obra_id=obra.id).status_code == 409  # GPS ainda não configurado
    response = f.client.put(f'/face-attendance/sites/{obra.id}', json={
        'latitude':39.7, 'longitude':-8.8, 'radius_m':100, 'max_accuracy_m':30,
        'leader_ids':[f.outsider.id]})
    assert response.status_code == 200, response.text
    f.state.actor = f.leader
    assert f.start(obra_id=obra.id).status_code == 403  # não autorizado nesta obra
    f.state.actor = f.outsider
    assert obra.id in {o['obra_id'] for o in f.client.get('/face-attendance/sites').json()}
    row = f.start(obra_id=obra.id).json()
    response = f.capture(row['id'], f.target2.id)
    assert response.status_code == 200, response.text
    row = response.json()
    assert f.complete(row).status_code == 200
    response = convert(f, row)
    assert response.status_code == 200, response.text
    record = f.db.get(RegistroHora, response.json()['apontamento_id'])
    assert record.cliente_id == client.id and record.obra_id == obra.id
    assert record.usuario_id == f.outsider.id
    assert {p.user_id for p in record.equipa} == {f.target2.id}


@pytest.mark.parametrize('fix', [dict(latitude=40), dict(accuracy_m=31), dict(mocked=True)])
def test_operacional_preserva_gps(production, fix):
    f = production
    row = f.start().json()
    assert f.capture(row['id'], f.target2.id, **fix).status_code == 422
    assert f.db.query(FaceAttendanceMark).count() == 0


def test_perfis_inativos_motoristas_e_configuracao_admin(production):
    f = production
    f.state.actor = f.target  # motorista não passa a responsável
    caps = f.client.get('/face-attendance/capabilities').json()
    assert not caps['enabled']
    assert f.start().status_code == 403
    f.state.actor = f.outsider
    assert f.client.get('/face-attendance/configuration').status_code == 403
    assert f.client.get('/biometrics/enrollment/users').status_code == 403
    f.outsider.is_active = False; f.db.commit()
    assert not f.client.get('/face-attendance/capabilities').json()['enabled']
    assert f.start().status_code == 403


def test_operacional_impede_duplicacao_e_preserva_vinculo_apos_pausa(production, monkeypatch):
    f = production
    row = confirmed(f, [f.target2])
    rid = convert(f, row).json()['apontamento_id']
    assert convert(f, row).json()['already_created'] is True
    assert f.db.query(RegistroHora).count() == 1
    assert f.db.query(FaceAttendanceIntegration).count() == 1
    assert f.client.post('/registro-horas/', json=manual(f, [f.target2])).status_code == 409
    for flag in ('FACE_BIOMETRICS_ENABLED', 'FACE_ATTENDANCE_ENABLED', 'FACE_ATTENDANCE_INTEGRATION_ENABLED'):
        monkeypatch.setenv(flag, 'false')
    assert f.start().status_code == 503
    assert f.client.delete(f'/registro-horas/{rid}').status_code == 409
    assert f.client.post('/registro-horas/', json=manual(f, [f.target2])).status_code == 409
    assert f.client.put(f'/registro-horas/{rid}', json=manual(f, [f.target])).status_code == 409
    assert f.client.put(f'/registro-horas/{rid}', json=manual(f, [f.target2], metros_quadrados='250')).status_code == 200


def test_operacional_mantem_apontamentos_so_manuais_e_recusa_face_duplicada(production):
    f = production
    assert f.client.post('/registro-horas/', json=manual(f, [f.target2])).status_code == 200
    assert f.client.post('/registro-horas/', json=manual(f, [f.target2])).status_code == 200
    row = f.start().json()
    row = f.capture(row['id'], f.target2.id).json()
    assert f.complete(row).status_code == 409
    assert f.db.query(FaceAttendanceMark).count() == 0


def test_vinculo_criado_no_piloto_continua_protegido_apos_transicao(pilot, monkeypatch):
    f = pilot
    row = confirmed(f)
    rid = convert(f, row).json()['apontamento_id']
    monkeypatch.setenv('FACE_DEPLOYMENT_MODE', 'production')
    for key in ('FACE_PILOT_APPROVED', 'FACE_PILOT_SITE_IDS', 'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS'):
        monkeypatch.delenv(key, raising=False)
    response = f.client.get(f'/face-attendance/sessions/{row["id"]}/apontamento')
    assert response.status_code == 200 and response.json()['apontamento_id'] == rid
    assert f.client.delete(f'/registro-horas/{rid}').status_code == 409
    assert f.client.post('/registro-horas/', json=manual(f, [f.target])).status_code == 409
    assert f.client.put(f'/registro-horas/{rid}', json=manual(f, [f.target], observacao='Continuar')).status_code == 200


@pytest.mark.parametrize('key', ['FACE_DEPLOYMENT_MODE', 'FACE_SCHEMA_READY', 'FACE_BIOMETRICS_ENABLED', 'FACE_ATTENDANCE_ENABLED'])
def test_operacional_falha_fechado_sem_ativacao_explicita(production, monkeypatch, key):
    monkeypatch.delenv(key)
    assert production.start().status_code == 503


def test_modo_desconhecido_nao_abre_operacao(production, monkeypatch):
    monkeypatch.setenv('FACE_DEPLOYMENT_MODE', 'typo')
    assert production.start().status_code == 503


@pytest.mark.parametrize('strong_key', [True, False])
def test_arranque_completo_exige_jwt_forte_em_modo_operacional(strong_key):
    env = os.environ.copy()
    env.update(DB_NAME='unidal', DB_HOST='sem-ligacao-de-testes', DB_SQL_ECHO='false',
               FACE_DEPLOYMENT_MODE='production', FACE_SCHEMA_READY='true',
               FACE_BIOMETRICS_ENABLED='true', FACE_ATTENDANCE_ENABLED='true',
               JWT_SECRET_KEY=secrets.token_urlsafe(48) if strong_key else '')
    result = subprocess.run([sys.executable, '-c', 'from app.main import app; print("ARRANQUE_OK")'],
        cwd=Path(__file__).parents[1], env=env, capture_output=True, text=True, timeout=30)
    if strong_key:
        assert result.returncode == 0, result.stderr
        assert 'ARRANQUE_OK' in result.stdout
    else:
        assert result.returncode != 0 and 'JWT_SECRET_KEY' in result.stderr
