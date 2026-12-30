"""Preparação offline: nunca substituir ficheiro ativo nem rodar segredos."""
import copy
import json
import os
import secrets
import subprocess
import sys
from pathlib import Path

import pytest
from cryptography.fernet import Fernet
from scripts.prepare_face_production import prepare


@pytest.fixture
def config():
    return {'services': {
        'api': {'image':'sha256:anterior', 'container_name':'unidal_api',
                'entrypoint':['uvicorn'], 'command':['app.main:app'],
                'environment': {'DB_NAME':'unidal', 'DB_HOST':'db',
                    'DB_PASSWORD':secrets.token_urlsafe(32), 'JWT_SECRET_KEY':secrets.token_urlsafe(48),
                    'FACE_EMBEDDING_KEY':Fernet.generate_key().decode(), 'FACE_DEPLOYMENT_MODE':'pilot',
                    'FACE_SCHEMA_READY':'true', 'FACE_PILOT_APPROVED':'true',
                    'FACE_PILOT_ACTOR_IDS':'2,364', 'FACE_PILOT_EMPLOYEE_IDS':'364', 'FACE_PILOT_SITE_IDS':'560',
                    'FACE_ATTENDANCE_PROJETO_ID':'1', 'FACE_ATTENDANCE_TIMEZONE':'Europe/Lisbon',
                    'FACE_BIOMETRICS_ENABLED':'true', 'FACE_ATTENDANCE_ENABLED':'true',
                    'FACE_ATTENDANCE_INTEGRATION_ENABLED':'true'},
                'volumes':[{'type':'bind','source':'C:/dados','target':'/app/data','read_only':False}],
                'networks':{'unidal_internal':{},'unidal_proxy':{}}},
        'frontend': {'image':'sha256:frontend'}},
        'networks':{'unidal_internal':{'external':True},'unidal_proxy':{'external':True}}}


def test_prepare_preserva_runtime_chaves_e_cadastros(config):
    before = copy.deepcopy(config)
    candidate = prepare(config, 'unidal-api:operacional-candidato')
    assert config == before
    current = before['services']['api']['environment']
    result = candidate['services']['api']['environment']
    assert result['FACE_DEPLOYMENT_MODE'] == 'production'
    assert not any(key.startswith('FACE_PILOT_') for key in result)
    for key in current:
        if not key.startswith('FACE_PILOT_') and key != 'FACE_DEPLOYMENT_MODE':
            assert result[key] == current[key]
    for key in ('volumes','networks','command','entrypoint','container_name'):
        assert candidate['services']['api'][key] == before['services']['api'][key]
    assert candidate['services']['frontend'] == before['services']['frontend']
    assert candidate['networks'] == before['networks']
    assert candidate['services']['api']['image'] == 'unidal-api:operacional-candidato'


def test_prepare_preserva_ativacao_desligada(config):
    config['services']['api']['environment']['FACE_BIOMETRICS_ENABLED'] = 'false'
    assert prepare(config, 'image')['services']['api']['environment']['FACE_BIOMETRICS_ENABLED'] == 'false'


@pytest.mark.parametrize('key,value', [('DB_NAME','unidal_face_mobile'),('JWT_SECRET_KEY',''),('FACE_EMBEDDING_KEY',''),('FACE_SCHEMA_READY','false')])
def test_prepare_recusa_configuracao_insegura_ou_outro_destino(config, key, value):
    config['services']['api']['environment'][key] = value
    with pytest.raises(ValueError):
        prepare(config, 'image')


def test_prepare_aceita_environment_em_lista(config):
    config['services']['api']['environment'] = [f'{k}={v}' for k,v in config['services']['api']['environment'].items()]
    assert prepare(config, 'image')['services']['api']['environment']['FACE_DEPLOYMENT_MODE'] == 'production'


def test_cli_nao_expoe_segredos_nem_sobrescreve_ficheiros(config, tmp_path):
    script = Path(__file__).parents[1] / 'scripts/prepare_face_production.py'
    source, target = tmp_path/'ativo.json', tmp_path/'candidato.json'
    raw = json.dumps(config)
    source.write_text(raw)
    cmd = [sys.executable,str(script),'--source',str(source),'--destination',str(target),'--image','image']
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
    assert result.returncode == 0, result.stderr
    for secret in ('JWT_SECRET_KEY','FACE_EMBEDDING_KEY','DB_PASSWORD'):
        assert config['services']['api']['environment'][secret] not in result.stdout + result.stderr
    assert source.read_text() == raw
    before = target.read_bytes()
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
    assert result.returncode != 0 and target.read_bytes() == before
    cmd[cmd.index('--destination') + 1] = str(source)
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=15)
    assert result.returncode != 0 and source.read_text() == raw
    if os.name == 'posix':
        assert target.stat().st_mode & 0o077 == 0
