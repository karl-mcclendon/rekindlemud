# /// script
# requires-python = ">=3.11"
# dependencies = ["websockets==15.0.1"]
# ///

import asyncio
from contextlib import closing
import json
import os
from pathlib import Path
import re
import sqlite3
import subprocess
import sys
import tempfile
import time
from unittest import TestCase
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from fixture import ROOT, GRASSLAND, serve, write_world
from network import USERS, api, closed, enter, receive, register

sys.path.insert(0, str(ROOT / "tools"))
from roles import submit


def login(url, index):
    return api(url, "login", USERS[index])


def create(url, cookie, slot, name, expected=200):
    return api(url, "character", dict(slot=slot, name=name, skin=0, cloak=1, style=0), cookie, expected)[0]


async def edit(client, target, field, value, expected="changed"):
    await client.send(json.dumps(dict(type="set", target=target, field=field, value=value)))
    return await receive(client, lambda f: expected in f.get("text", ""))


async def check(folder, path):
    fails = TestCase().assertRaises
    database = folder / "saves/world.sqlite3"
    world = write_world(folder, GRASSLAND)
    with serve(folder, world) as url:
        user = register(url, 0)
        first = api(url, cookie=user)[0]
        account = first["accountId"]
        assert re.fullmatch(r"[0-9A-Z]{4}(-[0-9A-Z]{4}){2}", account)
        assert first["role"] == "player"
        create(url, user, 4, "Aldric", 400)
        for i, name in enumerate(["Sorrel", "Hugh", "Cole"], 1):
            regular = create(url, user, i, name)["characters"]
        api(url, "audit", cookie=user, expected=403)
        api(url, "audit", expected=401)
        with fails(HTTPError) as denied:
            urlopen(Request(url + "/admin", headers={"Cookie": user}))
        assert denied.exception.code == 403

        def change(role, run, confirm=""):
            return submit(path, account, role, confirm, "111", str(run))

        with fails(RuntimeError):
            submit(path, account, "admin", "", "111", "999", issued=time.time() - 60)
        with fails(RuntimeError):
            submit(path, "0000-0000-0001" if account != "0000-0000-0001" else "0000-0000-0002",
                   "admin", "", "111", "998")
        assert api(url, cookie=user)[0]["role"] == "player"
        other = register(url, 1)
        player = await enter(url, other)
        player_id = int((await receive(player, lambda f: "me" in f))["me"][1:])
        await edit(player, player_id, "Strength", 100, "GM character required")
        initial = await enter(url, user)
        assert change("gm", 1) == "OK Committed"
        await closed(initial, 4001)
        assert api(url, cookie=user)[0]["email"] is None
        gm, cookie = login(url, 0)
        assert gm["characters"] == regular + [None] and gm["role"] == "gm"
        assert change("gm", 1) == "OK Already committed"
        api(url, "audit", cookie=cookie, expected=403)
        ordinary = await enter(url, cookie)
        await edit(ordinary, player_id, "Strength", 100, "GM character required")
        gm_id = create(url, cookie, 4, "Aldric Reed")["characters"][4]["id"]
        staff = await enter(url, cookie, character=gm_id)
        await closed(ordinary, 4009)
        await staff.send('{"type":"targets"}')
        targets = (await receive(staff, lambda f: "targets" in f))["targets"]
        assert {"id": gm_id, "name": "[GM] Aldric Reed"} in targets
        await edit(staff, regular[0]["id"], "Mining", 90, "offline")
        for field, value in [("Mining", 9.99), ("Fishing", 1), ("Strength", 0), ("Dexterity", 101), ("Mining", -1)]:
            await edit(staff, gm_id, field, value, "valid")
        await edit(staff, player_id, "Mining", 80.5, "80.5")
        line = await receive(player, lambda f: "changed your Mining" in f.get("text", ""))
        assert line["text"] == "[GM] Aldric Reed changed your Mining from 0.0 to 80.5."
        assert player.game_state["stats"]["str"] == 10
        for level in (40, 100, 1):
            for field in ("Strength", "Dexterity", "Intelligence"):
                await edit(staff, gm_id, field, level)
            assert set(staff.game_state["stats"].values()) == {level}
            assert staff.game_state["vitals"]["max_hp"] == staff.game_state["max_stamina"] == 60 + 4 * level
        assert staff.game_state["vitals"]["hp"] == 64
        change("admin", 2)
        await closed(staff, 4001)
        admin, cookie = login(url, 0)
        assert admin["characters"][4]["id"] == gm_id
        with urlopen(Request(url + "/admin", headers={"Cookie": cookie})) as page:
            assert b"Audit history" in page.read()
        events = api(url, "audit?search=Aldric&action=Set%20Mining", cookie=cookie)[0]["events"]
        assert len(events) == 1 and events[0]["result"] == "80.5"
        assert "Ash" in events[0]["target"] and account in events[0]["actor"]
        with fails(RuntimeError):
            change("player", 3)
        assert api(url, cookie=cookie)[0]["role"] == "admin"
        change("gm", 4)
        api(url, "audit", cookie=cookie, expected=401)
        gm, cookie = login(url, 0)
        assert gm["characters"][4]["id"] == gm_id
        staff = await enter(url, cookie, character=gm_id)
        await edit(staff, gm_id, "Strength", 30)
        change("player", 5, account)
        await closed(staff, 4001)
        plain, cookie = login(url, 0)
        assert plain["characters"] == regular and plain["role"] == "player"
        assert plain["accountId"] == account
        await enter(url, cookie, character=gm_id, expected=401)
        await player.send('{"type":"command","text":"who"}')
        await receive(player, lambda f: "Online (1)" in f.get("text", ""))
        await player.close()
        change("admin", 6)
        admin, cookie = login(url, 0)
        new_id = create(url, cookie, 4, "Aldric Reed")["characters"][4]["id"]
        assert new_id != gm_id
        assert change("player", 5, account) == "OK Already committed"
        assert api(url, cookie=cookie)[0]["characters"][4]["id"] == new_id
    with fails(OSError):
        change("player", 7, account)
    with closing(sqlite3.connect(database)) as db:
        assert db.execute("SELECT count(*) FROM characters WHERE id=?", (gm_id,)).fetchone() == (0,)
        assert db.execute("SELECT tenths FROM character_skills WHERE character_id=? AND skill='Mining'", (player_id,)).fetchone() == (805,)
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []
    with serve(folder, world) as url:
        restored = api(url, cookie=cookie)[0]
        assert restored["role"] == "admin" and restored["characters"][4]["id"] == new_id
        events = api(url, "audit", cookie=cookie)[0]["events"]
        assert len(events) == 17, events
        assert events[0]["run"] == "6" and events[2]["action"] == "Delete GM"
        assert len(api(url, "audit?before=" + str(events[2]["id"]), cookie=cookie)[0]["events"]) == 14
        staff = await enter(url, cookie, character=new_id)
        for value in range(1, 36):
            await edit(staff, new_id, "Dexterity", value)
        await staff.close()
        first = api(url, "audit", cookie=cookie)[0]
        assert len(first["events"]) == 50 and first["more"]
        last = first["events"][-1]["id"]
        second = api(url, f"audit?before={last}", cookie=cookie)[0]
        assert len(second["events"]) == 2 and not second["more"]
        assert second["events"][0]["id"] < last and second["events"][-1]["run"] == "1"
        assert not api(url, "audit?date=2000-01-01", cookie=cookie)[0]["events"]
        tool = [sys.executable, str(ROOT / "tools/roles.py"), account]
        subprocess.run([*tool, "gm"], check=True)
        subprocess.run([*tool, "admin"], check=True)
        _, cookie = login(url, 0)
        recent = api(url, "audit", cookie=cookie)[0]["events"][:2]
        assert [event["result"] for event in recent] == ["admin", "gm"]
        assert all(event["actor"] == f"Local UID {os.getuid()}" for event in recent)
        assert recent[0]["run"] != recent[1]["run"]
        subprocess.run([*tool, "player", "--confirm", account], check=True)
        assert login(url, 0)[0]["role"] == "player"
        print("Staff changes, concurrent play, GM edits, audit, demotion, replay protection and restart passed")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory(dir="/tmp") as directory:
        path = Path(directory) / "control"
        with patch.dict(os.environ, REKINDLEMUD_STAFF_SOCKET=str(path)):
            asyncio.run(check(Path(directory), path))
