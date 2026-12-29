import json
from datetime import datetime, timedelta
from io import BytesIO

from PIL import Image
from openpyxl import load_workbook
from test_documentos_notificacoes import ctx
from app.models.cartao import Cartao
from app.models.cartao_veiculo_associacao import CartaoVeiculoAssociacao
from app.models.frota import FrotaDados, FrotaVerificacao, FrotaKm
from app.models.veiculo import Veiculo
from app.routes.frota import hoje
from app.schemas.frota import CHECKLIST


def vehicle(c, plate="AA-12-BB", **kwargs):
    r=c.post("/frota/viaturas",json={"matricula":plate,"empresa":"UNIDAL","tipo":"carrinha","descricao":"Ford Transit",**kwargs})
    assert r.status_code==201,r.text
    return r.json()["id"]


def check(c, vid, **kwargs):
    p={"veiculo_id":vid,"data":hoje().isoformat(),"km":1000,"itens":{k:True for k in CHECKLIST},**kwargs}
    return c.post("/frota/verificacoes",data={"dados":json.dumps(p)})


def test_admin_only_every_route(ctx):
    c,db,users,atual,_=ctx
    vid=vehicle(c)
    rid=check(c,vid).json()["id"]
    for user in users[2:]:
        atual["user"]=user
        for path in ["/frota/config","/frota/viaturas","/frota/km","/frota/marcacoes","/frota/alertas","/frota/exportar.xlsx",f"/frota/verificacoes/{rid}",f"/frota/verificacoes/{rid}/pdf",f"/frota/verificacoes/{rid}/fotos/1",f"/frota/viaturas/{vid}/cartoes","/frota/marcacoes/1/calendario.ics"]:
            assert c.get(path).status_code==403,path
        assert c.delete(f"/frota/verificacoes/{rid}").status_code==403
        assert c.post(f"/frota/viaturas/{vid}/km",json={"data":hoje().isoformat(),"km":1}).status_code==403
        assert c.post("/frota/verificacoes",data={"dados":"{}"}).status_code==403
    atual["user"]=users[0]; users[0].is_active=False; db.commit()
    assert c.get("/frota/config").status_code==403


def test_reuse_vehicles_insurance_and_unique_plate(ctx):
    c,db,users,atual,_=ctx
    legacy=Veiculo(matricula="AB-12-CD",matricula_normalizada="AB12CD",tipo="carrinha",seguradora="Seguro X",seguro_vencimento=hoje())
    db.add(legacy);db.commit()
    v=c.get("/frota/viaturas").json()[0]
    assert v["id"]==legacy.id and v["empresa"] is None and v["seguro_validade"]==hoje().isoformat()
    assert c.post("/frota/viaturas",json={"matricula":"ab 12 cd"}).status_code==409
    assert c.put(f"/frota/viaturas/{legacy.id}",json={"matricula":legacy.matricula,"empresa":"HPR","descricao":"Renault"}).status_code==200
    assert db.get(Veiculo,legacy.id).seguradora=="Seguro X"
    assert db.get(FrotaDados,legacy.id).empresa=="HPR"


def test_km_forward_backdating_and_cancel(ctx):
    c,db,_,_,_=ctx
    vid=vehicle(c)
    def add(d,km):return c.post(f"/frota/viaturas/{vid}/km",json={"data":d.isoformat(),"km":km})
    assert add(hoje()-timedelta(days=2),100).status_code==201
    assert add(hoje(),200).status_code==201
    assert add(hoje()-timedelta(days=1),250).status_code==422
    db.rollback()
    assert add(hoje()-timedelta(days=1),150).status_code==201
    assert add(hoje()+timedelta(days=1),300).status_code==422
    db.rollback()
    r=add(hoje(),230); assert r.status_code==201
    assert c.get("/frota/viaturas").json()[0]["km"]["km"]==230
    assert c.delete(f"/frota/km/{r.json()['id']}").status_code==200
    assert c.get("/frota/viaturas").json()[0]["km"]["km"]==200


def test_cards_historical_snapshot_and_divergence(ctx):
    c,db,users,_,_=ctx
    vid=vehicle(c)
    a=Cartao(nome="DKV Frota",identificador="DKV-1",identificador_normalizado="DKV1",tipo="combustivel",emissor="DKV",ultimos_quatro="1234")
    b=Cartao(nome="Via Verde",identificador="VV-1",identificador_normalizado="VV1",tipo="portagem",emissor="Via Verde")
    db.add_all([a,b]);db.flush()
    assoc=CartaoVeiculoAssociacao(cartao_id=a.id,veiculo_id=vid,associado_por_id=users[0].id,associado_em=datetime.now()-timedelta(days=3))
    db.add(assoc);db.commit()
    r=check(c,vid,cartoes=[{"cartao_id":a.id,"presente":False},{"cartao_id":b.id,"presente":True}])
    assert r.status_code==201,r.text
    d=r.json(); assert d["cartoes_falta"]==1 and d["cartoes_divergentes"]==1
    assert d["cartoes"][0]["associacao_id"]==assoc.id
    admin_id=users[0].id;assoc.desassociado_em=datetime.now();assoc.desassociado_por_id=admin_id;db.commit()
    assert c.get(f"/frota/viaturas/{vid}/cartoes").json()==[]
    assert len(c.get(f"/frota/viaturas/{vid}/cartoes",params={"data":(hoje()-timedelta(days=1)).isoformat()}).json())==1
    assert c.get(f"/frota/verificacoes/{d['id']}").json()["cartoes"][0]["presente"] is False
    assert db.query(CartaoVeiculoAssociacao).count()==1


def test_verification_pdf_excel_ics_photos_and_cancellation(ctx):
    c,db,users,_,_=ctx
    vid=vehicle(c,seguro_validade=hoje().isoformat())
    pic=BytesIO();Image.new("RGB",(120,80),"red").save(pic,format="PNG")
    p={"veiculo_id":vid,"data":hoje().isoformat(),"responsavel_id":users[2].id,"km":3000,"itens":{"dua":True,"colete":False},"observacao":"Dano <lado direito>","revisao_km":3500,
       "marcacoes":[{"tipo":"oficina","descricao":"Troca de óleo","data":(hoje()+timedelta(days=3)).isoformat(),"hora":"09:30"}]}
    r=c.post("/frota/verificacoes",data={"dados":json.dumps(p)},files={"fotos":("foto.png",pic.getvalue(),"image/png")})
    assert r.status_code==201,r.text
    d=r.json(); rid=d["id"]; fid=d["fotos"][0]; mid=d["marcacoes"][0]["id"]
    assert d["responsavel_nome"]==users[2].name
    assert (d["confirmados"],d["faltas"],d["pendentes"])==(1,1,6)
    assert c.get(f"/frota/verificacoes/{rid}/fotos/{fid}").content.startswith(b"\xff\xd8")
    assert c.get(f"/frota/verificacoes/{rid}/fotos/{fid+1}").status_code==404
    pdf=c.get(f"/frota/verificacoes/{rid}/pdf");assert pdf.status_code==200 and pdf.content.startswith(b"%PDF")
    x=c.get("/frota/exportar.xlsx");assert x.status_code==200
    wb=load_workbook(BytesIO(x.content));assert wb.sheetnames==["Frota","Verificações","Quilometragem","Marcações","Faltas e alertas"]
    ics=c.get(f"/frota/marcacoes/{mid}/calendario.ics");assert ics.status_code==200 and "BEGIN:VALARM" in ics.text and "DTSTART:" in ics.text
    assert any(a["tipo"]=="revisao_km" for a in c.get("/frota/alertas").json()["items"])
    p.update(km=3100,remover_fotos=[fid],marcacoes=[{**p["marcacoes"][0],"id":mid}])
    r=c.put(f"/frota/verificacoes/{rid}",data={"dados":json.dumps(p)})
    assert r.status_code==200,r.text
    assert r.json()["fotos"]==[] and db.query(FrotaKm).count()==1
    assert c.delete(f"/frota/verificacoes/{rid}").status_code==200
    assert c.get(f"/frota/verificacoes/{rid}").json()["cancelada"]
    assert c.get("/frota/km").json()[0]["cancelado"]
    assert c.get("/frota/marcacoes").json()[0]["estado"]=="cancelada"
    assert c.get("/frota/viaturas").json()[0]["km"] is None


def test_invalid_photo_and_atomicity(ctx):
    c,db,_,_,_=ctx
    vid=vehicle(c)
    r=c.post("/frota/verificacoes",data={"dados":json.dumps({"veiculo_id":vid,"data":hoje().isoformat(),"km":123})},files={"fotos":("not.png",b"not an image","image/png")})
    assert r.status_code==422
    assert db.query(FrotaVerificacao).count()==0 and db.query(FrotaKm).count()==0


def test_migration_upgrade_and_downgrade_preserves_existing_registry():
    import importlib.util
    from pathlib import Path
    from sqlalchemy import create_engine, inspect, text
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    path=Path(__file__).resolve().parents[1]/"backend/alembic/versions/c5a7f0831e2d_gestao_viaturas.py"
    spec=importlib.util.spec_from_file_location("frota_revision",path)
    mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
    engine=create_engine("sqlite://")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
        conn.execute(text("CREATE TABLE veiculos (id INTEGER PRIMARY KEY, matricula VARCHAR(20))"))
        conn.execute(text("INSERT INTO veiculos VALUES (1, 'AA-12-BB')"))
        with Operations.context(MigrationContext.configure(conn)):
            mod.upgrade()
        assert "frota_verificacoes" in inspect(conn).get_table_names()
        assert "frota_fotos" in inspect(conn).get_table_names()
        assert conn.execute(text("SELECT matricula FROM veiculos WHERE id=1")).scalar()=="AA-12-BB"
        with Operations.context(MigrationContext.configure(conn)):
            mod.downgrade()
        assert set(inspect(conn).get_table_names())=={"users","veiculos"}
        assert conn.execute(text("SELECT matricula FROM veiculos WHERE id=1")).scalar()=="AA-12-BB"
    engine.dispose()
