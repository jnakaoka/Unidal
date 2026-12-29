# app/main.py
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.routes.user import router as user_router
from app.routes.auth import router as auth_router
from app.routes.perfil import router as perfil
from app.routes.projeto import router as projeto
from app.routes.registro_hora import router as registro_hora
from app.routes.cliente import router as cliente_router
from app.routes.obra import router as obra_router
from app.routes import relatorio
from app.routes.veiculo import router as veiculo_router
from app.routes.maquina import router as maquina_router
from app.routes.face_profile import router as face_profile_router
from app.routes.cartao import router as cartao_router
from app.routes.cartao_veiculo_associacao import (
    router as cartao_veiculo_associacao_router,
)
from app.routes.veiculo_condutor_associacao import (
    router as veiculo_condutor_associacao_router,
)
from app.routes.ocorrencia import router as ocorrencia_router
from app.routes.material import router as material_router

app = FastAPI()

ALLOWED_ORIGINS = [
    #"https://apontamento-unidal.duckdns.org",  # front prod
    "https://apontamento.unidal.pt",
    "http://localhost:3010",
    "http://127.0.0.1:3010",
    "http://localhost:8080",
    "http://127.0.0.1:8080",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS,
    allow_credentials=True,  # deixe False se usa Authorization: Bearer
    allow_methods=["*"],
    allow_headers=["*"],
    # allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    # allow_headers=["Authorization", "Content-Type", "Accept", "Origin"],
)

app.include_router(user_router, prefix="/users", tags=["Users"])
app.include_router(auth_router, tags=["Auth"])
app.include_router(perfil, tags=["Perfis"])
#app.include_router(projeto, prefix="/projetos", tags=["Projetos"])
app.include_router(registro_hora, prefix="/registro-horas", tags=["Registro de Horas"])
app.include_router(relatorio.router, prefix="/relatorio", tags=["Relatório"])
app.include_router(cliente_router, prefix="/clientes", tags=["Clientes"])
app.include_router(obra_router, prefix="/obras", tags=["Obras"])
app.include_router(veiculo_router, prefix="/veiculos", tags=["Veículos"])
app.include_router(maquina_router, prefix="/maquinas", tags=["Máquinas"])
app.include_router(face_profile_router, prefix="/biometrics", tags=["Biometria Facial"])
app.include_router(cartao_router, prefix="/cartoes", tags=["Cartões"])
app.include_router(cartao_veiculo_associacao_router, prefix="/cartao-veiculo-associacoes", tags=["Cartões por Veículo"])
app.include_router(veiculo_condutor_associacao_router, prefix="/veiculo-condutor-associacoes", tags=["Condutores por Veículo"])
app.include_router(ocorrencia_router, prefix="/ocorrencias", tags=["Ocorrências"])
app.include_router(material_router, prefix="/materiais", tags=["Materiais / Estaleiro"])

# from fastapi import FastAPI
# from app.routes.user import router as user_router
# from app.routes.auth import router as auth_router  # novo
# from app.routes.perfil import router as perfil
# from app.routes.projeto import router as projeto
# from app.routes.registro_hora import router as registro_hora
# from fastapi.middleware.cors import CORSMiddleware
# from app.routes import relatorio

# app = FastAPI()

# origins = [
#     "http://localhost:3010",
#     "http://127.0.0.1:3010",
#     "https://apontamento-unidal.duckdns.org",
#     "http://apontamento-unidal.duckdns.org"
# ]

# app.include_router(user_router, prefix="/users", tags=["Users"])
# app.include_router(auth_router, tags=["Auth"])  # novo
# app.include_router(perfil, prefix="/perfis", tags=["Perfis"])
# app.include_router(projeto, prefix="/projetos", tags=["Projetos"])
# app.include_router(registro_hora, prefix="/registro-horas", tags=["Registro de Horas"])
# app.include_router(relatorio.router, prefix="/relatorio", tags=["Relatório"])


# app.add_middleware(
#     CORSMiddleware,
#     allow_origins=["https://apontamento-unidal.duckdns.org", "https://api.apontamento-unidal.duckdns.org"],
#     allow_origins=["*"],  # Ou especifique ["http://localhost:3010"]
#     allow_credentials=True,
#     allow_methods=["*"],  # <- Isso aqui é importante
#     allow_headers=["*"],
# )

# # from fastapi import FastAPI, WebSocket
# # from app.routes import auth, user

# # app = FastAPI()

# # app.include_router(auth.router, prefix="/auth", tags=["Auth"])
# # app.include_router(user.router, prefix="/users", tags=["Users"])

# # @app.websocket("/ws")
# # async def websocket_endpoint(websocket: WebSocket):
# #     await websocket.accept()
# #     while True:
# #         data = await websocket.receive_text()
# #         await websocket.send_text(f"Recebido: {data}")

from app.routes.documento import router as documento_router
from app.routes.notificacao import router as notificacao_router
app.include_router(documento_router)
app.include_router(notificacao_router)


from app.routes.face_attendance import router as face_attendance_router
app.include_router(face_attendance_router, prefix="/face-attendance", tags=["Diárias Faciais Experimentais"])

from app.routes.video_formacao import router as video_formacao_router
app.include_router(video_formacao_router)

from app.routes.ferias import router as ferias_router
app.include_router(ferias_router)

from app.routes.frota import router as frota_router
app.include_router(frota_router)
