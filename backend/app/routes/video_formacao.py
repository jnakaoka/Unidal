import os
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.database import get_db
from app.dependencies.auth import get_current_user
from app.models.documento import CategoriaDocumento
from app.models.video_formacao import VideoFormacao
from app.routes.documento import admin_ativo, categoria_autorizada, pode_aceder

router = APIRouter(prefix="/videos-formacao", tags=["Vídeos de formação"])
FORMATOS = {".mp4": "video/mp4", ".webm": "video/webm"}


class VideoEdicao(BaseModel):
    titulo: str = Field(min_length=1, max_length=200)
    descricao: str = Field(default="", max_length=10000)
    categoria_id: int
    ativo: bool
    url_externa: str | None = Field(default=None, max_length=2048)


def pasta_videos():
    return Path(os.getenv("VIDEOS_FORMACAO_DIR", "/app/data/videos-formacao"))


def titulo_validado(titulo):
    if not titulo.strip():
        raise HTTPException(422, "Informe o título.")
    return titulo.strip()


def link_validado(url):
    url = (url or "").strip()
    try:
        partes = urlsplit(url)
        valido = (
            len(url) <= 2048 and partes.scheme == "https"
            and bool(partes.hostname) and partes.username is None and partes.password is None
            and not any(c.isspace() or ord(c) < 32 or c == "\\" for c in url)
        )
        _ = partes.port
    except ValueError:
        valido = False
    if not valido:
        raise HTTPException(422, "Informe um link HTTPS válido (por exemplo, YouTube ou Vimeo).")
    return url


def resposta(video):
    return {
        "id": video.id,
        "titulo": video.titulo,
        "descricao": video.descricao,
        "categoria_id": video.categoria_id,
        "ativo": video.ativo,
        "origem": "link" if video.url_externa else "ficheiro",
        "url_externa": video.url_externa,
        "tamanho": video.tamanho,
        "criado_em": video.criado_em,
    }


def video_autorizado(db, video_id, user):
    video = db.get(VideoFormacao, video_id)
    if not video or (not video.ativo and user.perfil.nome.lower() != "admin"):
        raise HTTPException(404, "Vídeo não encontrado.")
    categoria_autorizada(db, video.categoria_id, user)
    return video


@router.get("/")
def listar(db: Session = Depends(get_db), user=Depends(get_current_user)):
    ids = [c.id for c in db.query(CategoriaDocumento).all() if pode_aceder(c, user)]
    query = db.query(VideoFormacao).filter(VideoFormacao.categoria_id.in_(ids))
    if user.perfil.nome.lower() != "admin":
        query = query.filter(VideoFormacao.ativo.is_(True))
    return [resposta(v) for v in query.order_by(VideoFormacao.titulo, VideoFormacao.id).all()]


@router.get("/config")
def configuracao(user=Depends(admin_ativo)):
    return {"max_mb": limite_mb()}


def limite_mb():
    # Keep below the typical Cloudflare 100 MB request limit, including multipart overhead.
    return max(1, min(int(os.getenv("VIDEOS_FORMACAO_MAX_MB", "50")), 90))


def guardar_ficheiro(ficheiro):
    ext = Path(ficheiro.filename or "").suffix.lower()
    if ext not in FORMATOS:
        raise HTTPException(422, "Utilize um vídeo MP4 ou WebM.")
    primeiro = ficheiro.file.read(1024 * 1024)
    if not primeiro:
        raise HTTPException(422, "Ficheiro vazio.")
    # Recognize the container; browsers still determine codec compatibility.
    if (ext == ".mp4" and primeiro[4:8] != b"ftyp") or (
        ext == ".webm" and not primeiro.startswith(b"\x1a\x45\xdf\xa3")
    ):
        raise HTTPException(422, "O conteúdo não corresponde ao formato de vídeo indicado.")
    pasta = pasta_videos()
    pasta.mkdir(parents=True, exist_ok=True)
    chave = uuid4().hex + ext
    destino = pasta / chave
    tamanho = 0
    limite = limite_mb() * 1024 * 1024
    criado = False
    try:
        with destino.open("xb") as stream:
            criado = True
            chunk = primeiro
            while chunk:
                tamanho += len(chunk)
                if tamanho > limite:
                    raise HTTPException(413, "Vídeo acima do limite de tamanho.")
                stream.write(chunk)
                chunk = ficheiro.file.read(1024 * 1024)
    except Exception:
        if criado:
            destino.unlink(missing_ok=True)
        raise
    return chave, FORMATOS[ext], tamanho


@router.post("/", status_code=201)
def publicar(
    titulo: str = Form(..., min_length=1, max_length=200),
    categoria_id: int = Form(...),
    descricao: str = Form("", max_length=10000),
    origem: str = Form(...),
    url_externa: str | None = Form(None),
    ficheiro: UploadFile | None = File(None),
    db: Session = Depends(get_db),
    user=Depends(admin_ativo),
):
    chave = None
    try:
        categoria_autorizada(db, categoria_id, user)
        video = VideoFormacao(
            titulo=titulo_validado(titulo), categoria_id=categoria_id,
            descricao=descricao, criado_por=user.id, ativo=True,
        )
        if origem == "link" and ficheiro is None:
            video.url_externa = link_validado(url_externa)
        elif origem == "ficheiro" and ficheiro is not None and not url_externa:
            chave, video.tipo_mime, video.tamanho = guardar_ficheiro(ficheiro)
            video.chave = chave
        else:
            raise HTTPException(422, "Selecione um ficheiro ou um link, não ambos.")
        db.add(video)
        db.flush()
        result = resposta(video)
        db.commit()
        return result
    except Exception:
        db.rollback()
        if chave:
            (pasta_videos() / chave).unlink(missing_ok=True)
        raise
    finally:
        if ficheiro is not None:
            ficheiro.file.close()


@router.put("/{video_id}")
def editar(video_id: int, dados: VideoEdicao, db: Session = Depends(get_db), user=Depends(admin_ativo)):
    video = video_autorizado(db, video_id, user)
    categoria_autorizada(db, dados.categoria_id, user)
    titulo = titulo_validado(dados.titulo)
    if video.url_externa:
        url_externa = link_validado(dados.url_externa)
    else:
        if dados.url_externa:
            raise HTTPException(422, "Não é possível converter um vídeo carregado em link.")
        url_externa = None
    video.titulo = titulo
    video.descricao = dados.descricao
    video.categoria_id = dados.categoria_id
    video.ativo = dados.ativo
    video.url_externa = url_externa
    result = resposta(video)
    db.commit()
    return result


@router.get("/{video_id}/ficheiro")
def ficheiro_video(video_id: int, db: Session = Depends(get_db), user=Depends(get_current_user)):
    video = video_autorizado(db, video_id, user)
    if not video.chave or video.tipo_mime not in FORMATOS.values():
        raise HTTPException(404, "Ficheiro não encontrado.")
    destino = pasta_videos() / video.chave
    if not destino.is_file():
        raise HTTPException(404, "Ficheiro não encontrado.")
    return FileResponse(
        destino, media_type=video.tipo_mime,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )
