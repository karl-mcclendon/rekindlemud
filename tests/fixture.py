from contextlib import contextmanager
import json
import os
from pathlib import Path
import re
import subprocess
import time

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / "target/debug/rekindlemud"
WORLD_FILE = ROOT / "data/world.json"
GRASSLAND = {
    "version": 1,
    "name": "Grassland",
    "spawn": {"x": 20, "z": 20},
    "terrain": ["g" * 41] * 41,
    "objects": [],
}
GROVE = {
    "version": 1,
    "name": "Willow Grove",
    "spawn": {"x": 8, "z": 6},
    "terrain": [
        "ggggggggggggggggg",
        "ggggggggggggggggg",
        "ggggggggggggggggg",
        "gggggggppppppgggg",
        "gggggggpggggpgggg",
        "gggggggpswwwpgggg",
        "ggddddddgwwwpgggg",
        "gggggggdgswwpgggg",
        "gggggggddgggggggg",
        "ggggggggdddddgggg",
        "ggggggggggggggggg",
        "ggggggggggggggggg",
        "ggggggggggggggggg",
    ],
    "objects": [
        {"kind": "tree", "x": 6, "z": 4},
        {"kind": "bush", "x": 10, "z": 4},
        {"kind": "rock", "x": 5, "z": 8},
        {"kind": "wall", "x": 11, "z": 8},
    ],
}


TILE_FIELDS = {"doors", "axes", "stumps", "depleted", "drops", "campfires"}


def patch_tiles(entries, patch):
    assert isinstance(patch, dict) and patch and patch.keys() <= {"put", "remove"}, patch
    assert all(isinstance(items, list) and items for items in patch.values()), patch
    tiles = {(t["x"], t["z"]): t for t in entries}
    changed = set()
    for tile in patch.get("remove", []):
        key = tile["x"], tile["z"]
        assert tile.keys() == {"x", "z"} and key in tiles, patch
        del tiles[key]
        changed.add(key)
    for tile in patch.get("put", []):
        key = tile["x"], tile["z"]
        assert key not in changed and tiles.get(key) != tile, patch
        tiles[key] = tile
        changed.add(key)
    return list(tiles.values())


def reduce_state(state, frame):
    if state is None:
        assert frame["type"] == "state", frame
        assert 0 <= frame["vitals"]["hp"] <= frame["vitals"]["max_hp"]
        assert all("vitals" not in a for a in frame["actors"] if "kind" not in a)
        ids = {a["id"] for a in frame["actors"]}
        assert frame["me"] in ids and len(ids) == len(frame["actors"])
        for field in TILE_FIELDS:
            entries = frame.get(field, []) if field == "doors" else frame[field]
            assert isinstance(entries, list) and len(entries) == len({(t["x"], t["z"]) for t in entries})
        return frame

    assert frame["type"] == "delta" and state["tick"] == frame["base"] < frame["tick"], frame
    fields = frame.keys() - {"type", "tick", "base"}
    updates = {"added", "removed", "moves", "hands", "effects", "slain"}
    assert set(frame.get("slain", [])) <= set(frame.get("removed", [])), frame
    values = {
        "goal", "next_step", "inventory", "lots", "worn", "corpses",
        "stats", "skills", "training", "vitals", "stamina", "max_stamina", "coins", "grave", "activity", "hunting",
    }
    assert fields and fields <= updates | values | TILE_FIELDS, frame
    result = dict(state, tick=frame["tick"])
    for key in fields & TILE_FIELDS:
        result[key] = patch_tiles(state.get(key, []), frame[key])
    for key in fields & values:
        assert frame[key] != state.get(key, []), frame
        result[key] = frame[key]
    for key in fields & updates:
        assert frame[key], frame

    actors = {a["id"]: a for a in state["actors"]}
    changed = set()
    for actor in frame.get("added", []):
        assert "kind" in actor or "vitals" not in actor
        assert actor["id"] not in actors, frame
        actors[actor["id"]] = actor
        changed.add(actor["id"])
    for actor_id in frame.get("removed", []):
        assert actor_id not in changed, frame
        del actors[actor_id]
    for actor_id, x, z, floor, dx, dz, step_ms, running in frame.get("moves", []):
        assert actor_id not in changed and floor in (0, 1), frame
        assert type(step_ms) is int and step_ms >= 0 and type(running) is bool, frame
        changed.add(actor_id)
        old = actors[actor_id]
        previous = old["x"], old["z"], old.get("floor", 0), old["dx"], old["dz"]
        assert previous != (x, z, floor, dx, dz), frame
        actor = dict(old, x=x, z=z, dx=dx, dz=dz, step_ms=step_ms, running=running)
        if floor:
            actor["floor"] = floor
        else:
            actor.pop("floor", None)
        actors[actor_id] = actor
    changed.clear()
    for actor_id, axe, swing in frame.get("hands", []):
        assert actor_id not in changed and type(axe) is bool, frame
        assert swing is None or swing["hit"] in (1, 2, 3), frame
        changed.add(actor_id)
        old = actors[actor_id]
        assert (old.get("axe", False), old.get("swing")) != (axe, swing), frame
        actors[actor_id] = dict(old, axe=axe, swing=swing)
    changed.clear()
    for actor_id, gear, vitals, strike in frame.get("effects", []):
        assert actor_id not in changed and type(strike) is int and strike >= 0
        assert gear.get("weapon") in (None, "knife", "shears", "pickaxe", "spear", "sword")
        assert vitals is None or ("kind" in actors[actor_id] and 0 <= vitals["hp"] <= vitals["max_hp"])
        changed.add(actor_id)
        old = actors[actor_id]
        assert (old.get("gear", {}), old.get("vitals"), old.get("strike", 0)) != (gear, vitals, strike), frame
        actors[actor_id] = dict(old, gear=gear, vitals=vitals, strike=strike)
    for actor_id, axe, swing in frame.get("hands", []):
        if swing and not axe:
            tools = ("knife", "sword") if swing.get("skinning") else ("pickaxe", "shears")
            assert actors[actor_id]["gear"].get("weapon") in tools, frame
    assert state["me"] in actors
    return dict(result, actors=list(actors.values()))


def write_world(folder, world):
    path = folder / "test map.json"
    path.write_text(json.dumps(world))
    return path


def environment(folder, world_file=None):
    env = dict(os.environ, REKINDLEMUD_LISTEN="127.0.0.1:0", REKINDLEMUD_DATA=str(folder / "saves"))
    env.pop("REKINDLEMUD_WORLD", None)
    if world_file is not None:
        env["REKINDLEMUD_WORLD"] = str(world_file)
    return env


@contextmanager
def serve(folder, world_file=None):
    log = folder / "server.log"
    with log.open("w") as output:
        server = subprocess.Popen(
            [SERVER], cwd=ROOT, env=environment(folder, world_file),
            stdout=output, stderr=subprocess.STDOUT,
        )
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline and server.poll() is None:
                match = re.search(r"Listening on (http://127\.0\.0\.1:\d+)", log.read_text())
                if match:
                    yield match[1]
                    break
                time.sleep(0.05)
            else:
                raise RuntimeError(log.read_text() or "Server did not start")
        finally:
            if server.poll() is None:
                server.terminate()
                try:
                    server.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    server.kill()
                    server.wait()
                    raise
        assert server.returncode == 0, log.read_text()
