"""Integração isolada com os apontamentos normais, sem base externa nem imagens reais."""
from datetime import timedelta
import pytest
from sqlalchemy import event
from test_face_attendance import flow
from app.models.face_attendance import FaceAttendanceIntegration, FaceAttendanceMark
from app.models.registro_hora import RegistroHora, RegistroHoraEquipa
from app.models.projeto import Projeto
from app.models.obra import Obra
from app.models.face_attendance import FaceAttendanceSite
from app.routes import registro_hora as legacy_routes
from app.services.face_attendance import daily_date


@pytest.fixture
def integration(flow, monkeypatch):
    monkeypatch.setenv('FACE_ATTENDANCE_INTEGRATION_ENABLED','true')
    monkeypatch.setenv('DB_NAME','unidal_face_mobile')
    monkeypatch.setenv('FACE_ATTENDANCE_PROJETO_ID','1')
    flow.db.add(Projeto(id=1,nome='Apontamentos',is_active=True));flow.db.commit()
    flow.app.include_router(legacy_routes.router,prefix='/registro-horas')
    return flow


def confirmed(f, users=None):
    row=f.start().json()
    for user in users or [f.target]:
        response=f.capture(row['id'],user.id)
        assert response.status_code==200,response.text
        row=response.json()
    response=f.complete(row)
    assert response.status_code==200,response.text
    return response.json()


def payload(row, **values):
    return {'equipa':[{'user_id':c['user_id'],'intemperie':False,'double_journey':False} for c in row['captures']], **values}


def convert(f,row,data=None):
    return f.client.post(f'/face-attendance/sessions/{row["id"]}/apontamento',json=data or payload(row))


def manual(f,users,**extra):
    return {'usuario_id':f.actor.id,'projeto_id':1,'data':daily_date().isoformat(),'horas':0,
            'cliente_id':f.obra.cliente_id,'obra_id':f.obra.id,'equipa':[{'user_id':u.id} for u in users],**extra}


def test_revisao_e_criacao_no_formato_normal_com_equipa_sem_inventar_horas(integration):
    f=integration;row=confirmed(f,[f.target,f.target2])
    assert f.db.query(RegistroHora).count()==0
    preview=f.client.get(f'/face-attendance/sessions/{row["id"]}/apontamento')
    assert preview.status_code==200,preview.text
    assert preview.json()['work_date']==row['work_date']
    assert {m['user_id'] for m in preview.json()['equipa']}=={f.target.id,f.target2.id}
    data=payload(row,metros_quadrados='250',preparacao=True,acabamento=True,observacao='Diária da equipa')
    data['equipa'][0]['intemperie']=True
    result=convert(f,row,data)
    assert result.status_code==200,result.text
    reg=f.db.get(RegistroHora,result.json()['apontamento_id'])
    assert (reg.usuario_id,reg.obra_id,reg.cliente_id)==(f.actor.id,f.obra.id,f.obra.cliente_id)
    assert reg.data.isoformat()==row['work_date'] and reg.horas==0
    assert reg.metros_quadrados=='250' and reg.preparacao and reg.acabamento
    assert reg.observacao=='Diária da equipa'
    assert {m.user_id for m in reg.equipa}=={f.target.id,f.target2.id}
    assert f.actor.id not in {m.user_id for m in reg.equipa}
    assert any(m.intemperie for m in reg.equipa)
    assert f.db.get(FaceAttendanceIntegration,row['id']).registro_id==reg.id
    listed=f.client.get('/registro-horas/')
    assert listed.status_code==200,listed.text
    assert listed.json()[0]['id']==reg.id
    assert {m['user']['id'] for m in listed.json()[0]['equipa']}=={f.target.id,f.target2.id}
    loaded=f.client.get(f'/face-attendance/sessions/{row["id"]}').json()
    assert loaded['apontamento_id']==reg.id


def test_retry_nao_duplica_e_payload_diferente_exige_revisao(integration):
    f=integration;row=confirmed(f)
    first=convert(f,row).json()
    second=convert(f,row)
    assert second.status_code==200 and second.json()['already_created'] is True
    assert second.json()['apontamento_id']==first['apontamento_id']
    assert convert(f,row,payload(row,observacao='Outro texto')).status_code==409
    assert f.db.query(RegistroHora).count()==1
    assert f.db.query(FaceAttendanceIntegration).count()==1


@pytest.mark.parametrize('bad',[{'horas':8},{'data':'2020-01-01'},{'usuario_id':999},{'obra_id':999},{'cliente_id':999}])
def test_cliente_nao_substitui_contexto_ou_horas(integration,bad):
    f=integration;row=confirmed(f)
    assert convert(f,row,{**payload(row),**bad}).status_code==422
    assert f.db.query(RegistroHora).count()==0


def test_recusa_pessoas_nao_validadas_e_omissao_parcial(integration):
    f=integration;row=confirmed(f,[f.target,f.target2])
    assert convert(f,row,{'equipa':[{'user_id':f.target.id}]}).status_code==409
    assert convert(f,row,{'equipa':[{'user_id':f.target.id},{'user_id':f.target2.id},{'user_id':f.actor.id}]}).status_code==409
    assert convert(f,row,{'equipa':[{'user_id':f.target.id},{'user_id':f.target.id}]}).status_code==409
    assert f.db.query(RegistroHora).count()==0


def test_confirmacao_de_diaria_recusa_duplicado_ja_lancado_manualmente(integration):
    f=integration
    response=f.client.post('/registro-horas/',json=manual(f,[f.target]))
    assert response.status_code==200,response.text
    row=f.start().json();row=f.capture(row['id']).json()
    assert f.complete(row).status_code==409
    assert f.db.query(FaceAttendanceMark).count()==0
    assert f.db.query(RegistroHora).count()==1


def test_apontamento_manual_nao_repete_diaria_confirmada_ou_integrada(integration):
    f=integration;row=confirmed(f)
    assert f.client.post('/registro-horas/',json=manual(f,[f.target])).status_code==409
    assert convert(f,row).status_code==200
    # Campo extra não dá acesso ao parâmetro interno do serviço.
    assert f.client.post('/registro-horas/',json=manual(f,[f.target],face_session_id=row['id'])).status_code==409
    assert f.db.query(RegistroHora).count()==1


def test_edicao_manual_nao_adiciona_funcionario_com_diaria_ja_confirmada(integration):
    f=integration
    record=f.client.post('/registro-horas/',json=manual(f,[f.target2])).json()
    row=confirmed(f)
    response=f.client.put(f'/registro-horas/{record["id"]}',json=manual(f,[f.target,f.target2]))
    assert response.status_code==409,response.text
    f.db.expire_all()
    assert {m.user_id for m in f.db.get(RegistroHora,record['id']).equipa}=={f.target2.id}


def test_atualizar_producao_preserva_vinculo_mas_trocar_equipa_ou_apagar_nao(integration):
    f=integration;row=confirmed(f);rid=convert(f,row).json()['apontamento_id']
    response=f.client.put(f'/registro-horas/{rid}',json=manual(f,[f.target],metros_quadrados='300',acabamento=True))
    assert response.status_code==200,response.text
    assert f.db.get(FaceAttendanceIntegration,row['id']).registro_id==rid
    for data in [manual(f,[f.target2]),manual(f,[f.target],data=(daily_date()+timedelta(days=1)).isoformat())]:
        assert f.client.put(f'/registro-horas/{rid}',json=data).status_code==409
    assert f.client.delete(f'/registro-horas/{rid}').status_code==409
    assert f.db.get(RegistroHora,rid) is not None


def test_falha_ao_gravar_vinculo_reverte_apontamento_e_equipa(integration):
    f=integration;row=confirmed(f)
    def fail(*args):raise RuntimeError('simulated integration failure')
    event.listen(FaceAttendanceIntegration,'before_insert',fail)
    try:
        with pytest.raises(RuntimeError,match='simulated integration failure'):convert(f,row)
    finally:event.remove(FaceAttendanceIntegration,'before_insert',fail)
    assert f.db.query(RegistroHora).count()==0
    assert f.db.query(RegistroHoraEquipa).count()==0
    assert f.db.query(FaceAttendanceIntegration).count()==0
    assert f.db.query(FaceAttendanceMark).count()==1
    assert convert(f,row).status_code==200


def test_sessao_pendente_e_outro_responsavel_nao_podem_integrar(integration):
    f=integration;pending=f.start().json()
    assert convert(f,pending,{'equipa':[{'user_id':f.target.id}]}).status_code==409
    row=confirmed(f);f.state.actor=f.leader
    assert convert(f,row).status_code==403
    assert f.client.get(f'/face-attendance/sessions/{row["id"]}/apontamento').status_code==403


def test_integracao_falha_fechada_fora_da_base_de_testes_e_sem_flag(integration,monkeypatch):
    f=integration;row=confirmed(f)
    monkeypatch.setenv('FACE_ATTENDANCE_INTEGRATION_ENABLED','false')
    assert convert(f,row).status_code==503
    monkeypatch.setenv('FACE_ATTENDANCE_INTEGRATION_ENABLED','true');monkeypatch.setenv('DB_NAME','unidal')
    assert convert(f,row).status_code==503
    assert f.db.query(RegistroHora).count()==0


def test_projeto_e_funcionario_inativo_sao_recusados_sem_escrita(integration,monkeypatch):
    f=integration;row=confirmed(f)
    monkeypatch.setenv('FACE_ATTENDANCE_PROJETO_ID','99999')
    assert convert(f,row).status_code==409
    monkeypatch.setenv('FACE_ATTENDANCE_PROJETO_ID','1');f.target.is_active=False;f.db.commit()
    assert convert(f,row).status_code==409
    assert f.db.query(RegistroHora).count()==0



def test_relatorio_atual_conta_diaria_validada_sem_contar_criador_nao_capturado(integration):
    from app.routes import relatorio
    f=integration;f.app.include_router(relatorio.router,prefix='/relatorio')
    row=confirmed(f);assert convert(f,row).status_code==200
    def report(person):
        return f.client.get('/relatorio/dias-trabalhados',params={'funcionario_id':person.id,'data_inicio':row['work_date'],'data_fim':row['work_date']})
    worker=report(f.target);leader=report(f.actor)
    assert worker.status_code==200,worker.text
    assert worker.json()['total_dias']==1
    assert leader.json()['total_dias']==0


def test_fluxo_manual_fora_do_ensaio_preserva_comportamento_preexistente(integration,monkeypatch):
    f=integration;monkeypatch.setenv('DB_NAME','unidal')
    assert f.client.post('/registro-horas/',json=manual(f,[f.target])).status_code==200
    assert f.client.post('/registro-horas/',json=manual(f,[f.target])).status_code==200
    assert f.db.query(FaceAttendanceIntegration).count()==0


def test_double_journey_da_regra_atual_continua_exigida(integration):
    from app.services.face_attendance import now
    f=integration
    assert f.client.post('/registro-horas/',json=manual(f,[f.target])).status_code==200
    work=Obra(nome='Outra obra',cliente_id=f.obra.cliente_id)
    f.db.add(work);f.db.flush()
    f.db.add(FaceAttendanceSite(obra_id=work.id,latitude=39.7,longitude=-8.8,radius_m=100,max_accuracy_m=30,leader_ids=[f.actor.id],updated_by=f.actor.id,updated_at=now()));f.db.commit()
    row=f.start(obra_id=work.id).json();row=f.capture(row['id']).json();row=f.complete(row).json()
    response=convert(f,row)
    assert response.status_code==409 and 'Double Journey' in response.text
    data=payload(row,double_journey_lider=True);data['equipa'][0]['double_journey']=True
    assert convert(f,row,data).status_code==200


def test_maquinas_varios_manobradores_validados_e_leitura_persistida(integration):
    f=integration; row=confirmed(f,[f.target,f.target2])
    options={'laserComManobrador':{'checked':True,'m2':'400','empresa':'UNIDAL'},
             'soPo':{'checked':True,'m2':'200'},
             'manobradores':[{'user_id':u.id,'opcao':'laserComManobrador','m2':'400'} for u in [f.target,f.target2]]}
    data=payload(row,intervencao_maquinas=True,intervencao_maquinas_opcoes=options)
    response=convert(f,row,data)
    assert response.status_code==200,response.text
    reg=f.db.get(RegistroHora,response.json()['apontamento_id'])
    assert reg.intervencao_maquinas and reg.intervencao_maquinas_opcoes['soPo']['m2']=='200'
    assert {m['user_id'] for m in reg.intervencao_maquinas_opcoes['manobradores']}=={f.target.id,f.target2.id}
    draft=f.client.get(f'/face-attendance/sessions/{row["id"]}/apontamento').json()
    assert draft['values']['intervencao_maquinas_opcoes']==reg.intervencao_maquinas_opcoes
    assert convert(f,row,data).json()['already_created'] is True


@pytest.mark.parametrize('case',['outsider','missing','disabled'])
def test_maquina_recusa_manobrador_sem_validacao_ou_opcao_incoerente(integration,case):
    f=integration;row=confirmed(f)
    opt={'laserComManobrador':{'checked':True},'manobradores':[]}
    if case!='missing':
        opt['manobradores']=[{'user_id':f.outsider.id if case=='outsider' else f.target.id,'opcao':'laserComManobrador'}]
    result=convert(f,row,payload(row,intervencao_maquinas=case!='disabled',intervencao_maquinas_opcoes=opt))
    assert result.status_code in {409,422},result.text
    assert f.db.query(RegistroHora).count()==0


def test_maquinista_autorizado_faz_proprio_apontamento(integration):
    from app.models.face_profile import FaceProfile
    from app.services.face_profile import _serialize_embedding
    f=integration; f.state.actor=f.leader
    f.db.add(FaceProfile(user_id=f.leader.id,embedding=_serialize_embedding([1.,0.]),model_version='test',is_active=True));f.db.commit()
    row=confirmed(f,[f.leader])
    data=payload(row,intervencao_maquinas=True,intervencao_maquinas_opcoes={'manobradorApenas':{'checked':True,'manobrador_user_id':f.leader.id}})
    response=convert(f,row,data)
    assert response.status_code==200,response.text
    reg=f.db.get(RegistroHora,response.json()['apontamento_id'])
    assert reg.usuario_id==f.leader.id
    assert reg.intervencao_maquinas_opcoes['manobradorApenas']['manobrador_user_id']==f.leader.id
    assert [m.user_id for m in reg.equipa]==[f.leader.id]


def test_maquina_e_equipa_contam_uma_so_diaria(integration):
    from app.routes import relatorio
    f=integration;f.app.include_router(relatorio.router,prefix='/relatorio')
    row=confirmed(f)
    data=payload(row,intervencao_maquinas=True,intervencao_maquinas_opcoes={'manobradorApenas':{'checked':True,'manobrador_user_id':f.target.id}})
    assert convert(f,row,data).status_code==200
    report=f.client.get('/relatorio/dias-trabalhados',params={'funcionario_id':f.target.id,'data_inicio':row['work_date'],'data_fim':row['work_date']})
    assert report.status_code==200,report.text
    assert report.json()['total_dias']==1
