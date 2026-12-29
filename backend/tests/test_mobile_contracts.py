"""Confere o payload efetivamente serializado no mobile contra schemas reais da API."""
import json
import os
import shutil
import subprocess
from pathlib import Path
import pytest
from app.schemas.registro_hora import RegistroHoraCreate
from app.schemas.user import UserCreate
from app.schemas.cliente import ClienteCreate
from app.schemas.obra import ObraCreate
from app.schemas.maquina import MaquinaCreate
from app.schemas.material import MaterialCreate, PedidoCreate
from app.schemas.documento import CategoriaInput
from app.schemas.ocorrencia import OcorrenciaCreate
from app.schemas.cartao import CartaoCreate
from app.schemas.veiculo import VeiculoCreate
from app.schemas.cartao_veiculo_associacao import CartaoVeiculoAssociacaoCreate
from app.schemas.veiculo_condutor_associacao import VeiculoCondutorAssociacaoCreate


def test_formularios_nativos_usam_contratos_existentes(tmp_path):
    root=Path(__file__).resolve().parents[2]
    if not shutil.which('node') or not (root/'mobile/node_modules/typescript').exists():
        pytest.skip('Requer Node e npm ci em mobile para validar o contrato entre ambientes.')
    output=tmp_path/'native-contracts.json'
    result=subprocess.run(['node','--test','mobile/tests/native-modules.test.cjs'],cwd=root,
        env={**os.environ,'NATIVE_CONTRACT_OUTPUT':str(output)},capture_output=True,text=True,timeout=60)
    assert result.returncode==0,result.stdout+result.stderr
    models={'work':RegistroHoraCreate,'users':UserCreate,'clients':ClienteCreate,'sites':ObraCreate,
        'machines':MaquinaCreate,'warehouse':MaterialCreate,'orders':PedidoCreate,'categories':CategoriaInput,
        'occurrences':OcorrenciaCreate,'cards':CartaoCreate,'vehicles':VeiculoCreate,
        'cardLinks':CartaoVeiculoAssociacaoCreate,'driverLinks':VeiculoCondutorAssociacaoCreate}
    payloads=json.loads(output.read_text())
    assert set(payloads)==set(models)
    for key,payload in payloads.items():
        models[key].model_validate(payload)
