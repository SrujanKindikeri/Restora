import sys
from django.core.management.base import BaseCommand
from django.db import connection
from django.db.utils import OperationalError


class Command(BaseCommand):
    help = "Verify database connectivity and print non-sensitive connection diagnostics."

    def handle(self, *args, **options):
        cfg = connection.settings_dict
        host = cfg.get("HOST") or "local"
        port = cfg.get("PORT") or "default"
        name = cfg.get("NAME")
        user = cfg.get("USER") or "n/a"
        sslmode = (cfg.get("OPTIONS") or {}).get("sslmode", "default")

        try:
            connection.ensure_connection()
            with connection.cursor() as cursor:
                cursor.execute("SELECT 1")
                cursor.fetchone()
            self.stdout.write(
                self.style.SUCCESS(
                    f"Database connection OK: vendor={connection.vendor} host={host} port={port} db={name} user={user} sslmode={sslmode}"
                )
            )
        except OperationalError as exc:
            self.stderr.write(
                self.style.ERROR(
                    f"Database connection FAILED: vendor={connection.vendor} host={host} port={port} db={name} user={user}"
                )
            )
            self.stderr.write(
                "Remediation: verify PostgreSQL is running, .env POSTGRES_USER/POSTGRES_PASSWORD/POSTGRES_DB match the database, "
                "or run infrastructure/scripts/init_postgres.ps1 (Windows) / init_postgres.sh (Linux/Docker)."
            )
            self.stderr.write(f"Detail: {exc}")
            sys.exit(1)
