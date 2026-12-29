# tables to create on db
#classes
from .perfil import Perfil
from .funcao import Funcao, usuario_funcoes
from .user import User
from .projeto import Projeto
from .cliente import Cliente
from .obra import Obra
from .veiculo import Veiculo
from .maquina import Maquina
from .face_profile import FaceProfile
from .cartao import Cartao
from .registro_hora import RegistroHora
#tables
from .registro_hora import RegistroHoraEquipa
from app.models.cartao_veiculo_associacao import CartaoVeiculoAssociacao
from app.models.veiculo_condutor_associacao import VeiculoCondutorAssociacao
from .ocorrencia import Ocorrencia, ocorrencia_testemunhas
from .material import Material, MaterialTamanho, PedidoMaterial, PedidoMaterialItem, MovimentoEstoque

from .documento import CategoriaDocumento, Documento, DocumentoVersao
from .notificacao import EdicaoApontamento, Notificacao

from .face_attendance import FaceAttendanceSite, FaceAttendanceSession, FaceAttendanceCapture, FaceAttendanceMark
from .face_attendance import FaceAttendanceIntegration

from .video_formacao import VideoFormacao

from .ferias import Ferias

from .frota import FrotaDados, FrotaVerificacao, FrotaKm, FrotaMarcacao, FrotaFoto
