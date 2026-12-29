"""Administrative fleet workflow, with existing vehicle and card registries as source of truth."""
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from zoneinfo import ZoneInfo
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from openpyxl import Workbook
from PIL import Image, ImageOps, UnidentifiedImageError
from pydantic import ValidationError
from reportlab.lib import colors
from reportlab.lib.styles import getSampleStyleSheet
from reportlab.platypus import SimpleDocTemplate, Paragraph, Image as PDFImage, Spacer
from sqlalchemy import or_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, joinedload

from app.database import get_db
from app.dependencies.auth import get_current_user
from app.models.user import User
from app.models.veiculo import Veiculo
from app.models.cartao import Cartao
from app.models.cartao_veiculo_associacao import CartaoVeiculoAssociacao
from app.models.frota import FrotaDados, FrotaVerificacao, FrotaKm, FrotaMarcacao, FrotaFoto, agora
from app.schemas.frota import CHECKLIST, EMPRESAS, Validades, ViaturaInput, KmInput, VerificacaoInput, MarcacaoUpdate
from app.utils.matricula import normalizar_matricula

def admin(user: User = Depends(get_current_user)):
    if not user.is_active or user.perfil.nome.lower() != "admin":
        raise HTTPException(403, "A gestão de viaturas é reservada aos administradores.")
    return user

router = APIRouter(prefix="/frota", tags=["Gestão de viaturas"], dependencies=[Depends(admin)])
VAL = tuple(Validades.model_fields)
LABELS = {"revisao_data": "Próxima revisão (data)", "revisao_km": "Próxima revisão (km)",
          "seguro_validade": "Seguro", "inspecao_validade": "Inspeção",
          "extintor_validade": "Extintor", "kit_validade": "Primeiros socorros"}
TIPOS = {"revisao": "Revisão", "oficina": "Oficina", "inspecao": "Inspeção", "seguro": "Seguro", "outro": "Outro"}
PROVIDERS = ["DKV", "EDC", "Via Verde", "Galp Frota", "Repsol", "BP", "Cepsa", "Prio"]

def hoje():
    return datetime.now(ZoneInfo("Europe/Lisbon")).date()

def not_found():
    raise HTTPException(404, "Registo não encontrado.")

def vehicle(db, vid, lock=False):
    q = db.query(Veiculo).filter(Veiculo.id == vid)
    v = (q.with_for_update() if lock else q).first()
    if not v: not_found()
    return v

def metadata(db, vid, create=False):
    d = db.get(FrotaDados, vid)
    if d is None and create:
        d = FrotaDados(veiculo_id=vid)
        db.add(d)
    return d

def values(v, d):
    return {k: v.seguro_vencimento if k == "seguro_validade" else getattr(d, k, None) for k in VAL}

def set_values(v, d, p, explicit=False):
    for k in VAL:
        val = getattr(p, k)
        if val is not None or (explicit and k in p.model_fields_set):
            if k == "seguro_validade": v.seguro_vencimento = val
            else: setattr(d, k, val)

def card_info(c, assoc=None):
    return {"cartao_id": c.id, "nome": c.nome, "emissor": c.emissor or c.nome,
            "ultimos_quatro": c.ultimos_quatro, "associacao_id": assoc.id if assoc else None,
            "associado_em": assoc.associado_em.isoformat() if assoc else None,
            "esperado": assoc is not None, "presente": None}

def cards(db, vid, as_of=None):
    q = db.query(CartaoVeiculoAssociacao).options(joinedload(CartaoVeiculoAssociacao.cartao)).filter_by(veiculo_id=vid)
    if as_of is not None and as_of < hoje():
        # A date-only verification uses the association at the end of that day.
        cutoff = datetime.combine(as_of + timedelta(days=1), datetime.min.time())
        q = q.filter(CartaoVeiculoAssociacao.associado_em < cutoff,
                     or_(CartaoVeiculoAssociacao.desassociado_em == None, CartaoVeiculoAssociacao.desassociado_em >= cutoff))
    else:
        q = q.filter_by(desassociado_em=None)
    return [card_info(a.cartao, a) for a in q.order_by(CartaoVeiculoAssociacao.id).all()]

def latest_km(db, vid):
    return db.query(FrotaKm).filter_by(veiculo_id=vid, cancelado=False).order_by(
        FrotaKm.data.desc(), FrotaKm.km.desc(), FrotaKm.id.desc()).first()

def latest_check(db, vid):
    return db.query(FrotaVerificacao).filter_by(veiculo_id=vid, cancelada=False).order_by(
        FrotaVerificacao.data.desc(), FrotaVerificacao.id.desc()).first()

def km_out(r):
    return {k: getattr(r,k) for k in ("id","veiculo_id","data","km","usuario_nome","verificacao_id","cancelado")}

def marca_out(m):
    return {k: getattr(m,k) for k in ("id","veiculo_id","verificacao_id","tipo","descricao","data","hora","estado")}

def stats(r):
    vals = list(r.itens.values())
    return {"confirmados": sum(x is True for x in vals), "faltas": sum(x is False for x in vals),
            "pendentes": sum(x is None for x in vals), "cartoes_falta": sum(x["esperado"] and x["presente"] is False for x in r.cartoes),
            "cartoes_pendentes": sum(x["esperado"] and x["presente"] is None for x in r.cartoes),
            "cartoes_divergentes": sum(not x["esperado"] for x in r.cartoes)}

def check_out(db, r, details=True):
    result = {k: getattr(r,k) for k in ("id","veiculo_id","data","responsavel_id","responsavel_nome","empresa",
            "matricula","descricao","tipo","km","cancelada","criado_em","alterado_em")}
    result.update(stats(r))
    if details:
        result.update({k: getattr(r,k) for k in (*VAL,"itens","cartoes","observacao")})
        result["fotos"] = [i for (i,) in db.query(FrotaFoto.id).filter_by(verificacao_id=r.id).all()]
        result["marcacoes"] = [marca_out(m) for m in db.query(FrotaMarcacao).filter_by(verificacao_id=r.id).order_by(FrotaMarcacao.data).all()]
    return result

def get_check(db, rid):
    r = db.get(FrotaVerificacao, rid)
    if not r: not_found()
    return r

def alertas_viatura(v, d, km, r, ms, active_cards):
    if not v.ativo: return []
    out = []
    def add(tipo, mensagem, nivel="atencao"):
        out.append({"veiculo_id": v.id, "matricula": v.matricula, "tipo": tipo, "mensagem": mensagem, "nivel": nivel})
    for k, val in values(v,d).items():
        if val is None:
            add("sem_dados", LABELS[k] + " sem registo", "informacao")
        elif k == "revisao_km":
            if km and val - km.km <= 1000:
                add(k, "Revisão: " + ("quilometragem atingida" if val <= km.km else f"faltam {val-km.km} km"), "urgente" if val <= km.km else "atencao")
        elif (val-hoje()).days <= 30:
            days = (val-hoje()).days
            add(k, LABELS[k] + (f" — vencido ({val:%d/%m/%Y})" if days < 0 else f" — vence em {days} dia(s)"), "urgente" if days <= 0 else "atencao")
    if km is None: add("sem_dados", "Sem quilometragem registada", "informacao")
    if not r: add("sem_dados", "Sem verificação registada", "informacao")
    else:
        for k, val in r.itens.items():
            if val is False: add("falta", CHECKLIST[k][1] + " em falta", "urgente")
            elif val is None: add("pendente", CHECKLIST[k][1] + " por verificar", "informacao")
        old = {c["cartao_id"]:c for c in r.cartoes}
        for c in active_cards:
            observed = old.get(c["cartao_id"])
            if not observed or observed.get("associacao_id") != c.get("associacao_id"):
                add("cartao", c["nome"] + " por verificar (nova associação)", "informacao")
            elif observed["presente"] is False: add("cartao", c["nome"] + " em falta", "urgente")
            elif observed["presente"] is None: add("cartao", c["nome"] + " por verificar", "informacao")
        active_ids = {c["cartao_id"] for c in active_cards}
        for c in r.cartoes:
            if not c["esperado"] and c["cartao_id"] not in active_ids:
                add("cartao", c["nome"] + " — associação divergente")
    for m in ms:
        if m.estado == "agendada" and (m.data-hoje()).days <= 7:
            add("marcacao", f"{TIPOS[m.tipo]} — {m.data:%d/%m/%Y} {m.descricao}".strip(), "urgente" if m.data < hoje() else "atencao")
    return out

def fleet(db):
    result = []
    # Batch reads: the notification bell polls this route periodically.
    data_by = {d.veiculo_id:d for d in db.query(FrotaDados).all()}
    km_by, check_by, marks_by, cards_by = {}, {}, {}, {}
    for k in db.query(FrotaKm).filter_by(cancelado=False).order_by(FrotaKm.data.desc(),FrotaKm.km.desc(),FrotaKm.id.desc()):
        km_by.setdefault(k.veiculo_id,k)
    for r in db.query(FrotaVerificacao).filter_by(cancelada=False).order_by(FrotaVerificacao.data.desc(),FrotaVerificacao.id.desc()):
        check_by.setdefault(r.veiculo_id,r)
    for m in db.query(FrotaMarcacao).filter_by(estado="agendada"):
        marks_by.setdefault(m.veiculo_id,[]).append(m)
    for a in db.query(CartaoVeiculoAssociacao).options(joinedload(CartaoVeiculoAssociacao.cartao)).filter_by(desassociado_em=None):
        cards_by.setdefault(a.veiculo_id,[]).append(card_info(a.cartao,a))
    for v in db.query(Veiculo).order_by(Veiculo.matricula).all():
        d = data_by.get(v.id); km = km_by.get(v.id); r = check_by.get(v.id)
        ms = marks_by.get(v.id,[]); cs = cards_by.get(v.id,[])
        result.append({"id": v.id,"matricula":v.matricula,"tipo":v.tipo,"descricao":v.descricao,"ativo":v.ativo,
            "empresa":getattr(d,"empresa",None),"seguradora":v.seguradora,"numero_apolice":v.numero_apolice,"seguro_inicio":v.seguro_inicio,
            **values(v,d),"km": km_out(km) if km else None,"verificacao": check_out(db,r,False) if r else None,
            "cartoes":cs,"alertas":alertas_viatura(v,d,km,r,ms,cs)})
    return result

@router.get("/config")
def config(db: Session = Depends(get_db)):
    return {"empresas": EMPRESAS, "checklist": CHECKLIST, "tipos_marcacao": TIPOS, "emissores": PROVIDERS,
            "responsaveis": [{"id": u.id,"nome":u.name} for u in db.query(User).filter_by(is_active=True).order_by(User.name).all()],
            "cartoes": [card_info(c) for c in db.query(Cartao).order_by(Cartao.nome).all()]}

@router.get("/viaturas")
def viaturas(db: Session = Depends(get_db)):
    return fleet(db)

def save_vehicle(db, p, v=None):
    fields = ("matricula","tipo","descricao","seguradora","numero_apolice","seguro_inicio","seguro_vencimento","ativo")
    if v is None:
        v = Veiculo(**{k:getattr(p,k) for k in fields},matricula_normalizada=normalizar_matricula(p.matricula))
        db.add(v)
    else:
        for k in fields:
            if k in p.model_fields_set or k == "matricula": setattr(v,k,getattr(p,k))
        v.matricula_normalizada = normalizar_matricula(p.matricula)
    try:
        db.flush()
        d = metadata(db,v.id,True)
        if "empresa" in p.model_fields_set:
            d.empresa = p.empresa
        set_values(v,d,p,True)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409,"Já existe uma viatura com esta matrícula.")
    return {"id":v.id}

@router.get("/viaturas/{vid}/cartoes")
def verification_cards(vid: int, data: date | None = None, db: Session = Depends(get_db)):
    vehicle(db, vid)
    return cards(db, vid, data)

@router.post("/viaturas", status_code=201)
def create_vehicle(p: ViaturaInput, db: Session = Depends(get_db)):
    return save_vehicle(db,p)

@router.put("/viaturas/{vid}")
def update_vehicle(vid: int,p: ViaturaInput,db: Session = Depends(get_db)):
    return save_vehicle(db,p,vehicle(db,vid,True))

def validate_date(d):
    if d > hoje(): raise HTTPException(422,"A data do registo não pode estar no futuro.")

def set_km(db, vid, p, user, verification_id=None):
    validate_date(p.data)
    rows = db.query(FrotaKm).filter_by(veiculo_id=vid,cancelado=False)
    if verification_id: rows = rows.filter((FrotaKm.verificacao_id == None) | (FrotaKm.verificacao_id != verification_id))
    # Multiple readings on the same day are supported; date-only entries cannot establish intraday ordering.
    if rows.filter(FrotaKm.data < p.data, FrotaKm.km > p.km).first() or rows.filter(FrotaKm.data > p.data, FrotaKm.km < p.km).first():
        raise HTTPException(422,"Quilometragem incompatível com as leituras anteriores ou posteriores.")
    r = db.query(FrotaKm).filter_by(verificacao_id=verification_id).first() if verification_id else None
    if r is None:
        r = FrotaKm(veiculo_id=vid,verificacao_id=verification_id); db.add(r)
    r.data=p.data; r.km=p.km; r.usuario_id=user.id; r.usuario_nome=user.name; r.cancelado=False
    return r

@router.post("/viaturas/{vid}/km", status_code=201)
def add_km(vid: int,p: KmInput,db: Session=Depends(get_db),user: User=Depends(admin)):
    v=vehicle(db,vid,True)
    if not v.ativo: raise HTTPException(422,"Viatura inativa.")
    r=set_km(db,vid,p,user); db.commit()
    return km_out(r)

@router.get("/km")
def get_km(veiculo_id: int | None=None,db: Session=Depends(get_db)):
    q=db.query(FrotaKm)
    if veiculo_id: q=q.filter_by(veiculo_id=veiculo_id)
    return [km_out(r) for r in q.order_by(FrotaKm.data.desc(),FrotaKm.id.desc()).all()]

@router.delete("/km/{rid}")
def cancel_km(rid:int,db:Session=Depends(get_db)):
    r=db.get(FrotaKm,rid)
    if not r: not_found()
    vehicle(db,r.veiculo_id,True)
    if r.verificacao_id: raise HTTPException(422,"Cancele ou corrija a verificação de origem.")
    r.cancelado=True; db.commit()
    return {"ok":True}

def parse_check(dados):
    try: return VerificacaoInput.model_validate_json(dados)
    except ValidationError as e: raise HTTPException(422, e.errors(include_context=False,include_input=False,include_url=False))

def snapshot_cards(db, p, old):
    expected = [dict(c) for c in old.cartoes if c["esperado"]] if old else cards(db,p.veiculo_id,p.data)
    mapped={c.cartao_id:c for c in p.cartoes if c.cartao_id is not None}
    result=[]
    for c in expected:
        x=mapped.pop(c["cartao_id"],None)
        c["presente"]=x.presente if x else None; result.append(c)
    for cid,x in mapped.items():
        c=db.get(Cartao,cid)
        if not c: raise HTTPException(422,"Cartão inexistente. Utilize o cadastro de cartões.")
        if x.presente is not True: raise HTTPException(422,"Um cartão adicional tem de estar presente.")
        info=card_info(c); info["presente"]=True; result.append(info)
    if any(x.cartao_id is None for x in p.cartoes):
        raise HTTPException(422,"Registe primeiro o cartão no Controle de cartões.")
    return result

def image_bytes(file):
    raw=file.file.read(8*1024*1024+1)
    if len(raw)>8*1024*1024: raise HTTPException(413,"Cada fotografia pode ter até 8 MB.")
    try:
        with Image.open(BytesIO(raw)) as im:
            if im.format not in ("JPEG","PNG","WEBP") or im.width*im.height > 25_000_000: raise ValueError()
            im=ImageOps.exif_transpose(im).convert("RGB")
            im.thumbnail((1600,1600)); b=BytesIO(); im.save(b,"JPEG",quality=82)
            return b.getvalue()
    except (UnidentifiedImageError, OSError, ValueError, Image.DecompressionBombError):
        raise HTTPException(422,"Fotografia inválida; utilize JPEG, PNG ou WebP.")

def save_check(db,p,files,user,r=None):
    validate_date(p.data)
    v=vehicle(db,p.veiculo_id,True)
    if r and (r.veiculo_id != v.id or r.cancelada): raise HTTPException(422,"Verificação cancelada ou viatura diferente.")
    if not r and not v.ativo: raise HTTPException(422,"Viatura inativa.")
    resp=db.get(User,p.responsavel_id or user.id)
    if not resp or (not resp.is_active and (not r or r.responsavel_id != resp.id)): raise HTTPException(422,"Responsável inválido.")
    snapshot=snapshot_cards(db,p,r)
    d=metadata(db,v.id,True)
    if r is None:
        if p.remover_fotos: raise HTTPException(422,"Fotografias inexistentes.")
        r=FrotaVerificacao(veiculo_id=v.id,empresa=d.empresa,matricula=v.matricula,descricao=v.descricao,tipo=v.tipo,
                           responsavel_id=resp.id,responsavel_nome=resp.name,alterado_por=user.id,data=p.data,
                           itens=p.itens,cartoes=snapshot,observacao=p.observacao)
        db.add(r)
    r.data=p.data; r.responsavel_id=resp.id; r.responsavel_nome=resp.name; r.alterado_por=user.id; r.alterado_em=agora()
    r.km=p.km; r.itens=p.itens; r.cartoes=snapshot; r.observacao=p.observacao
    for k in VAL: setattr(r,k,getattr(p,k))
    db.flush()
    existing=db.query(FrotaFoto).filter_by(verificacao_id=r.id).all()
    if set(p.remover_fotos)-{f.id for f in existing}: raise HTTPException(422,"Fotografia não pertence à verificação.")
    if len(existing)-len(set(p.remover_fotos))+len(files)>8: raise HTTPException(422,"Máximo de 8 fotografias.")
    for f in existing:
        if f.id in p.remover_fotos: db.delete(f)
    for f in files: db.add(FrotaFoto(verificacao_id=r.id,conteudo=image_bytes(f)))
    if p.km is not None: set_km(db,v.id,p,user,r.id)
    else:
        oldkm=db.query(FrotaKm).filter_by(verificacao_id=r.id).first()
        if oldkm: oldkm.cancelado=True
    linked={m.id:m for m in db.query(FrotaMarcacao).filter_by(verificacao_id=r.id).all()}
    for m in p.marcacoes:
        if m.id:
            item=linked.pop(m.id,None)
            if not item or item.estado!="agendada": raise HTTPException(422,"Marcação não editável.")
        else:
            item=FrotaMarcacao(veiculo_id=v.id,verificacao_id=r.id,criado_por=user.id,estado="agendada"); db.add(item)
        for k in ("tipo","descricao","data","hora"): setattr(item,k,getattr(m,k))
        item.alterado_por=user.id
    for item in linked.values():
        if item.estado=="agendada": item.estado="cancelada"; item.alterado_por=user.id
    db.flush()
    if latest_check(db,v.id).id==r.id: set_values(v,d,p)
    db.commit()
    return check_out(db,r)

@router.get("/verificacoes")
def list_checks(veiculo_id:int|None=None,db:Session=Depends(get_db)):
    q=db.query(FrotaVerificacao)
    if veiculo_id: q=q.filter_by(veiculo_id=veiculo_id)
    return [check_out(db,r,False) for r in q.order_by(FrotaVerificacao.data.desc(),FrotaVerificacao.id.desc()).all()]

@router.post("/verificacoes", status_code=201)
def add_check(dados:str=Form(...),fotos:list[UploadFile]=File(default=[]),db:Session=Depends(get_db),user:User=Depends(admin)):
    try: return save_check(db,parse_check(dados),fotos,user)
    except Exception:
        db.rollback(); raise

@router.get("/verificacoes/{rid}")
def read_check(rid:int,db:Session=Depends(get_db)):
    return check_out(db,get_check(db,rid))

@router.put("/verificacoes/{rid}")
def update_check(rid:int,dados:str=Form(...),fotos:list[UploadFile]=File(default=[]),db:Session=Depends(get_db),user:User=Depends(admin)):
    try: return save_check(db,parse_check(dados),fotos,user,get_check(db,rid))
    except Exception:
        db.rollback(); raise

@router.delete("/verificacoes/{rid}")
def delete_check(rid:int,db:Session=Depends(get_db),user:User=Depends(admin)):
    r=get_check(db,rid); vehicle(db,r.veiculo_id,True)
    r.cancelada=True; r.alterado_por=user.id; r.alterado_em=agora()
    km=db.query(FrotaKm).filter_by(verificacao_id=rid).first()
    if km: km.cancelado=True
    for m in db.query(FrotaMarcacao).filter_by(verificacao_id=rid,estado="agendada").all():
        m.estado="cancelada"; m.alterado_por=user.id
    db.commit(); return {"ok":True}

@router.get("/verificacoes/{rid}/fotos/{fid}")
def get_photo(rid:int,fid:int,db:Session=Depends(get_db)):
    f=db.query(FrotaFoto).filter_by(id=fid,verificacao_id=rid).first()
    if not f: not_found()
    return Response(f.conteudo,media_type="image/jpeg",headers={"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"})

@router.get("/marcacoes")
def list_marks(veiculo_id:int|None=None,db:Session=Depends(get_db)):
    q=db.query(FrotaMarcacao)
    if veiculo_id: q=q.filter_by(veiculo_id=veiculo_id)
    return [marca_out(m) for m in q.order_by(FrotaMarcacao.data,FrotaMarcacao.hora).all()]

@router.post("/viaturas/{vid}/marcacoes", status_code=201)
def create_mark(vid:int,p:MarcacaoUpdate,db:Session=Depends(get_db),user:User=Depends(admin)):
    v=vehicle(db,vid,True)
    if not v.ativo: raise HTTPException(422,"Viatura inativa.")
    m=FrotaMarcacao(veiculo_id=vid,criado_por=user.id,alterado_por=user.id,**p.model_dump(exclude={"id"}))
    db.add(m); db.commit(); return marca_out(m)

@router.put("/marcacoes/{mid}")
def update_mark(mid:int,p:MarcacaoUpdate,db:Session=Depends(get_db),user:User=Depends(admin)):
    m=db.get(FrotaMarcacao,mid)
    if not m: not_found()
    vehicle(db,m.veiculo_id,True)
    for k,val in p.model_dump(exclude={"id"}).items(): setattr(m,k,val)
    m.alterado_por=user.id; db.commit(); return marca_out(m)

@router.get("/alertas")
def alerts(db:Session=Depends(get_db)):
    entries=[a for v in fleet(db) for a in v["alertas"]]
    return {"total":len(entries),"notificacoes":sum(a["nivel"]!="informacao" for a in entries),"items":entries}

def attachment(data,media,name):
    return Response(data,media_type=media,headers={"Content-Disposition":f'attachment; filename="{name}"',"Cache-Control":"private, no-store"})

@router.get("/marcacoes/{mid}/calendario.ics")
def calendar(mid:int,db:Session=Depends(get_db)):
    m=db.get(FrotaMarcacao,mid)
    if not m: not_found()
    if m.estado!="agendada": raise HTTPException(422,"A marcação não está agendada.")
    v=vehicle(db,m.veiculo_id)
    def esc(s): return str(s).replace("\\","\\\\").replace("\n","\\n").replace("\r","").replace(",","\\,").replace(";","\\;")
    if m.hora:
        dt=datetime.combine(m.data,m.hora,ZoneInfo("Europe/Lisbon")).astimezone(timezone.utc)
        start="DTSTART:"+dt.strftime("%Y%m%dT%H%M%SZ")
    else: start="DTSTART;VALUE=DATE:"+m.data.strftime("%Y%m%d")
    lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Unidal//Gestao Viaturas//PT","CALSCALE:GREGORIAN","BEGIN:VEVENT",
           f"UID:unidal-frota-{m.id}@unidal.pt","DTSTAMP:"+datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ"),start,
           "SUMMARY:"+esc(f"{v.matricula} - {TIPOS[m.tipo]}"),"DESCRIPTION:"+esc(m.descricao),
           "BEGIN:VALARM","TRIGGER:-P1D","ACTION:DISPLAY","DESCRIPTION:Lembrete de viatura","END:VALARM","END:VEVENT","END:VCALENDAR"]
    return attachment(("\r\n".join(lines)+"\r\n").encode(),"text/calendar; charset=utf-8",f"marcacao-{mid}.ics")

@router.get("/verificacoes/{rid}/pdf")
def pdf(rid:int,db:Session=Depends(get_db)):
    r=get_check(db,rid); data=check_out(db,r); buf=BytesIO(); styles=getSampleStyleSheet()
    styles["Title"].textColor=colors.HexColor("#991b1b")
    story=[]
    def line(label,value=None,heading=False):
        s=label if value is None else f"{label}: {value if value is not None else '—'}"
        story.append(Paragraph(escape(str(s)).replace("\n","<br/>"),styles["Heading2" if heading else "BodyText"]))
    story.append(Paragraph("UNIDAL | Verificação de viatura",styles["Title"]))
    if r.cancelada: line("VERIFICAÇÃO CANCELADA",heading=True)
    for k,label in [("matricula","Matrícula"),("empresa","Empresa"),("descricao","Marca/modelo"),("tipo","Tipo"),("data","Data"),("responsavel_nome","Responsável"),("km","Quilometragem")]:
        line(label,data[k] if data[k] is not None else "—")
    for k in VAL: line(LABELS[k],data[k] if data[k] is not None else "—")
    line("Lista de verificação",heading=True)
    for k,(_,label) in CHECKLIST.items(): line(label,{True:"SIM",False:"NÃO",None:"Por verificar"}[r.itens[k]])
    line("Resumo",f"{data['confirmados']} confirmados / {data['faltas']} faltas / {data['pendentes']} por verificar")
    line("Cartões",heading=True)
    if not r.cartoes: line("Sem cartões associados")
    for c in r.cartoes: line(c["nome"]+(" • "+c["ultimos_quatro"] if c["ultimos_quatro"] else ""),({True:"Presente",False:"Em falta",None:"Por verificar"}[c["presente"]])+(" - associação divergente" if not c["esperado"] else ""))
    line("Marcações",heading=True)
    for m in data["marcacoes"]: line(f"{m['data']} {m['hora'] or ''} - {TIPOS[m['tipo']]}",f"{m['descricao']} ({m['estado']})")
    line("Observações",r.observacao or "—",True)
    for f in db.query(FrotaFoto).filter_by(verificacao_id=r.id).all():
        story.append(Spacer(1,12)); im=PDFImage(BytesIO(f.conteudo)); im._restrictSize(460,400); story.append(im)
    SimpleDocTemplate(buf,title=f"Verificação {r.matricula}").build(story)
    return attachment(buf.getvalue(),"application/pdf",f"verificacao-{rid}.pdf")

@router.get("/exportar.xlsx")
def xlsx(db:Session=Depends(get_db)):
    wb=Workbook(); wb.remove(wb.active)
    def sheet(name,headers,rows):
        ws=wb.create_sheet(name); ws.append(headers)
        for row in rows:
            ws.append([("'"+x if isinstance(x,str) and x.lstrip().startswith(("=","+","-","@")) else x) for x in row])
        ws.freeze_panes="A2"; ws.auto_filter.ref=ws.dimensions
        for col in ws.columns: ws.column_dimensions[col[0].column_letter].width=min(65,max(14,max(len(str(c.value or "")) for c in col)+2))
    fs=fleet(db)
    sheet("Frota",["Matrícula","Empresa","Tipo","Marca/modelo","Ativa","Km","Data km",*[LABELS[k] for k in VAL],"Cartões"],[[v["matricula"],v["empresa"],v["tipo"],v["descricao"],v["ativo"],v["km"]["km"] if v["km"] else None,v["km"]["data"] if v["km"] else None,*[v[k] for k in VAL],", ".join(c["nome"] for c in v["cartoes"])] for v in fs])
    sheet("Verificações",["ID","Matrícula","Empresa","Data","Responsável","Km","Cancelada",*[LABELS[k] for k in VAL],*[v[1] for v in CHECKLIST.values()],"Cartões","Observações"],[[r.id,r.matricula,r.empresa,r.data,r.responsavel_nome,r.km,r.cancelada,*[getattr(r,k) for k in VAL],*[r.itens[k] for k in CHECKLIST],"; ".join(c["nome"]+": "+str(c["presente"])+(" (divergente)" if not c["esperado"] else "") for c in r.cartoes),r.observacao] for r in db.query(FrotaVerificacao).all()])
    plates={v["id"]:v["matricula"] for v in fs}
    sheet("Quilometragem",["Matrícula","Data","Km","Registado por","Cancelado"],[[plates[r.veiculo_id],r.data,r.km,r.usuario_nome,r.cancelado] for r in db.query(FrotaKm).all()])
    sheet("Marcações",["Matrícula","Data","Hora","Tipo","Descrição","Estado"],[[plates[m.veiculo_id],m.data,m.hora,m.tipo,m.descricao,m.estado] for m in db.query(FrotaMarcacao).all()])
    sheet("Faltas e alertas",["Matrícula","Tipo","Mensagem","Nível"],[[a["matricula"],a["tipo"],a["mensagem"],a["nivel"]] for v in fs for a in v["alertas"]])
    b=BytesIO(); wb.save(b)
    return attachment(b.getvalue(),"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet","frota-unidal.xlsx")
