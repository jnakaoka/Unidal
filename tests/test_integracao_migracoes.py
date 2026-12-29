"""Exercise additive modules without touching any configured MySQL database."""
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text


def test_novos_modulos_formam_uma_cadeia_aditiva_e_reversivel():
    directory = Path(__file__).parents[1] / 'backend/alembic'
    scripts = ScriptDirectory(str(directory))
    assert scripts.get_heads() == ['c5a7f0831e2d']
    chain = list(reversed(list(scripts.iterate_revisions('c5a7f0831e2d', 'd26c12290100'))))
    assert [r.revision for r in chain] == ['a6c34e29b715','b48d91c73e6f','c5a7f0831e2d']
    engine = create_engine('sqlite://')
    with engine.begin() as conn:
        # Referenced pre-existing tables; their contents must remain untouched.
        for table in ('users', 'documento_categorias', 'veiculos', 'cartoes'):
            conn.execute(text(f'CREATE TABLE {table} (id INTEGER PRIMARY KEY, marcador VARCHAR(40))'))
            conn.execute(text(f"INSERT INTO {table} VALUES (1, 'preservado')"))
        before = set(inspect(conn).get_table_names())
        with Operations.context(MigrationContext.configure(conn)):
            for revision in chain:
                revision.module.upgrade()
        after = set(inspect(conn).get_table_names())
        assert len(after - before) == 7
        for table in before:
            assert conn.execute(text(f'SELECT marcador FROM {table} WHERE id=1')).scalar_one() == 'preservado'
        with Operations.context(MigrationContext.configure(conn)):
            for revision in reversed(chain):
                revision.module.downgrade()
        assert set(inspect(conn).get_table_names()) == before
