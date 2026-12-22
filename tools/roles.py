import json
from pathlib import Path
import socket
import sys
import time


def submit(path, account, role, confirm, actor, run, *, issued=None):
    request = dict(account=account, role=role, confirm=confirm, actor=actor, run=run)
    with socket.socket(socket.AF_UNIX) as connection:
        connection.settimeout(10)
        connection.connect(str(path))
        if issued is not None:
            if path.stat().st_ctime > issued:
                raise RuntimeError("Game restarted after dispatch. No change submitted.")
            if time.time() > issued + 30:
                raise RuntimeError("Staff request expired. No change submitted.")
        connection.sendall(json.dumps(request).encode() + b"\n")
        with connection.makefile("r") as stream:
            response = stream.readline(512)
    if not response.startswith("OK "):
        raise RuntimeError(response.strip() or "No confirmation. Check the audit history before retrying.")
    return response.strip()


if __name__ == "__main__":
    import argparse
    import os
    import uuid

    parser = argparse.ArgumentParser(description="Change a local RekindleMUD account role.")
    parser.add_argument("account")
    parser.add_argument("role", choices=("gm", "admin", "player"))
    parser.add_argument("--confirm", default="", help="Repeat the account ID to remove the GM character.")
    args = parser.parse_args()
    path = os.environ.get("REKINDLEMUD_STAFF_SOCKET")
    if not path:
        parser.error("Set REKINDLEMUD_STAFF_SOCKET to the running server's private socket.")
    run = uuid.uuid4().hex
    try:
        print(submit(Path(path), args.account, args.role, args.confirm or "none", "local", run))
    except (RuntimeError, OSError) as error:
        sys.exit(f"{error} (request {run})")
