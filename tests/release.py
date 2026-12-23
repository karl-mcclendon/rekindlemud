# /// script
# requires-python = ">=3.11"
# dependencies = ["websockets==15.0.1"]
# ///

import asyncio
import base64
import hashlib
from contextlib import closing
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import fixture
from network import USERS, api, closed, enter, progress, receive


def get(url, path, status=200):
    try:
        response = urlopen(Request(url + path, headers={"X-Forwarded-Proto": "https"}), timeout=5)
    except HTTPError as error:
        response = error
    with response:
        assert response.status == status, (path, response.status)
        assert response.headers["Strict-Transport-Security"] == "max-age=31536000", path
        assert "frame-ancestors 'none'" in response.headers["Content-Security-Policy"], path
        assert response.headers["X-Frame-Options"] == "DENY", path
        assert response.headers["X-Content-Type-Options"] == "nosniff", path
        assert response.headers["Referrer-Policy"] == "strict-origin-when-cross-origin", path
        body = response.read()
        if path == "/goods.svg":
            style = re.search(rb"<style>(.*?)</style>", body, re.S)[1]
            digest = base64.b64encode(hashlib.sha256(style).digest()).decode()
            assert f"'sha256-{digest}'" in response.headers["Content-Security-Policy"]
        return body


def check_http(url, root):
    assert get(url, "/healthz") == b""
    page = get(url, "/").decode()
    assert "<title>RekindleMUD</title>" in page
    origin = os.environ.get("REKINDLEMUD_PUBLIC_ORIGIN", "").rstrip("/")
    assert f'property="og:url" content="{origin}/"' in page
    assert f'property="og:image" content="{origin}/north-bridge.jpg"' in page
    assert 'rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png"' in page
    assets = set(re.findall(r'(?:src|href)="(/[^"]+)"', page))
    for suffix in (".js", ".css"):
        assert any(path.startswith("/assets/") and path.endswith(suffix) for path in assets)
    assets.remove("/admin")
    get(url, "/admin", 401)
    get(url, "/api/audit", 401)
    for path in assets | {"/admin.js", "/admin.css", "/goods.svg", "/north-bridge.jpg"}:
        assert get(url, path) == (root / "dist" / path[1:]).read_bytes() != b"", path
    assert b"Tokio Contributors" in get(url, "/server-licenses.txt")
    for name in ("LICENSE", "NOTICE"):
        assert get(url, f"/{name}.txt") == (root / name).read_bytes() != b"", name
    for path in ("/world", "/editor/", "/editor/server.mjs", "/playtest", "/play.html",
                 "/data/world.json", "/saves/world.sqlite3", "/world.sqlite3"):
        get(url, path, 404)


async def check_release(root, folder):
    assert {p.name for p in root.iterdir()} == {"rekindlemud", "dist", "data", "LICENSE", "NOTICE"}
    assert {p.name for p in (root / "data").iterdir()} == {"world.json"}
    for path in root.rglob("*"):
        assert not path.is_symlink(), path
        assert path.stem not in {"editor", "playtest", "saves"} and path.name != "play.html", path
        assert not path.name.startswith("world.sqlite3"), path

    world = json.loads((root / "data/world.json").read_bytes())
    marker = folder / "request"
    env = fixture.environment(folder)
    env.update(REKINDLEMUD_REQUIRE_SAVE="1", REKINDLEMUD_SYNC_REQUEST=str(marker))
    binary = root / "rekindlemud"
    database = folder / "saves/world.sqlite3"

    def run(*args):
        return subprocess.run([binary, *args], cwd=root, env=env, capture_output=True, timeout=10)

    missing = run()
    assert missing.returncode != 0 and b"Missing save database" in missing.stderr, missing.stderr
    assert run("--migrate-save").returncode != 0
    assert not database.exists()
    run("--init-save").check_returncode()
    with closing(sqlite3.connect(database)) as db:
        version, = db.execute("PRAGMA user_version").fetchone()
        assert version > 0
        assert "state" not in {column[1] for column in db.execute("PRAGMA table_info(characters)")}

    snapshot = Path(__file__).resolve().parents[1] / "tools/snapshot.py"
    backup = folder / "snapshot.sqlite3"
    recovered = folder / "recovered"
    recovered.mkdir()
    with patch.multiple(fixture, ROOT=root, SERVER=binary), patch.dict("os.environ", env):
        with fixture.serve(folder) as url:
            check_http(url, root)
            assert not marker.exists()
            session, cookie = api(url, "register", USERS[0])
            assert cookie and session["characters"] == [None] * 4 and marker.is_file()
            marker.unlink()
            avatar = {"name": "Alder", "cloak": 1, "skin": 2, "style": 0}
            created, _ = api(url, "character", dict(avatar, slot=2), cookie)
            character = created["characters"][2]
            assert created["characters"] == [None, None, character, None] and marker.is_file()
            assert all(character[key] == value for key, value in avatar.items())
            socket = await enter(url, cookie, world, character=character["id"])
            state = await receive(socket, lambda f: f["type"] == "state")
            assert state["area"] == world["name"] and progress(state)[0] == avatar["name"]
        await closed(socket, 1001)

        assert run("--init-save").returncode != 0, "Initialization overwrote an existing save"
        run("--migrate-save").check_returncode()
        with fixture.serve(folder) as url:
            session, _ = api(url, cookie=cookie)
            assert session["characters"] == created["characters"]
            socket = await enter(url, cookie, world, character=character["id"])
            restored = await receive(socket, lambda f: f["type"] == "state")
            assert progress(restored) == progress(state)
            api(url, "leave", {"id": character["id"]}, cookie)
            await closed(socket, 1000)
            subprocess.run([sys.executable, snapshot, "backup", database.parent, backup], check=True)
            marker.unlink()
            deleted, _ = api(url, "character/delete", {"slot": 2, "id": character["id"], "name": avatar["name"]}, cookie)
            assert deleted["characters"] == [None] * 4 and marker.is_file()
        with fixture.serve(folder) as url:
            session, _ = api(url, cookie=cookie)
            assert session["characters"] == [None] * 4
        subprocess.run([sys.executable, snapshot, "restore", recovered / "saves", backup], check=True)
        with fixture.serve(recovered) as url:
            assert api(url, cookie=cookie)[0]["email"] is None
            session, _ = api(url, "login", USERS[0])
            assert session["characters"] == created["characters"]
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
        assert db.execute("SELECT 1 FROM character_appearance UNION ALL SELECT 1 FROM equipment").fetchone() is None
        db.execute(f"PRAGMA user_version={version + 1}")
    assert run("--migrate-save").returncode != 0
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("PRAGMA user_version").fetchone() == (version + 1,)
    print("Release assets, save guards, schema versioning, character creation, entry, deletion and restart passed.")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Usage: uv run tests/release.py <unpacked-release-dir>")
    with tempfile.TemporaryDirectory() as temporary:
        asyncio.run(check_release(Path(sys.argv[1]).resolve(), Path(temporary)))
