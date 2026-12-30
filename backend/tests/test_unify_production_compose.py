"""Testes offline, sem Docker, dados reais ou dependências do backend."""
import copy
import importlib.util
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

script = Path(__file__).parents[1] / 'scripts/unify_production_compose.py'
spec = importlib.util.spec_from_file_location('unifier', script)
unifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(unifier)


class UnificationTests(unittest.TestCase):
    def setUp(self):
        env = {'DB_NAME':'unidal', 'DB_HOST':'db', 'DB_PASSWORD':'private-database-test',
               'JWT_SECRET_KEY':'private-jwt-test-' + 'x'*48, 'FACE_EMBEDDING_KEY':'private-face-test',
               'FACE_DEPLOYMENT_MODE':'pilot', 'FACE_SCHEMA_READY':'true', 'FACE_BIOMETRICS_ENABLED':'true',
               'FACE_ATTENDANCE_ENABLED':'true', 'FACE_ATTENDANCE_INTEGRATION_ENABLED':'true'}
        self.base = {'name':'unidal', 'services':{
            'api':{'build':{'context':'C:/backend'}, 'command':['bash','start.sh'],
                   'depends_on':{'db':{'condition':'service_healthy'}}},
            'frontend':{'build':{'context':'C:/frontend'}},
            'db':{'image':'mysql:8','container_name':'unidal_db', 'environment':{'MYSQL_ROOT_PASSWORD':'root-private'},
                  'volumes':[{'type':'volume','source':'db_data','target':'/var/lib/mysql'}],
                  'networks':{'internal':{}}},
            'npm':{'image':'nginx-manager','volumes':[{'type':'bind','source':'C:/proxy','target':'/data'}]},
            'cloudflared':{'image':'cloudflare','environment':{'TUNNEL_TOKEN':'private-token'}}},
            'volumes':{'db_data':{'name':'unidal_db_data'}},
            'networks':{'internal':{'name':'unidal_internal','internal':True},'proxy':{'name':'unidal_proxy','external':True}}}
        self.active = {'services':{
            'api':{'container_name':'unidal_api','image':'sha256:working-api','entrypoint':['uvicorn'],
                   'command':['app.main:app'],'environment':env,
                   'volumes':[{'type':'bind','source':'C:/dados','target':'/app/data'}],
                   'networks':{'unidal_internal':{'aliases':['api']},'unidal_proxy':{}}},
            'frontend':{'image':'sha256:working-frontend','environment':{'NGINX_VERSION':'1'},
                        'networks':{'unidal_proxy':{}},'volumes':[{'type':'volume','source':'front_cache','target':'/app/node_modules'}]}},
            'networks':{'unidal_internal':{'name':'unidal_internal','external':True},'unidal_proxy':{'name':'unidal_proxy','external':True}},
            'volumes':{'front_cache':{'name':'existing-anonymous-volume','external':True}}}
        def container(name):
            return {'Name':'/unidal_'+name,'Image':'sha256:working-'+name,
                    'Config':{'Image':'sha256:working-'+name,'Labels':{'com.docker.compose.project':'unidal','com.docker.compose.service':name}},
                    'Mounts':[]}
        self.runtime = [container(name) for name in ('api','frontend','db','npm','cloudflared')]
        self.runtime[0]['Config']['Env'] = [f'{k}={v}' for k,v in env.items()]
        self.runtime[2]['Mounts'] = [{'Destination':'/var/lib/mysql','Type':'volume','Name':'unidal_db_data'}]
        self.runtime[3]['Mounts'] = [{'Destination':'/data','Type':'bind','Source':'c:\\proxy'}]
        self.duck = {'Name':'/duckdns','Image':'sha256:duckdns','Config':{'Image':'linuxserver/duckdns',
            'Env':['TOKEN=private-duck-token'],'Entrypoint':['/init'],
            'Labels':{'com.docker.compose.project':'unidal','com.docker.compose.service':'duckdns'}},
            'HostConfig':{'NetworkMode':'unidal_default','RestartPolicy':{'Name':'unless-stopped'}},
            'NetworkSettings':{'Networks':{'unidal_default':{'Aliases':['duckdns']}}},
            'Mounts':[{'Type':'volume','Source':'/docker/duck','Name':'duck_config','Destination':'/config','RW':True}]}

    def test_merge_preserves_secrets_data_services_and_aliases(self):
        before_base, before_active = copy.deepcopy(self.base), copy.deepcopy(self.active)
        result = unifier.unify(self.base, self.active, self.runtime + [self.duck])
        self.assertEqual(self.base, before_base)
        self.assertEqual(self.active, before_active)
        for name in ('db','npm','cloudflared'):
            self.assertEqual(result['services'][name], self.base['services'][name])
        api = result['services']['api']
        self.assertEqual(api['environment'], self.active['services']['api']['environment'])
        self.assertEqual(api['volumes'], self.active['services']['api']['volumes'])
        self.assertEqual(api['image'], 'sha256:working-api')
        self.assertNotIn('build', api)
        self.assertEqual(set(api['networks']), {'internal','proxy'})
        self.assertEqual(api['networks']['internal']['aliases'], ['api'])
        self.assertEqual(api['depends_on'], self.base['services']['api']['depends_on'])
        self.assertEqual(result['services']['duckdns']['environment'], ['TOKEN=private-duck-token'])
        self.assertEqual(result['networks']['unidal_default'], {'external':True,'name':'unidal_default'})
        self.assertEqual(result['volumes']['front_cache']['name'], 'existing-anonymous-volume')
        self.assertEqual(result['volumes']['db_data'], self.base['volumes']['db_data'])
        self.assertEqual(unifier.unify(result, self.active, self.runtime + [self.duck]), result)

    def test_preserves_auxiliary_healthcheck_without_printing_tokens(self):
        self.duck['Config']['Healthcheck'] = {'Test':['CMD-SHELL','check-health'], 'Interval':5000000000, 'Timeout':1000000000, 'Retries':3}
        result = unifier.unify(self.base, self.active, self.runtime + [self.duck])
        self.assertEqual(result['services']['duckdns']['healthcheck'], {
            'test':['CMD-SHELL','check-health'], 'interval':'5000000000ns', 'timeout':'1000000000ns', 'retries':3})

    def test_refuses_wrong_db_volume(self):
        self.base['volumes']['db_data']['name'] = 'another-empty-volume'
        with self.assertRaisesRegex(ValueError, 'Volume do banco'):
            unifier.unify(self.base, self.active, self.runtime)

    def test_refuses_changed_keys_and_api_image(self):
        for key in ('JWT_SECRET_KEY','FACE_EMBEDDING_KEY','DB_PASSWORD','FACE_DEPLOYMENT_MODE'):
            altered = copy.deepcopy(self.active)
            altered['services']['api']['environment'][key] = 'different'
            with self.assertRaises(ValueError):
                unifier.unify(self.base, altered, self.runtime)
        self.active['services']['api']['image'] = 'sha256:wrong-image'
        with self.assertRaises(ValueError):
            unifier.unify(self.base, self.active, self.runtime)

    def test_refuses_old_code_mount_and_bootstrap(self):
        for target in ('/app','/app/app','/app/alembic','/app/alembic.ini'):
            active = copy.deepcopy(self.active)
            active['services']['api']['volumes'].append({'type':'bind','source':'C:/old','target':target})
            with self.assertRaises(ValueError):
                unifier.unify(self.base, active, self.runtime)
        self.active['services']['api']['entrypoint'] = ['bash','start.sh']
        with self.assertRaises(ValueError):
            unifier.unify(self.base, self.active, self.runtime)

    def test_refuses_other_project_and_unmanaged_services(self):
        self.duck['Config']['Labels']['com.docker.compose.service'] = 'unknown'
        with self.assertRaises(ValueError):
            unifier.unify(self.base, self.active, self.runtime + [self.duck])
        self.runtime[0]['Config']['Labels']['com.docker.compose.project'] = 'another-project'
        with self.assertRaises(ValueError):
            unifier.unify(self.base, self.active, self.runtime)

    def test_refuses_changed_proxy_storage(self):
        self.base['services']['npm']['volumes'][0]['source'] = 'C:/empty'
        with self.assertRaisesRegex(ValueError, 'Pasta divergente'):
            unifier.unify(self.base, self.active, self.runtime)

    def test_selector_preserves_other_settings(self):
        original = 'COMPOSE_FILE=old.yml\r\n# segredo\r\nDB_PASSWORD=private-value\r\nUNIDAL_COMPOSE_SOURCE=old\r\nexport UNIDAL_COMPOSE_SOURCE=other\r\n'
        result = unifier.selector(original, 'C:/private/active.json')
        self.assertIn('DB_PASSWORD=private-value\r\n', result)
        self.assertEqual(result.count('UNIDAL_COMPOSE_SOURCE='), 1)
        self.assertEqual(result.count('COMPOSE_FILE='), 1)
        self.assertIn('COMPOSE_FILE=docker-compose.yml\n', result)
        self.assertIn('UNIDAL_COMPOSE_SOURCE="C:/private/active.json"', result)
        with self.assertRaises(ValueError):
            unifier.selector('', 'relative.json')

    def test_cli_writes_candidates_only_and_does_not_log_secrets(self):
        with tempfile.TemporaryDirectory() as directory:
            p = Path(directory)
            for name,data in [('base',self.base),('active',self.active),('runtime',self.runtime)]:
                (p/(name+'.json')).write_text(json.dumps(data))
            (p/'root.env').write_text('DB_PASSWORD=private-env\n')
            cmd = [sys.executable,str(script),'--base',str(p/'base.json'),'--active',str(p/'active.json'),
                   '--runtime',str(p/'runtime.json'),'--destination',str(p/'candidate.json'),
                   '--root-env',str(p/'root.env'),'--env-destination',str(p/'env-candidate'),
                   '--active-path','C:/private/active.json']
            response = subprocess.run(cmd,capture_output=True,text=True)
            self.assertEqual(response.returncode,0,response.stderr)
            output = response.stdout + response.stderr
            for secret in ('private-env','private-database-test','private-jwt-test','root-private','private-token'):
                self.assertNotIn(secret,output)
            self.assertEqual((p/'root.env').read_text(),'DB_PASSWORD=private-env\n')
            candidate = (p/'candidate.json').read_bytes()
            response = subprocess.run(cmd,capture_output=True,text=True)
            self.assertNotEqual(response.returncode,0)
            self.assertEqual((p/'candidate.json').read_bytes(),candidate)

    def test_root_entrypoint_selects_private_source_without_secrets(self):
        root = Path(__file__).parents[2]
        content = (root/'docker-compose.yml').read_text()
        self.assertIn('${UNIDAL_COMPOSE_SOURCE:-docker-compose.development.yml}',content)
        self.assertNotIn('JWT_SECRET_KEY',content)
        self.assertNotIn('services:',content)
        self.assertTrue((root/'docker-compose.development.yml').is_file())


if __name__ == '__main__':
    unittest.main()
