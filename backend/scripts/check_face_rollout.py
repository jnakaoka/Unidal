"""Pré-verificação somente de leitura. Não aplica migrações nem ativa funcionalidades."""
import argparse
import json
import os
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.database import SessionLocal
from app.services.face_readiness import check


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--expect-db', required=True, help='Nome exato da base a inspecionar')
    args = parser.parse_args()
    if os.getenv('DB_NAME') != args.expect_db:
        parser.error('DB_NAME não corresponde à base esperada. Nenhuma operação executada.')
    with SessionLocal() as db:
        report = check(db)
        if db.get_bind().dialect.name == 'mysql' and report['database'] != args.expect_db:
            parser.error('A conexão não está na base esperada.')
        print(json.dumps(report, ensure_ascii=False, indent=2))
    return 0 if report['schema_ready'] and report['migration_ready'] else 2


if __name__ == '__main__':
    raise SystemExit(main())
