"""Vídeos educativos: testes isolados com a fixture SQLite de documentos."""
from test_documentos_notificacoes import categoria, ctx  # noqa: F401

MP4 = b"\x00\x00\x00\x18ftypisom" + b"conteudo de teste"


def link(client, cid, url="https://www.youtube.com/watch?v=example"):
    return client.post("/videos-formacao/", data={
        "titulo": "Segurança em obra", "categoria_id": cid,
        "descricao": "Formação", "origem": "link", "url_externa": url,
    })


def upload(client, cid, data=MP4, filename="treino.mp4"):
    return client.post("/videos-formacao/", data={
        "titulo": "Treino", "categoria_id": cid, "origem": "ficheiro",
    }, files={"ficheiro": (filename, data, "video/mp4")})


def editar(client, video, **alteracoes):
    dados = {k: video[k] for k in ("titulo", "descricao", "categoria_id", "ativo", "url_externa")}
    return client.put(f"/videos-formacao/{video['id']}", json={**dados, **alteracoes})


def test_permissoes_video_link_edicao_e_ativacao(ctx):
    c, db, users, atual, _ = ctx
    cid = categoria(c, visibilidade="usuarios", usuario_ids=[users[2].id])
    r = link(c, cid)
    assert r.status_code == 201, r.text
    video = r.json()
    assert video["origem"] == "link"
    assert video["ativo"] is True
    assert "chave" not in video
    atual["user"] = users[3]
    assert c.get("/videos-formacao/").json() == []
    assert c.get(f"/videos-formacao/{video['id']}/ficheiro").status_code == 404
    assert link(c, cid).status_code == 403
    assert editar(c, video, titulo="Sem autorização").status_code == 403
    atual["user"] = users[2]
    assert c.get("/videos-formacao/").json()[0]["id"] == video["id"]
    atual["user"] = users[0]
    assert editar(c, video, titulo="Novo título", ativo=False).status_code == 200
    assert c.get("/videos-formacao/").json()[0]["ativo"] is False
    atual["user"] = users[2]
    assert c.get("/videos-formacao/").json() == []
    atual["user"] = users[0]
    assert editar(c, video, ativo=True, titulo="Novo título").status_code == 200
    atual["user"] = users[2]
    assert c.get("/videos-formacao/").json()[0]["titulo"] == "Novo título"
    users[2].is_active = False
    db.commit()
    assert c.get("/videos-formacao/").json() == []


def test_ficheiro_necessita_acesso_e_respeita_revogacao(ctx, monkeypatch):
    c, _, users, atual, pasta = ctx
    monkeypatch.setenv("VIDEOS_FORMACAO_DIR", str(pasta / "videos"))
    cid = categoria(c, visibilidade="perfis", perfil_ids=[users[4].perfil_id])
    r = upload(c, cid)
    assert r.status_code == 201, r.text
    video = r.json()
    assert video["origem"] == "ficheiro"
    assert "chave" not in video
    caminho = f"/videos-formacao/{video['id']}/ficheiro"
    atual["user"] = users[2]
    assert c.get(caminho).status_code == 404
    atual["user"] = users[4]
    r = c.get(caminho)
    assert r.status_code == 200
    assert r.content == MP4 and r.headers["content-type"] == "video/mp4"
    assert "no-store" in r.headers["cache-control"]
    assert c.get("/videos-formacao/").json()[0]["id"] == video["id"]
    atual["user"] = users[0]
    assert editar(c, video, ativo=False).status_code == 200
    atual["user"] = users[4]
    assert c.get(caminho).status_code == 404
    atual["user"] = users[0]
    assert editar(c, video, ativo=True).status_code == 200
    assert c.put(f"/documentos/categorias/{cid}", json={"nome": "Segurança", "visibilidade": "admin"}).status_code == 200
    atual["user"] = users[4]
    assert c.get(caminho).status_code == 404
    assert c.get("/videos-formacao/").json() == []
    assert len(list((pasta / "videos").iterdir())) == 1


def test_validacao_links_upload_e_limites(ctx, monkeypatch):
    c, _, _, _, pasta = ctx
    monkeypatch.setenv("VIDEOS_FORMACAO_DIR", str(pasta / "videos"))
    monkeypatch.setenv("VIDEOS_FORMACAO_MAX_MB", "1")
    cid = categoria(c)
    for url in ("javascript:alert(1)", "http://example.com", "https://", "https://u:p@example.com", "https://example.com\\evil"):
        assert link(c, cid, url).status_code == 422
    assert upload(c, cid, filename="treino.exe").status_code == 422
    assert upload(c, cid, data=b"").status_code == 422
    assert upload(c, cid, data=b"<html>not a video</html>").status_code == 422
    assert upload(c, cid, data=MP4 + b"x" * (1024 * 1024)).status_code == 413
    assert not list((pasta / "videos").iterdir())
    assert c.post("/videos-formacao/", data={"titulo": "Ambos", "categoria_id": cid,
        "origem": "ficheiro", "url_externa": "https://example.com"},
        files={"ficheiro": ("treino.mp4", MP4)}).status_code == 422
    assert c.get("/videos-formacao/").json() == []


def test_sem_login(ctx):
    c, *_ = ctx
    from app.main import app
    from app.dependencies.auth import get_current_user
    app.dependency_overrides.pop(get_current_user)
    assert c.get("/videos-formacao/").status_code == 401
    assert c.get("/videos-formacao/1/ficheiro").status_code == 401


def test_migracao_cria_e_remove_apenas_tabela_de_videos():
    from importlib.util import module_from_spec, spec_from_file_location
    from pathlib import Path
    import sqlalchemy as sa
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    path = Path(__file__).resolve().parents[1] / "backend/alembic/versions/a6c34e29b715_videos_formacao.py"
    spec = spec_from_file_location("migration_videos", path)
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("CREATE TABLE documento_categorias (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("INSERT INTO documento_categorias (id) VALUES (1)")
        with Operations.context(MigrationContext.configure(conn)):
            migration.upgrade()
        assert "videos_formacao" in sa.inspect(conn).get_table_names()
        assert conn.exec_driver_sql("SELECT id FROM documento_categorias").scalar() == 1
        with Operations.context(MigrationContext.configure(conn)):
            migration.downgrade()
        assert "videos_formacao" not in sa.inspect(conn).get_table_names()
        assert conn.exec_driver_sql("SELECT id FROM documento_categorias").scalar() == 1
    engine.dispose()
