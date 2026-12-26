# /// script
# requires-python = ">=3.11"
# dependencies = ["websockets==15.0.1"]
# ///

import asyncio
from contextlib import closing
import gzip
import hashlib
import json
from pathlib import Path
import secrets
import sqlite3
import subprocess
import tempfile
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from websockets.asyncio.client import connect
from websockets.exceptions import InvalidStatus

from fixture import GRASSLAND, GROVE, ROOT, SERVER, WORLD_FILE, environment, reduce_state, serve, write_world

NAMES = ("Alder", "Ash", "Birch", "Cedar", "Elm", "Fir", "Hazel", "Ivy", "Maple", "Oak", "Pine", "Rowan")
USERS = [{"email": f"{name}+test@example.test", "password": secrets.token_urlsafe(24)} for name in NAMES]


def api(url, route="session", data=None, cookie=None, expected=200):
    headers = {"Origin": url, "Content-Type": "application/json"}
    if cookie:
        headers["Cookie"] = cookie
    raw = None if data is None else json.dumps(data).encode()
    request = Request(f"{url}/api/{route}", raw, headers)
    try:
        response = urlopen(request, timeout=10)
    except HTTPError as error:
        response = error
    with response:
        result = json.load(response)
        assert response.status == expected, (route, response.status, result)
        issued = response.headers.get("Set-Cookie", "")
        if issued:
            assert issued.startswith("rekindlemud=")
            assert "HttpOnly" in issued and "SameSite=Strict" in issued
        return result, issued.partition(";")[0]


def register(url, index, **look):
    user = USERS[index]
    session, cookie = api(url, "register", user)
    assert session["email"] == user["email"].lower() and session["characters"] == [None] * 4
    avatar = {"name": NAMES[index], "cloak": index % 6, "skin": index % 5, "style": index % 3, **look}
    result, _ = api(url, "character", dict(avatar, slot=0), cookie)
    created, *empty = result["characters"]
    assert created["id"] > 0 and empty == [None] * 3
    assert all(created[key] == value for key, value in avatar.items())
    return cookie


async def enter(url, cookie, world=GRASSLAND, *, character=None, origin=True, expected=101, cached=None, qa_gains=None):
    if character is None and expected == 101:
        session, _ = api(url, cookie=cookie)
        character = session["characters"][0]["id"]
    params = {key: value for key, value in (("character", character), ("world", cached), ("qa_gains", qa_gains)) if value is not None}
    try:
        socket = await connect(
            url.replace("http", "ws") + "/ws" + ("?" + urlencode(params) if params else ""),
            origin=url if origin is True else origin,
            additional_headers={"Cookie": cookie}, proxy=None, max_queue=256, max_size=8 * 1024 * 1024,
        )
    except InvalidStatus as error:
        assert error.response.status_code == expected, (error.response.status_code, expected)
        return
    assert expected == 101
    raw = await asyncio.wait_for(socket.recv(), 5)
    first = json.loads(raw)
    if world is None:
        assert cached and first == {"type": "world", "cached": True}, first.get("type")
    else:
        assert first == {"type": "world", "world": world}, first.get("type")
        socket.world_hash = hashlib.sha256(raw.encode()).hexdigest()
    socket.game_state = None
    return socket


async def receive(socket, matches, timeout=8):
    async with asyncio.timeout(timeout):
        async for raw in socket:
            frame = json.loads(raw)
            assert frame["type"] != "world", "Duplicate world frame"
            if frame["type"] in ("state", "delta"):
                socket.last_update = frame
                socket.game_state = frame = reduce_state(socket.game_state, frame)
            if matches(frame):
                return frame
    raise AssertionError("Disconnected before expected event")


def position(state, actor_id=None):
    actor = next(a for a in state["actors"] if a["id"] == (actor_id or state["me"]))
    return actor["x"], actor["z"]


async def roster(socket):
    frame = await receive(socket, lambda f: len(f.get("actors", [])) == len(NAMES))
    actors = frame["actors"]
    assert {a["name"] for a in actors} == set(NAMES)
    assert len({a["id"] for a in actors}) == len(NAMES)
    assert frame["area"] == GRASSLAND["name"]
    return frame


def progress(state):
    me = next(actor for actor in state["actors"] if actor["id"] == state["me"])
    return (me["name"], me["skin"], me["style"], me["cloak"], position(state), state["stats"], state["skills"])


async def command(socket, text):
    await socket.send(json.dumps({"type": "command", "text": text}))


async def move(socket, x, z):
    await socket.send(json.dumps({"type": "move", "x": x, "z": z, "run": True}))


async def closed(socket, code):
    await asyncio.wait_for(socket.wait_closed(), 4)
    assert socket.close_code == code, (socket.close_code, code)


def check_invalid_files(folder):
    path = write_world(folder, dict(GROVE, spawn={"x": 9, "z": 6}))
    for invalid in (path, folder / "missing.json"):
        result = subprocess.run(
            [SERVER], cwd=ROOT, env=environment(folder, invalid),
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=5,
        )
        assert result.returncode != 0 and "Listening on" not in result.stdout, result.stdout
    print("Missing file and underwater spawn rejected before listening")


def check_asset(url, cookie, digest, world):
    assert api(url)[0]["world"] is None
    assert api(url, cookie=cookie)[0]["world"] == digest
    api(url, "maps/" + digest, expected=401)
    api(url, "maps/" + "0" * 64, cookie=cookie, expected=404)
    for accepts in ("gzip", "identity"):
        headers = {"Cookie": cookie, "Accept-Encoding": accepts}
        with urlopen(Request(f"{url}/api/maps/{digest}", headers=headers), timeout=5) as response:
            assert response.headers["Cache-Control"] == "private, max-age=31536000, immutable"
            assert response.headers["Vary"] == "Accept-Encoding"
            assert response.headers.get("Content-Encoding", "identity") == accepts
            data = response.read()
            raw = gzip.decompress(data) if accepts == "gzip" else data
            assert hashlib.sha256(raw).hexdigest() == digest
            assert json.loads(raw) == {"type": "world", "world": world}


def check_headers(url):
    with urlopen(url + "/healthz") as response:
        assert "Strict-Transport-Security" not in response.headers
    for path, status in [("/api/session", 200), ("/admin", 401), ("/missing", 404)]:
        try:
            response = urlopen(Request(url + path, headers={"X-Forwarded-Proto": "https"}))
        except HTTPError as error:
            response = error
        with response:
            assert response.status == status
            headers = response.headers
            assert headers["Strict-Transport-Security"] == "max-age=31536000"
            assert headers["X-Frame-Options"] == "DENY"
            assert headers["X-Content-Type-Options"] == "nosniff"
            assert headers["Referrer-Policy"] == "strict-origin-when-cross-origin"
            policy = headers["Content-Security-Policy"].split("; ")
            assert "default-src 'self'" in policy and "frame-ancestors 'none'" in policy
            assert not any("unsafe-" in directive for directive in policy)


async def check_maps(folder):
    check_invalid_files(folder)
    default = json.loads(WORLD_FILE.read_text())
    with serve(folder) as url:
        check_headers(url)
        token = register(url, 1)
        socket = await enter(url, token, default)
        check_asset(url, token, socket.world_hash, default)
        state = await receive(socket, lambda f: f["type"] == "state")
        assert state["area"] == default["name"]
        assert position(state) == (default["spawn"]["x"], default["spawn"]["z"])
    await closed(socket, 1001)

    path = write_world(folder, GROVE)
    with serve(folder, path) as url:
        token = register(url, 0)
        socket = await enter(url, token, GROVE)
        state = await receive(socket, lambda f: f["type"] == "state")
        assert state["area"] == GROVE["name"] and position(state) == (8, 6)
        obstacles = {(o["x"], o["z"]) for o in GROVE["objects"]}
        for x, z in [(-1, 0), (17, 0), (0, 13), (9, 6), *sorted(obstacles)]:
            await move(socket, x, z)
            await receive(socket, lambda f: f.get("kind") == "error")
        await move(socket, 13, 6)
        visited = []
        async with asyncio.timeout(10):
            while not visited or visited[-1] != (13, 6):
                state = await receive(socket, lambda f: f["type"] == "state")
                x, z = position(state)
                assert 0 <= x < 17 and 0 <= z < 13
                assert GROVE["terrain"][z][x] != "w" and (x, z) not in obstacles
                visited.append((x, z))
        assert any(z != 6 for x, z in visited), visited
        print("Default and custom maps loaded. Water, trees, rocks, bushes and walls block movement.")

        def resident(kind, name, x):
            tile = {"x": x, "z": 3, "w": 1, "h": 1}
            return {"kind": kind, "name": name, "count": 1, "area": tile, "range": tile}

        updated = dict(
            GROVE, spawn={"x": 4, "z": 3},
            objects=GROVE["objects"] + [{"kind": "rock", "x": 13, "z": 6}],
            spawns=[
                resident("deer", "Doe", 5),
                resident("villager", "Ada", 6),
                resident("villager", "Emil", 16),
            ],
        )
        write_world(folder, updated)
        digest = socket.world_hash
        old, socket = socket, await enter(url, token, None, cached=digest)
        await closed(old, 4009)
        assert position(await receive(socket, lambda f: f["type"] == "state")) == (13, 6)
        assert socket.last_update["type"] == "state"
    await closed(socket, 1001)

    with serve(folder, path) as url:
        socket = await enter(url, token, updated, cached=digest)
        assert socket.world_hash != digest
        check_asset(url, token, socket.world_hash, updated)
        state = await receive(socket, lambda f: f["type"] == "state")
        assert state["area"] == GROVE["name"] and position(state) == (4, 3)
        await command(socket, "look")
        line = await receive(socket, lambda f: f["type"] == "line")
        assert line["kind"] == "look" and line["text"] == "Nearby · Ada, Emil", line
        print("Edits applied only at restart. A blocked saved position fell back to the revised spawn.")
    await closed(socket, 1001)


async def shared_door(folder):
    center = {"x": 20, "z": 10}
    world = dict(GRASSLAND, objects=[dict(kind="lodge", **center)])
    with serve(folder, write_world(folder, world)) as url:
        first = await enter(url, register(url, 0), world)
        second = await enter(url, register(url, 1), world)

        async def door(socket, opened):
            await socket.send(json.dumps({"type": "door", **center, "open": opened, "run": True}))

        async def shared(opened):
            expected = [center] if opened else []
            return await asyncio.gather(*(
                receive(socket, lambda f: len(f.get("actors", [])) == 2 and f.get("doors", []) == expected)
                for socket in (first, second)
            ))

        async def at(socket, tile, actor=None):
            return await receive(socket, lambda f: f["type"] == "state" and position(f, actor) == tile)

        await shared(False)
        await move(second, 20, 15)
        await receive(second, lambda f: f.get("kind") == "error")
        await door(first, True)
        actor, observer = await shared(True)
        assert position(actor) == position(observer, actor["me"]) == (20, 16)

        await move(first, 19, 15)
        await receive(first, lambda f: f.get("kind") == "error")
        await move(first, 20, 14)
        await at(second, (20, 15), actor["me"])
        await at(second, (20, 14), actor["me"])
        await move(second, 20, 15)
        await at(first, (20, 15), observer["me"])
        await door(first, False)
        await receive(first, lambda f: f.get("kind") == "error" and "doorway" in f["text"])
        await move(second, 20, 16)
        assert (await at(first, (20, 16), observer["me"]))["doors"] == [center]

        await door(first, False)
        await shared(False)
        assert first.last_update["doors"] == second.last_update["doors"] == {"remove": [center]}
        await move(second, 20, 13)
        await receive(second, lambda f: f.get("kind") == "error")
        await door(second, True)
        await shared(True)
        await move(first, 20, 16)
        await at(second, (20, 15), actor["me"])
        exited = await receive(first, lambda f: f["type"] == "state" and not f["goal"] and position(f) != (20, 14))
        x, z = position(exited)
        assert position(exited, observer["me"]) == (20, 16)
        assert (x, z) != (20, 16) and 19 <= x <= 21 and 16 <= z <= 17, (x, z)
        print("Two players shared a door. Walls and closed doors blocked entry. Occupied steps allowed exit.")
    await asyncio.gather(closed(first, 1001), closed(second, 1001))


async def great_hall(folder):
    center = {"x": 20, "z": 14}
    axes = [{"x": 21, "z": 23}]
    world = dict(GRASSLAND, spawn={"x": 20, "z": 23}, objects=[dict(kind="greathall", **center)], axes=axes)
    path = write_world(folder, world)
    stairs = json.dumps({"type": "stairs", "run": True})
    open_door = json.dumps({"type": "door", **center, "open": True, "run": True})

    async def at(socket, x, z, floor=0):
        state = await receive(socket, lambda f: f.get("kind") == "error" or (
            f["type"] == "state" and position(f) == (x, z)
        ))
        assert state["type"] == "state", (x, z, floor, state)
        me = next(a for a in state["actors"] if a["id"] == state["me"])
        assert me.get("floor", 0) == floor, me
        return state

    with serve(folder, path) as url:
        tokens = [register(url, i) for i in range(2)]
        first, second = await asyncio.gather(*(enter(url, token, world) for token in tokens))
        await first.send(stairs)
        await receive(first, lambda f: f.get("kind") == "error")
        await first.send(open_door)
        await receive(first, lambda f: f.get("doors") == [center])
        await move(first, 17, 14)
        await receive(first, lambda f: f.get("kind") == "error")
        await move(first, 20, 14)
        await at(first, 20, 14)
        await first.send(json.dumps({"type": "move", "x": 20, "z": 15, "floor": 1, "run": True}))
        await receive(first, lambda f: f.get("kind") == "error")
        await first.send(stairs)
        for z in range(16, 11, -1):
            await at(first, 14, z)
        upper = await at(first, 14, 11, 1)
        assert upper["axes"] == [] and upper["doors"] == [center]
        assert first.last_update["axes"] == {"remove": axes}
        await move(first, 20, 14)
        await receive(first, lambda f: f.get("kind") == "error")
        await move(first, 20, 15)
        upstairs = await at(first, 20, 15, 1)
        await move(second, 20, 15)
        downstairs = await at(second, 20, 15)
        assert len(upstairs["actors"]) == len(downstairs["actors"]) == 1
        await command(second, "say From below")
        await command(second, "/global All floors")
        heard = await receive(first, lambda f: f.get("kind") in ("say", "global"))
        assert heard["kind"] == "global" and heard["text"] == "All floors"
        assert heard["speakerName"] == NAMES[1] and "speaker" not in heard

        await second.send(stairs)
        joined = await at(second, 14, 11, 1)
        assert {a["id"] for a in joined["actors"]} == {upstairs["me"], downstairs["me"]}
        assert all(a["floor"] == 1 for a in joined["actors"])
        await command(second, "say Now upstairs")
        nearby = await receive(first, lambda f: "Now upstairs" in f.get("text", ""))
        assert nearby["speaker"] == downstairs["me"]
        await second.send(stairs)
        await at(second, 14, 16)
        await move(second, 20, 15)
        await at(second, 20, 15)
    await asyncio.gather(closed(first, 1001), closed(second, 1001))

    with serve(folder, path) as url:
        first, second = await asyncio.gather(*(enter(url, token, world) for token in tokens))
        upper = await at(first, 20, 15, 1)
        lower = await at(second, 20, 15)
        assert not upper.get("doors") and not lower.get("doors")
        assert upper["axes"] == [] and lower["axes"] == axes
        await move(first, 20, 23)
        await receive(first, lambda f: f.get("kind") == "error")
        await second.send(open_door)
        await receive(first, lambda f: f.get("doors") == [center])
        assert first.last_update["doors"] == {"put": [center]}
        await move(first, 20, 23)
        await at(first, 14, 11, 1)
        await at(first, 14, 12)
        assert first.last_update["axes"] == {"put": axes}
        for z in range(13, 17):
            await at(first, 14, z)
        assert (await at(first, 20, 23))["axes"] == axes
        print("Great hall stairs, separate floors, same-tile saves and exit through the shared door passed.")
    await asyncio.gather(closed(first, 1001), closed(second, 1001))


async def player_visibility(folder):
    def villager(name, x, z):
        tile = dict(x=x, z=z, w=1, h=1)
        return dict(kind="villager", name=name, count=1, area=tile, range=tile)

    def names(state):
        return {a["name"] for a in state.get("actors", [])}

    async def at(socket, x, z):
        return await receive(socket, lambda f: f["type"] == "state" and position(f) == (x, z))

    west, shared, east = ({"x": x, "z": x} for x in (19, 28, 44))
    world = dict(GRASSLAND, terrain=["g" * 256] * 256, axes=[west, shared, east],
                 spawns=[villager("Nia", 5, 34), villager("Zoe", 45, 45)])
    path = write_world(folder, world)
    with serve(folder, path) as url:
        cookies = [register(url, i) for i in range(2)]
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
        moved = db.execute("UPDATE characters SET map=?, x=31, z=31 WHERE name=?", (world["name"], NAMES[1]))
        assert moved.rowcount == 1

    with serve(folder, path) as url:
        observer = await enter(url, cookies[0], world)
        start = await at(observer, 20, 20)
        assert names(start) == {NAMES[0], "Nia"} and start["axes"] == [west, shared]

        async def look(width, height, expected):
            await observer.send(json.dumps({"type": "viewport", "width": width, "height": height}))
            await command(observer, "look Nia")
            answer = await receive(observer, lambda f: f["type"] == "state" or f.get("kind") in ("look", "error"))
            assert answer.get("kind") == expected, answer

        await look(65535, 16384, "error")
        await move(observer, 19, 20)
        await at(observer, 19, 20)
        await look(1440, 900, "error")
        await look(1920, 1080, "look")
        await look(3840, 2160, "look")
        await look(1024, 640, "error")
        traveler = await enter(url, cookies[1], world)
        visible = await at(traveler, 31, 31)
        both = {NAMES[0], NAMES[1], "Nia"}
        assert names(visible) == both and visible["axes"] == [west, shared]
        await receive(observer, lambda f: names(f) == both)
        assert [a["name"] for a in observer.last_update["added"]] == [NAMES[1]]
        await move(traveler, 33, 33)
        await at(traveler, 32, 32)
        assert traveler.last_update["axes"] == {"remove": [west], "put": [east]}
        assert "removed" not in traveler.last_update
        crossed = await at(traveler, 33, 33)
        assert names(crossed) == {NAMES[1], "Zoe"}
        assert "axes" not in traveler.last_update
        assert [a["name"] for a in traveler.last_update["added"]] == ["Zoe"]
        await receive(observer, lambda f: names(f) == names(start))
        assert observer.last_update["removed"] == [visible["me"]]
        await move(traveler, 36, 33)
        await at(traveler, 35, 33)
        assert traveler.last_update.keys() == {"type", "base", "tick", "moves", "next_step"}
        assert traveler.last_update["next_step"] == {"x": 36, "z": 33, "step_ms": 200, "running": True}
        assert traveler.last_update["moves"] == [[visible["me"], 35, 33, 0, 1, 0, 200, True]]
        await at(traveler, 36, 33)
        assert traveler.last_update["goal"] is None
        assert traveler.last_update["next_step"] is None

        for verb, text in [("say", "Across the valley"), ("emote", "waves from afar")]:
            await command(traveler, f"{verb} {text}")
        await command(traveler, "/global Across the valley")
        line = await receive(observer, lambda f: f.get("kind") in ("say", "emote", "global") or f["type"] == "state")
        assert line["kind"] == "global" and line["text"] == "Across the valley", line
        assert line["speakerName"] == NAMES[1] and "speaker" not in line
        await command(observer, "who")
        online = await receive(observer, lambda f: "Online" in f.get("text", ""))
        assert all(name in online["text"] for name in NAMES[:2]), online

        old, traveler = traveler, await enter(url, cookies[1], world)
        await closed(old, 4009)
        fresh = await at(traveler, 36, 33)
        assert traveler.last_update["type"] == "state" and fresh["me"] == visible["me"]
        assert names(fresh) == names(crossed) and fresh["axes"] == [shared, east]
        await move(traveler, 31, 31)
        await at(traveler, 31, 31)
        returned = await receive(observer, lambda f: names(f) == both)
        assert sum(position(returned, visible["me"])) - sum(position(returned)) in (23, 24)
        assert [a["id"] for a in observer.last_update["added"]] == [visible["me"]]
        await move(traveler, 33, 33)
        await at(traveler, 33, 33)
        await receive(observer, lambda f: names(f) == names(start))
        await command(traveler, "recall")
        recalled = await receive(observer, lambda f: names(f) == both)
        assert position(recalled, visible["me"]) == (20, 20)
        assert names(await at(traveler, 20, 20)) == both
        await command(traveler, "say Back in sight")
        heard = await receive(observer, lambda f: f.get("text") == "Back in sight")
        assert heard["speaker"] == visible["me"]
        print("Local views shifted on diagonal movement, reconnect and recall. Distant movement stayed silent.")
    await asyncio.gather(closed(observer, 1001), closed(traveler, 1001))


async def qa_progression(folder):
    with serve(folder, write_world(folder, GRASSLAND)) as url:
        other = register(url, 0)
        account, _ = api(url, cookie=other)
        await enter(url, other, character=account["characters"][0]["id"], qa_gains=10, expected=403)
        _, cookie = api(url, "register", dict(USERS[1], email="qabot@example.test"))
        avatar = {"slot": 0, "name": "Qabot", "cloak": 3, "skin": 2, "style": 1}
        roster, _ = api(url, "character", avatar, cookie)
        character = roster["characters"][0]["id"]
        for value in (0, 11):
            await enter(url, cookie, character=character, qa_gains=value, expected=403)
        roster, _ = api(url, "character", dict(avatar, name="Other", slot=1), cookie)
        await enter(url, cookie, character=roster["characters"][1]["id"], qa_gains=10, expected=403)
        accelerated = await enter(url, cookie, qa_gains=10)
        await receive(accelerated, lambda f: f["type"] == "state")
        normal = await enter(url, cookie)
        await closed(accelerated, 4009)
        await receive(normal, lambda f: f["type"] == "state")
        await normal.close()


async def character_slots(folder):
    path = write_world(folder, GRASSLAND)
    create = {"name": "Alder", "cloak": 0, "skin": 0, "style": 0}
    with serve(folder, path) as url:
        session, cookie = api(url, "register", USERS[0])
        assert session["characters"] == [None] * 4 and session["world"] is None
        assert "character" not in session
        assert api(url)[0]["characters"] == [None] * 4
        other = register(url, 1)
        before, _ = api(url, cookie=other)
        stale, _ = api(url, "character", dict(create, slot=1, email=session["email"]), other, 409)
        assert stale["code"] == "slot_changed"
        assert api(url, cookie=other)[0] == before and api(url, cookie=cookie)[0] == session
        api(url, "character", create, cookie, 400)
        for slot in (-1, 4, "1"):
            api(url, "character", dict(create, slot=slot), cookie, 400)
        for value in (None, 0, -1, "bad"):
            await enter(url, cookie, character=value, expected=400)

        def add(slot, name):
            session, _ = api(url, "character", dict(create, slot=slot, name=name), cookie)
            return session["characters"][slot]

        fourth = add(3, "Róisín")
        assert api(url, cookie=cookie)[0]["characters"] == [None, None, None, fourth]
        occupied, _ = api(url, "character", dict(create, slot=3), cookie, 409)
        assert occupied["code"] == "slot_changed"
        api(url, "character", dict(create, slot=0, name="RÓISÍN"), cookie, 409)
        first = add(0, "Alder")
        second = add(1, "Birch")
        third = add(2, "Cedar")
        full = [first, second, third, fourth]
        assert len({c["id"] for c in full}) == 4
        assert api(url, cookie=cookie)[0]["characters"] == full
        assert all("inventory" not in c and "gear" in c for c in full)
        api(url, "character", dict(create, slot=2, name="Hazel"), cookie, 409)

        remove = {"slot": 0, "id": first["id"], "name": first["name"]}
        api(url, "character/delete", remove, expected=401)
        api(url, "character/delete", remove, other, 409)
        api(url, "leave", {"id": first["id"]}, other, 409)
        await enter(url, other, character=first["id"], expected=401)
        for change in ({"slot": 1}, {"id": second["id"]}, {"name": "alder"}):
            api(url, "character/delete", {**remove, **change}, cookie, 409)
        assert api(url, cookie=cookie)[0]["characters"] == full

        player = await enter(url, cookie, character=first["id"])
        await receive(player, lambda f: f["type"] == "state")
        api(url, "character/delete", remove, cookie, 409)
        await player.send(json.dumps({"type": "use", "item": "knife"}))
        await receive(player, lambda f: f.get("inventory") == {"axes": 1, "logs": 0})
        await player.send(json.dumps({"type": "use", "item": "boots:0"}))
        await receive(player, lambda f: f.get("inventory", {}).get("boots:0") == 1)
        await move(player, 22, 20)
        moved = await receive(player, lambda f: f["type"] == "state" and position(f) == (22, 20))
        replacement = await enter(url, cookie, None, character=fourth["id"], cached=player.world_hash)
        await closed(player, 4009)
        fresh = await receive(replacement, lambda f: f["type"] == "state")
        assert len(fresh["actors"]) == 1 and progress(fresh)[0] == "Róisín"
        assert fresh["me"] != moved["me"] and position(fresh) == (20, 20)
        assert fresh["inventory"] == {"axes": 1, "knife": 1, "logs": 0}
        api(url, "leave", {"id": first["id"]}, cookie)
        await move(replacement, 19, 20)
        await receive(replacement, lambda f: f["type"] == "state" and position(f) == (19, 20))

        resumed = await enter(url, cookie, character=first["id"])
        await closed(replacement, 4009)
        restored = await receive(resumed, lambda f: f["type"] == "state")
        assert progress(restored) == progress(moved) and restored["inventory"] == moved["inventory"]
        left, _ = api(url, "leave", {"id": first["id"]}, cookie)
        assert left["characters"][0]["gear"]["weapon"] == "knife"
        assert "boots" not in left["characters"][0]["gear"]["clothes"]
        deleted, _ = api(url, "character/delete", remove, cookie)
        assert deleted["characters"] == [None, second, third, fourth]
        await closed(resumed, 1000)

        recreated = add(0, "Alder")
        assert recreated["id"] != first["id"]
        stale, _ = api(url, "character/delete", remove, cookie, 409)
        assert stale["code"] == "slot_changed"
        await enter(url, cookie, character=first["id"], expected=401)
        deleted, _ = api(url, "character/delete", dict(slot=1, id=second["id"], name="Birch"), cookie)
        assert deleted["characters"] == [recreated, None, third, fourth]
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        saved = db.execute("SELECT name, name_key, slot, x, z FROM characters WHERE id=?", (fourth["id"],))
        assert saved.fetchone() == ("Róisín", "róisín", 3, 19, 20)
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
    with serve(folder, path) as url:
        logged_in, cookie = api(url, "login", USERS[0])
        assert logged_in["characters"] == deleted["characters"]
        for character, tile in ((fourth, (19, 20)), (recreated, (20, 20))):
            player = await enter(url, cookie, character=character["id"])
            current = await receive(player, lambda f: f["type"] == "state")
            assert progress(current)[0] == character["name"] and position(current) == tile
            assert current["inventory"] == fresh["inventory"]
            await player.close()
    print("Four slots kept separate saves across switches, deletion, name reuse and restart. Stale and foreign requests failed.")


async def multiplayer(folder):
    path = write_world(folder, GRASSLAND)
    with serve(folder, path) as url:
        for email in ("a@", "a@@b.test", "x..y@host.test", "x@-host.test", "x@y"):
            api(url, "register", dict(USERS[0], email=email), expected=400)
        cookies = []
        for first in range(0, len(NAMES), 4):
            batch = (asyncio.to_thread(register, url, i) for i in range(first, first + 4))
            cookies.extend(await asyncio.gather(*batch))
        api(url, "register", dict(USERS[0], email=USERS[0]["email"].upper()), expected=409)
        await enter(url, cookies[0], character=1, origin=None, expected=403)
        await enter(url, cookies[0], character=1, origin="https://elsewhere.test", expected=403)
        await enter(url, "rekindlemud=unknown", character=1, expected=401)
        sockets = await asyncio.gather(*(enter(url, cookie) for cookie in cookies))
        states = await asyncio.gather(*(roster(socket) for socket in sockets))
        assert len({(a["x"], a["z"]) for a in states[0]["actors"]}) == len(NAMES)
        for state in states:
            assert state["stats"] == {"str": 10, "int": 10, "dex": 10}
            assert not any(state["skills"].values())
        print("Twelve simultaneous arrivals, distinct positions, untrained characters")
        actor = sockets[0]
        await actor.send('{"type":"step","dx":1}')
        await receive(actor, lambda f: f.get("kind") == "error")
        await command(actor, "say Morning!")
        heard = await asyncio.gather(*(receive(s, lambda f: f.get("kind") == "say") for s in sockets))
        hero = states[0]["me"]
        assert all(line["text"] == "Morning!" and line["speaker"] == hero for line in heard)

        attempts = asyncio.gather(*(
            asyncio.to_thread(api, url, "login", dict(user, password="wrong password"), expected=401)
            for user in USERS[:4]
        ))
        await move(actor, 26, 20)
        arrived = await receive(actor, lambda f: f["type"] == "state" and not f["goal"] and position(f) == (26, 20))
        assert arrived["tick"] > states[0]["tick"]
        await receive(sockets[1], lambda f: f["type"] == "state" and position(f, hero) == (26, 20))
        await attempts
        for _ in range(6):
            old, sockets[0] = sockets[0], await enter(url, cookies[0])
            await closed(old, 4009)
            assert progress(await roster(sockets[0])) == progress(arrived)
        print("Shared chat, movement observed during sign-in attempts, six tab replacements")
        _, token = await asyncio.to_thread(api, url, "login", USERS[0])
        await closed(sockets[0], 4009)
        await enter(url, cookies[0], character=1, expected=401)
        cookies[0] = token
        sockets[0] = await enter(url, token)
        assert progress(await roster(sockets[0])) == progress(arrived)

    await asyncio.gather(*(closed(socket, 1001) for socket in sockets))
    with serve(folder, path) as url:
        sockets = await asyncio.gather(*(enter(url, cookie) for cookie in cookies))
        assert progress(await roster(sockets[0])) == progress(arrived)
        await asyncio.gather(*(asyncio.to_thread(api, url, "logout", {}, cookie) for cookie in cookies))
        await asyncio.gather(*(closed(socket, 4001) for socket in sockets))
        assert api(url)[0]["online"] == 0
        await enter(url, cookies[0], character=1, expected=401)
        print("Restart preserved appearance, skills and position. Logout revoked every session.")


if __name__ == "__main__":
    for scenario in (check_maps, shared_door, great_hall, player_visibility, qa_progression, character_slots, multiplayer):
        with tempfile.TemporaryDirectory() as temporary:
            asyncio.run(scenario(Path(temporary)))
