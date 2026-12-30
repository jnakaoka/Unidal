"""Prepara um Compose privado completo e o seletor local, sem executar Docker."""
import argparse
import copy
import json
import os
import re
from pathlib import Path, PureWindowsPath

PROJECT = 'unidal'
TARGETS = ('api', 'frontend')
CRITICAL_ENV = ('DB_HOST', 'DB_NAME', 'DB_USER', 'DB_PASSWORD', 'JWT_SECRET_KEY', 'FACE_EMBEDDING_KEY',
                'FACE_DEPLOYMENT_MODE', 'FACE_SCHEMA_READY', 'FACE_BIOMETRICS_ENABLED',
                'FACE_ATTENDANCE_ENABLED', 'FACE_ATTENDANCE_INTEGRATION_ENABLED', 'FACE_PILOT_APPROVED',
                'FACE_PILOT_ACTOR_IDS', 'FACE_PILOT_EMPLOYEE_IDS', 'FACE_PILOT_SITE_IDS',
                'FACE_ATTENDANCE_PROJETO_ID', 'FACE_ATTENDANCE_TIMEZONE', 'FACE_YUNET_MODEL', 'FACE_SFACE_MODEL')


def require(condition, message):
    if not condition:
        raise ValueError(message)


def environment(value):
    if isinstance(value, dict):
        return {key: str(val) for key, val in value.items()}
    return dict(item.split('=', 1) for item in (value or []))


def physical(key, definition):
    return definition.get('name') or (key if definition.get('external') else f'{PROJECT}_{key}')


def reference(result, section, key, definition):
    resources = result.setdefault(section, {})
    name = physical(key, definition)
    for existing, item in resources.items():
        if physical(existing, item) == name:
            return existing
    chosen = key
    while chosen in resources:
        chosen = 'active_' + chosen
    resources[chosen] = {'external': True, 'name': name}
    return chosen


def remap_service(result, active, original):
    service = copy.deepcopy(original)
    networks = service.get('networks', {})
    if isinstance(networks, list):
        networks = {key: {} for key in networks}
    service['networks'] = {
        reference(result, 'networks', key, active['networks'][key]): options
        for key, options in networks.items()
    }
    for mount in service.get('volumes', []):
        require(isinstance(mount, dict), 'Use Compose config --format json para normalizar os volumes.')
        if mount.get('type') == 'volume' and mount.get('source'):
            key = mount['source']
            mount['source'] = reference(result, 'volumes', key, active['volumes'][key])
    return service


def preserve_duckdns(result, container):
    """Preserva o sidecar antigo que pode já não constar no Compose do Git."""
    host, config = container['HostConfig'], container['Config']
    require(not host.get('PortBindings') and not host.get('Privileged') and not host.get('Devices')
            and not host.get('Tmpfs'),
            'DuckDNS tem opcoes especiais; rever antes de preparar a unificacao.')
    require(host.get('NetworkMode') not in ('host', 'none'), 'Rede DuckDNS inesperada.')
    restart = host.get('RestartPolicy') or {}
    policy = restart.get('Name') or 'no'
    if policy == 'on-failure' and restart.get('MaximumRetryCount'):
        policy += ':' + str(restart['MaximumRetryCount'])
    service = {'container_name': container['Name'].lstrip('/'), 'image': container['Image'],
               'environment': config.get('Env') or [], 'restart': policy,
               'read_only': bool(host.get('ReadonlyRootfs')), 'networks': {}, 'volumes': []}
    health = config.get('Healthcheck') or {}
    if health:
        service['healthcheck'] = {'test': health['Test']}
        for old, new in [('Interval','interval'), ('Timeout','timeout'), ('StartPeriod','start_period'), ('StartInterval','start_interval')]:
            if health.get(old):
                service['healthcheck'][new] = str(health[old]) + 'ns'
        if health.get('Retries'):
            service['healthcheck']['retries'] = health['Retries']
    for old, new in [('Entrypoint','entrypoint'), ('Cmd','command'), ('User','user'), ('WorkingDir','working_dir')]:
        if config.get(old):
            service[new] = config[old]
    for old, new in [('CapAdd','cap_add'), ('CapDrop','cap_drop'), ('SecurityOpt','security_opt'), ('Sysctls','sysctls'), ('ExtraHosts','extra_hosts'), ('Dns','dns')]:
        if host.get(old):
            service[new] = host[old]
    for name, options in container['NetworkSettings']['Networks'].items():
        key = reference(result, 'networks', name, {'name': name, 'external': True})
        service['networks'][key] = {'aliases': options.get('Aliases') or []}
    for index, mount in enumerate(container.get('Mounts', [])):
        require(mount['Type'] in ('bind','volume'), 'Montagem DuckDNS inesperada.')
        source = mount['Source']
        if mount['Type'] == 'volume':
            source = reference(result, 'volumes', f'duckdns_volume_{index}', {'external':True, 'name':mount['Name']})
        service['volumes'].append({'type':mount['Type'], 'source':source, 'target':mount['Destination'],
                                   'read_only':not mount['RW']})
    return service


def unify(base, active, containers):
    require(base.get('name') == PROJECT, 'Projeto base inesperado; use -p unidal no comando config.')
    require(active.get('name', PROJECT) == PROJECT, 'Projeto facial inesperado.')
    require(not base.get('include') and not active.get('include'), 'Forneca modelos resolvidos, sem include.')
    result = copy.deepcopy(base)
    services = result['services']
    require(all(key in services and key in active['services'] for key in TARGETS), 'API/frontend em falta.')
    runtime = {}
    for container in containers:
        labels = container['Config'].get('Labels') or {}
        require(labels.get('com.docker.compose.project') == PROJECT, 'Contentor de outro projeto no inventario.')
        name = labels.get('com.docker.compose.service')
        require(name and name not in runtime, 'Inventario de servicos ambiguo.')
        runtime[name] = container
    require('api' in runtime and 'db' in runtime, 'Inventario sem API ou banco.')
    require(services['db'].get('container_name') == 'unidal_db', 'Contentor de banco inesperado.')
    db_mount = [m for m in services['db'].get('volumes', []) if m.get('target') == '/var/lib/mysql']
    actual = [m for m in runtime['db']['Mounts'] if m.get('Destination') == '/var/lib/mysql']
    require(len(db_mount) == len(actual) == 1 and db_mount[0]['type'] == actual[0]['Type'] == 'volume',
            'Montagem do banco inesperada.')
    key = db_mount[0]['source']
    require(physical(key, result['volumes'][key]) == actual[0]['Name'], 'Volume do banco diferente do volume em uso.')
    for name, service in services.items():
        if name in TARGETS or name not in runtime:
            continue
        actual_mounts = {m['Destination']: m for m in runtime[name].get('Mounts', [])}
        for mount in service.get('volumes', []):
            target = mount.get('target')
            observed = actual_mounts.get(target)
            require(observed and observed['Type'] == mount.get('type'), f'Montagem divergente no servico {name}.')
            if mount.get('type') == 'volume' and mount.get('source'):
                key = mount['source']
                require(physical(key, result['volumes'][key]) == observed.get('Name'),
                        f'Volume divergente no servico {name}.')
            elif mount.get('type') == 'bind':
                normalize = lambda value: str(value).replace('\\','/').rstrip('/').casefold()
                require(normalize(mount['source']) == normalize(observed['Source']),
                        f'Pasta divergente no servico {name}.')
    api = active['services']['api']
    require(api.get('entrypoint') == ['uvicorn'] and not api.get('build'), 'Arranque API inesperado.')
    require(not active['services']['frontend'].get('build'), 'Frontend ativo deve usar imagem pronta.')
    env, current = environment(api.get('environment')), environment(runtime['api']['Config'].get('Env'))
    for key in CRITICAL_ENV:
        require(env.get(key) == current.get(key), f'Configuracao ativa difere do runtime: {key}.')
    require(env.get('JWT_SECRET_KEY') and env.get('FACE_EMBEDDING_KEY'), 'Chaves de producao em falta.')
    require(api['image'] in (runtime['api']['Image'], runtime['api']['Config']['Image']), 'Imagem ativa da API difere do runtime.')
    for mount in api.get('volumes', []):
        require(mount.get('target') not in ('/app','/app/app','/app/alembic','/app/alembic.ini'),
                'API ativa ainda monta codigo antigo sobre a imagem.')
    for name in TARGETS:
        old = services[name]
        services[name] = remap_service(result, active, active['services'][name])
        if old.get('depends_on') and not services[name].get('depends_on'):
            services[name]['depends_on'] = copy.deepcopy(old['depends_on'])
    for name, container in runtime.items():
        if name not in services:
            require(name == 'duckdns', 'Servico fora do Compose base; rever antes de unificar.')
            services[name] = preserve_duckdns(result, container)
    require(all(value == services[name] for name, value in base['services'].items() if name not in TARGETS),
            'Um servico protegido seria alterado.')
    return result


def selector(content, active_path):
    require(Path(active_path).is_absolute() or PureWindowsPath(active_path).is_absolute(), 'Caminho ativo deve ser absoluto.')
    require('\n' not in active_path and '\r' not in active_path, 'Caminho invalido.')
    lines = [line for line in content.splitlines(keepends=True)
             if not re.match(r'^\s*(?:export\s+)?(?:UNIDAL_COMPOSE_SOURCE|COMPOSE_FILE)\s*=', line)]
    text = ''.join(lines)
    if text and not text.endswith('\n'):
        text += '\n'
    return text + 'COMPOSE_FILE=docker-compose.yml\nUNIDAL_COMPOSE_SOURCE=' + json.dumps(active_path.replace('\\','/'), ensure_ascii=False) + '\n'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ('base','active','runtime','destination','root_env','env_destination'):
        parser.add_argument('--' + arg.replace('_','-'), required=True, type=Path)
    parser.add_argument('--active-path', required=True)
    args = parser.parse_args()
    inputs = {path.resolve() for path in (args.base,args.active,args.runtime,args.root_env)}
    outputs = (args.destination,args.env_destination)
    require(len({p.resolve() for p in outputs}) == 2, 'Destinos devem ser distintos.')
    require(all(p.resolve() not in inputs and not p.exists() for p in outputs), 'Destino existente ou igual a uma entrada.')
    load = lambda path: json.loads(path.read_text(encoding='utf-8-sig'))
    result = unify(load(args.base), load(args.active), load(args.runtime))
    env = selector(args.root_env.read_text(encoding='utf-8-sig') if args.root_env.exists() else '', args.active_path)
    old_mask = os.umask(0o077)
    try:
        with args.destination.open('x', encoding='utf-8') as output:
            json.dump(result, output, indent=2, ensure_ascii=False)
            output.write('\n')
        with args.env_destination.open('x', encoding='utf-8') as output:
            output.write(env)
    finally:
        os.umask(old_mask)
    print('Compose completo candidato e seletor local preparados; nenhum servico foi alterado.')
    print('Servicos incluidos:', ', '.join(sorted(result['services'])))


if __name__ == '__main__':
    main()
