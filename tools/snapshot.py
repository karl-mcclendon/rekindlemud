import argparse
from contextlib import closing
import os
from pathlib import Path
import sqlite3
import tempfile


def snapshot(source, target, restore):
    with tempfile.TemporaryDirectory(dir=target.parent) as scratch:
        path = Path(scratch) / "world.sqlite3"
        path.touch(mode=0o600)
        with closing(sqlite3.connect(source.resolve().as_uri() + "?mode=ro", uri=True)) as src, closing(
            sqlite3.connect(path)
        ) as db:
            src.backup(db)
            if db.execute("PRAGMA application_id").fetchone() != (1380795442,):
                raise ValueError("Not a RekindleMUD save")
            if db.execute("PRAGMA integrity_check").fetchone() != ("ok",) or db.execute("PRAGMA foreign_key_check").fetchone():
                raise ValueError("Invalid save")
            if db.execute("PRAGMA journal_mode=DELETE").fetchone() != ("delete",):
                raise ValueError("Cannot consolidate save")
            if restore:
                with db:
                    db.execute("UPDATE accounts SET session=NULL, expires=0")
        os.link(path, target)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Create a new backup file or restore into a new directory.")
    parser.add_argument("action", choices=("backup", "restore"))
    parser.add_argument("data", type=Path, help="Game save directory")
    parser.add_argument("backup", type=Path, help="SQLite snapshot file")
    args = parser.parse_args()
    save = args.data / "world.sqlite3"
    if args.action == "restore":
        args.data.mkdir(mode=0o700)
        snapshot(args.backup, save, True)
    else:
        snapshot(save, args.backup, False)
