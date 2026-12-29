"""Calendário de férias: workflow, permissões e migração em SQLite isolado."""
from test_documentos_notificacoes import ctx  # noqa: F401
from app.models.funcao import Funcao
from app.models.ferias import Ferias


def dar_funcao(db, *users):
    funcao = Funcao(codigo="CHEFE_EQUIPE", nome="Chefe de equipa", is_active=True)
    db.add(funcao)
    for u in users:
        u.funcoes.append(funcao)
    db.commit()


def criar(c, usuario, inicio="2027-01-03", fim="2027-01-10", observacao="Pedido do funcionário"):
    return c.post("/ferias/", json={
        "usuario_id": usuario.id, "data_inicio": inicio, "data_fim": fim, "observacao": observacao,
    })


def listar(c, inicio="2027-01-01", fim="2027-12-31", incluir_encerradas=True):
    return c.get("/ferias/", params={"inicio": inicio, "fim": fim, "incluir_encerradas": incluir_encerradas})


def editar(c, id_, inicio="2027-01-03", fim="2027-01-10"):
    return c.put(f"/ferias/{id_}", json={"data_inicio": inicio, "data_fim": fim, "observacao": "Alterado"})


def decidir(c, id_, estado="aprovada", motivo=""):
    return c.patch(f"/ferias/{id_}/decisao", json={"estado": estado, "motivo": motivo})


def test_fluxo_chefe_escritorio_funcionario(ctx):
    c, db, users, atual, _ = ctx
    admin, admin2, chefe, outro_chefe, empregado = users
    dar_funcao(db, chefe, outro_chefe)

    atual["user"] = empregado
    assert criar(c, empregado).status_code == 403
    assert c.get("/ferias/funcionarios").status_code == 403

    atual["user"] = chefe
    r = criar(c, empregado)
    assert r.status_code == 201, r.text
    f = r.json()
    assert f["estado"] == "pendente" and f["pode_editar"]
    assert f["criado_por_nome"] == chefe.name
    assert decidir(c, f["id"]).status_code == 403
    assert c.get("/ferias/funcionarios").status_code == 200
    assert editar(c, f["id"]).status_code == 200
    outro = criar(c, chefe)
    assert outro.status_code == 201  # diferentes funcionários podem sobrepor-se

    atual["user"] = outro_chefe
    dados = listar(c).json()
    assert len(dados) == 2  # calendário coletivo, sem anotações privadas
    assert all(p["observacao"] is None and p["criado_por"] is None and not p["pode_editar"] for p in dados)
    assert editar(c, f["id"]).status_code == 403
    assert c.delete(f"/ferias/{f['id']}").status_code == 403

    atual["user"] = admin2
    assert criar(c, empregado, "2027-06-01", "2027-06-04").status_code == 403
    r = decidir(c, f["id"])
    assert r.status_code == 200, r.text
    assert r.json()["estado"] == "aprovada"
    assert r.json()["decidido_por_nome"] == admin2.name
    assert db.get(Ferias, f["id"]).decidido_por == admin2.id
    assert decidir(c, f["id"]).status_code == 409
    assert editar(c, f["id"]).status_code == 403

    atual["user"] = empregado
    dados = listar(c).json()
    assert len(dados) == 1 and dados[0]["estado"] == "aprovada"
    assert dados[0]["observacao"] == "Alterado"
    assert c.delete(f"/ferias/{f['id']}").status_code == 403
    atual["user"] = chefe
    assert editar(c, f["id"]).status_code == 409
    assert c.delete(f"/ferias/{f['id']}").status_code == 409
    atual["user"] = admin
    assert c.delete(f"/ferias/{f['id']}").status_code == 204
    assert listar(c, incluir_encerradas=False).json()[0]["usuario_id"] == chefe.id


def test_reprovacao_e_reapresentacao(ctx):
    c, db, users, atual, _ = ctx
    admin, _, chefe, outro, empregado = users
    dar_funcao(db, chefe, outro)
    atual["user"] = chefe
    f = criar(c, empregado).json()
    atual["user"] = admin
    assert decidir(c, f["id"], "reprovada", " ").status_code == 422
    r = decidir(c, f["id"], "reprovada", "Equipa indisponível")
    assert r.status_code == 200 and r.json()["estado"] == "reprovada"
    assert listar(c, incluir_encerradas=False).json() == []
    atual["user"] = chefe
    assert listar(c).json()[0]["motivo_decisao"] == "Equipa indisponível"
    atual["user"] = outro
    assert listar(c).json() == []
    atual["user"] = empregado
    assert listar(c).json()[0]["estado"] == "reprovada"
    atual["user"] = chefe
    assert criar(c, empregado).status_code == 201  # pedido anterior rejeitado não bloqueia novo
    assert criar(c, empregado).status_code == 409


def test_intervalos_sobrepostos_limites_e_cruzamento_ano(ctx):
    c, db, users, atual, _ = ctx
    admin, _, chefe, outro, empregado = users
    dar_funcao(db, chefe)
    atual["user"] = chefe
    assert criar(c, empregado, "2027-02-01", "2027-01-01").status_code == 422
    f = criar(c, empregado, "2026-12-28", "2027-01-03")
    assert f.status_code == 201
    assert len(listar(c, "2026-01-01", "2026-12-31").json()) == 1
    assert len(listar(c, "2027-01-01", "2027-12-31").json()) == 1
    assert criar(c, empregado, "2027-01-03", "2027-01-06").status_code == 409
    assert criar(c, outro, "2027-01-03", "2027-01-06").status_code == 201
    f2 = criar(c, empregado, "2027-01-04", "2027-01-05")
    assert f2.status_code == 201
    assert editar(c, f2.json()["id"], "2027-01-03", "2027-01-05").status_code == 409
    assert listar(c, "2027-12-31", "2027-01-01").status_code == 422
    assert listar(c, "2026-01-01", "2027-12-31").status_code == 422
    assert listar(c, "2028-01-01", "2028-12-31").status_code == 200
    assert listar(c, "2027-01-06", "2027-01-09").json()[0]["usuario_id"] == outro.id

    empregado.is_active = False
    db.commit()
    assert criar(c, empregado, "2027-02-01", "2027-02-02").status_code == 422
    atual["user"] = admin
    assert decidir(c, f2.json()["id"]).status_code == 422
    atual["user"] = empregado
    assert listar(c).status_code == 403
    assert c.get("/ferias/funcionarios").status_code == 403


def test_funcao_inativa_e_sem_autenticacao(ctx):
    c, db, users, atual, _ = ctx
    chefe, empregado = users[2], users[4]
    dar_funcao(db, chefe)
    chefe.funcoes[0].is_active = False
    db.commit()
    atual["user"] = chefe
    assert criar(c, empregado).status_code == 403
    assert c.get("/ferias/funcionarios").status_code == 403
    from app.main import app
    from app.dependencies.auth import get_current_user
    app.dependency_overrides.pop(get_current_user)
    assert listar(c).status_code == 401
    assert criar(c, empregado).status_code == 401


def test_migracao_preserva_users():
    from importlib.util import module_from_spec, spec_from_file_location
    from pathlib import Path
    import sqlalchemy as sa
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    path = Path(__file__).resolve().parents[1] / "backend/alembic/versions/b48d91c73e6f_calendario_ferias.py"
    spec = spec_from_file_location("migration_ferias", path)
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("INSERT INTO users (id) VALUES (1)")
        with Operations.context(MigrationContext.configure(conn)):
            migration.upgrade()
        insp = sa.inspect(conn)
        assert "ferias" in insp.get_table_names()
        assert "estado" in {c["name"] for c in insp.get_columns("ferias")}
        assert conn.exec_driver_sql("SELECT id FROM users").scalar() == 1
        with Operations.context(MigrationContext.configure(conn)):
            migration.downgrade()
        assert "ferias" not in sa.inspect(conn).get_table_names()
        assert conn.exec_driver_sql("SELECT id FROM users").scalar() == 1
    engine.dispose()
