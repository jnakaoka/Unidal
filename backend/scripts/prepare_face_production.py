"""Prepara um Compose operacional privado a partir do Compose facial ativo.
Não liga à base, não muda chaves e não executa Docker nem aplica a configuração.
"""
import argparse
import copy
import json
import os
from pathlib import Path

from cryptography.fernet import Fernet


PILOT_KEYS = ('FACE_PILOT_APPROVED', 'FACE_PILOT_SITE_IDS', 'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS')


def prepare(source, image):
    config = copy.deepcopy(source)
    api = config['services']['api']
    env = api['environment']
    if isinstance(env, list):
        env = dict(item.split('=', 1) for item in env)
        api['environment'] = env
    if str(env.get('DB_NAME', '')).strip() != 'unidal':
        raise ValueError('Base inesperada; nenhuma configuracao preparada.')
    if len(env.get('JWT_SECRET_KEY', '')) < 32 or env.get('JWT_SECRET_KEY') == 'secret_unidal':
        raise ValueError('Configuracao JWT insuficiente; nenhuma chave foi alterada.')
    Fernet(env.get('FACE_EMBEDDING_KEY', '').encode())
    if str(env.get('FACE_SCHEMA_READY', '')).lower() not in {'true', '1', 'yes'}:
        raise ValueError('Esquema facial ainda nao assinalado como preparado.')
    if not image or any(c.isspace() for c in image):
        raise ValueError('Indique a imagem candidata que inclui o modo operacional.')
    for key in PILOT_KEYS:
        env.pop(key, None)
    env['FACE_DEPLOYMENT_MODE'] = 'production'
    # Preserva as flags de ativação existentes, o projeto, as chaves e os modelos.
    api['image'] = image
    return config


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, type=Path)
    parser.add_argument('--destination', required=True, type=Path)
    parser.add_argument('--image', required=True)
    args = parser.parse_args()
    if args.source.resolve() == args.destination.resolve():
        parser.error('O destino deve ser uma copia candidata, nao o ficheiro ativo.')
    result = prepare(json.loads(args.source.read_text(encoding='utf-8-sig')), args.image)
    previous = os.umask(0o077)
    try:
        with args.destination.open('x', encoding='utf-8') as output:
            json.dump(result, output, indent=2, ensure_ascii=False)
            output.write('\n')
    finally:
        os.umask(previous)
    print('Configuracao candidata preparada:', args.destination.name)
    print('Chaves, dados, redes e permissoes de ficheiros preservados; nenhuma publicacao executada.')


if __name__ == '__main__':
    main()
