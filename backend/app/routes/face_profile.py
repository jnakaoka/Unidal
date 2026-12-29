import os
import logging
from time import perf_counter
from uuid import uuid4

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status, Query
from sqlalchemy.orm import Session
from sqlalchemy import and_, func
from starlette.concurrency import run_in_threadpool

from app.database import get_db
from app.dependencies.auth import require_role, get_current_user
from app.models.user import User
from app.models.face_profile import FaceProfile
from app.utils.text import normalizar_texto_busca
from app.schemas.face_profile import (
    FaceProfileEnrollOut,
    FaceProfileRevokeOut,
    FaceProfileStatusOut,
    FaceProfileVerifyOut,
)
from app.services import face_profile as face_profile_service
from app.services.face_engine import (
    FaceEngine,
    FaceEngineError,
    FaceEngineNotConfiguredError,
    get_face_engine,
)


from app.services import face_rollout as rollout

router = APIRouter()
logger = logging.getLogger("uvicorn.error.face")

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
MAX_IMAGE_BYTES = 5 * 1024 * 1024
MIN_ENROLLMENT_IMAGES = 1
MAX_ENROLLMENT_IMAGES = 5


def require_face_feature_enabled():
    """Desativada por defeito, incluindo em produção."""
    if not rollout.biometrics_enabled():
        raise HTTPException(status_code=503, detail="Biometria facial experimental desativada.")


async def _read_face_image(image: UploadFile) -> bytes:
    if image.content_type not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Formato inválido. Use JPEG, PNG ou WebP.",
        )

    data = await image.read(MAX_IMAGE_BYTES + 1)
    if not data:
        raise HTTPException(status_code=422, detail="Imagem facial vazia.")
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Imagem facial excede o limite de 5 MB.",
        )
    return data


async def _run_face_engine(operation, callback, *args):
    request_id = uuid4().hex[:12]
    started = perf_counter()
    try:
        result = await run_in_threadpool(callback, *args)
    except FaceEngineError as exc:
        code = 503 if isinstance(exc, FaceEngineNotConfiguredError) else 422
        logger.warning(
            "face_request operation=%s request_id=%s status=%s duration_ms=%.1f reason=%s",
            operation, request_id, code, (perf_counter() - started) * 1000, str(exc),
        )
        raise HTTPException(status_code=code, detail=str(exc), headers={"X-Face-Request-ID": request_id}) from exc
    except Exception as exc:
        logger.exception("face_request operation=%s request_id=%s status=500 duration_ms=%.1f",
                         operation, request_id, (perf_counter() - started) * 1000)
        raise HTTPException(status_code=500, detail="Erro interno ao validar o rosto. Tente novamente.",
                            headers={"X-Face-Request-ID": request_id}) from exc
    duration_ms = round((perf_counter() - started) * 1000, 1)
    logger.info("face_request operation=%s request_id=%s status=200 duration_ms=%.1f",
                operation, request_id, duration_ms)
    return result, request_id, duration_ms


@router.get("/users/{user_id}/status", response_model=FaceProfileStatusOut)
def face_profile_status(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin")),
):
    require_face_feature_enabled()
    rollout.require_actor(current_user)
    rollout.require_person(user_id)
    return face_profile_service.get_status(db, user_id)


@router.post("/capture/check")
async def check_face_capture(
    image: UploadFile = File(...),
    current_user: User = Depends(require_role("admin")),
    face_engine: FaceEngine = Depends(get_face_engine),
):
    """Validação prévia de uma fotografia; não grava biometria nem imagem."""
    require_face_feature_enabled()
    rollout.require_actor(current_user)
    image_bytes = await _read_face_image(image)
    _, request_id, duration_ms = await _run_face_engine("capture_check", face_engine.extract_embedding, image_bytes)
    return {"valid": True, "message": "Rosto detetado e captura aceite.",
            "request_id": request_id, "processing_ms": duration_ms}


@router.post("/users/{user_id}/enroll", response_model=FaceProfileEnrollOut)
async def enroll_face_profile(
    user_id: int,
    images: list[UploadFile] = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin")),
    face_engine: FaceEngine = Depends(get_face_engine),
):
    require_face_feature_enabled()
    rollout.require_actor(current_user)
    rollout.require_person(user_id)
    if not MIN_ENROLLMENT_IMAGES <= len(images) <= MAX_ENROLLMENT_IMAGES:
        raise HTTPException(
            status_code=422,
            detail=(
                f"Envie entre {MIN_ENROLLMENT_IMAGES} e "
                f"{MAX_ENROLLMENT_IMAGES} capturas faciais."
            ),
        )

    image_bytes = [await _read_face_image(image) for image in images]

    face_embedding, _, _ = await _run_face_engine("enroll", face_engine.build_enrollment, image_bytes)

    return face_profile_service.enroll(
        db=db,
        user_id=user_id,
        enrolled_by=current_user.id,
        face_embedding=face_embedding,
    )


@router.post("/users/{user_id}/verify", response_model=FaceProfileVerifyOut)
async def verify_face_profile(
    user_id: int,
    image: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin")),
    face_engine: FaceEngine = Depends(get_face_engine),
):
    require_face_feature_enabled()
    rollout.require_actor(current_user)
    rollout.require_person(user_id)
    image_bytes = await _read_face_image(image)
    embedding, request_id, duration_ms = await _run_face_engine("verify", face_engine.extract_embedding, image_bytes)
    try:
        result = face_profile_service.verify(db, user_id, embedding)
    except HTTPException as exc:
        logger.warning("face_verification request_id=%s status=%s", request_id, exc.status_code)
        exc.headers = {**(exc.headers or {}), "X-Face-Request-ID": request_id}
        raise
    except Exception as exc:
        logger.exception("face_verification request_id=%s status=500", request_id)
        raise HTTPException(status_code=500, detail="Erro interno ao comparar o rosto. Tente novamente.",
                            headers={"X-Face-Request-ID": request_id}) from exc
    logger.info("face_verification request_id=%s status=200 matched=%s", request_id, result["matched"])
    return {**result, "request_id": request_id, "processing_ms": duration_ms}


@router.delete("/users/{user_id}", response_model=FaceProfileRevokeOut)
def revoke_face_profile(
    user_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(require_role("admin")),
):
    require_face_feature_enabled()
    rollout.require_actor(current_user)
    rollout.require_person(user_id)
    return face_profile_service.revoke(db, user_id)


@router.get("/enrollment/users")
def enrollment_people(
    q: str = Query(default="", max_length=100),
    enrolled_only: bool = Query(default=False),
    db: Session = Depends(get_db),
    actor: User = Depends(get_current_user),
):
    """Pesquisa o cadastro existente; não cria pessoas e não procura rostos por imagem."""
    require_face_feature_enabled()
    rollout.require_actor(actor)
    if not actor.is_active or not actor.perfil or not actor.perfil.is_active or actor.perfil.nome.strip().lower() != "admin":
        raise HTTPException(403, "Apenas administradores ativos podem consultar o cadastro facial por nome.")
    enrolled = and_(FaceProfile.embedding.isnot(None), func.length(FaceProfile.embedding) > 0,
                    FaceProfile.is_active.is_(True), FaceProfile.revoked_at.is_(None))
    query = db.query(User.id, User.name, User.empresa, enrolled.label("is_enrolled")).outerjoin(
        FaceProfile, FaceProfile.user_id == User.id).filter(User.is_active.is_(True))
    if not rollout.laboratory():
        query = query.filter(User.id.in_(rollout.ids('FACE_PILOT_EMPLOYEE_IDS')))
    if enrolled_only:
        query = query.filter(enrolled)
    needle = normalizar_texto_busca(q)
    rows = query.order_by(User.name, User.id).all()
    return [dict(id=r.id, name=r.name, empresa=r.empresa, is_enrolled=bool(r.is_enrolled))
            for r in rows if needle in normalizar_texto_busca(r.name)][:30]
