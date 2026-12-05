"""`python -m recs_trainer train`: the nightly job (a Render cron). Reads training data, trains,
evaluates against R4, and writes the model record and vectors."""

from __future__ import annotations

import argparse
import json
import logging
import os
import sys

from . import db
from .config import from_env
from .pipeline import run

log = logging.getLogger("recs_trainer")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="recs-trainer")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("train", help="train, evaluate and write a model version")
    args = parser.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    settings = from_env()
    url = os.environ.get("RECS_TRAINER_DATABASE_URL")
    if not url:
        log.error("RECS_TRAINER_DATABASE_URL is not set")
        return 2
    import psycopg  # imported here so the tests need no database driver

    if args.command == "train":
        with psycopg.connect(url, autocommit=True) as conn:
            data = db.load(conn, settings.window_days)
            log.info("loaded %d students, %d events", data.n, len(data.events))
            result = run(data, settings)
            version = db.save(conn, result, data, settings)
        print(
            json.dumps(
                {
                    "version": version,
                    "usable": result.usable,
                    "reason": result.reason,
                    "metrics": result.metrics,
                }
            )
        )
        return 0
    return 2


if __name__ == "__main__":
    sys.exit(main())
