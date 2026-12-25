# /// script
# requires-python = ">=3.11"
# dependencies = ["websockets==15.0.1"]
# ///

import asyncio
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import tempfile

from fixture import GRASSLAND, ROOT, serve, write_world
from network import api, closed, enter, move, position, receive, register

RECIPES = {r["output"]: r for r in json.loads((ROOT / "data/crafting.json").read_text())["recipes"]}
AXE = {"x": 20, "z": 19}
STARTING_PACK = {"axes": 1, "knife": 1, "logs": 0}
STARTER = {"cloak": 0, "shirt": 0, "pants": 0, "boots": 0}


def resident(kind, x, z, name=None):
    area = {"x": x, "z": z, "w": 1, "h": 1}
    return {"kind": kind, "name": name or kind.title(), "area": area, "range": area, "count": 1}


def actor(state, target=None):
    return next(a for a in state["actors"] if a["id"] == (target or state["me"]))


async def action(socket, verb, **args):
    await socket.send(json.dumps({"type": verb, **args}))


async def until(socket, ready=None):
    frame = await receive(socket, lambda f: f.get("kind") == "error" or f["type"] == "state" and (not ready or ready(f)))
    assert frame["type"] == "state", frame
    return frame


async def rejected(socket, verb, **args):
    before = socket.game_state
    await action(socket, verb, **args)
    error = await receive(socket, lambda f: f.get("kind") == "error", timeout=3)
    for key in ("inventory", "coins"):
        assert socket.game_state[key] == before[key], (verb, args)
    return error["text"]


async def exchange(socket, verb, changes, **args):
    before = socket.game_state["inventory"]
    expected = dict(before)
    for item, amount in changes.items():
        expected[item] = before.get(item, 0) + amount
        if not expected[item] and item not in ("axes", "logs"):
            del expected[item]
    await action(socket, verb, **args)
    state = await until(socket, lambda f: f["inventory"] != before)
    assert state["inventory"] == expected, (verb, args, expected, state["inventory"])
    return state


async def harvest(socket, verb, item, minimum, **args):
    start = socket.game_state["inventory"].get(item, 0)
    for _ in range(60):
        before = socket.game_state
        await action(socket, verb, **args)
        active = await until(socket, lambda f: actor(f).get("swing"))
        activity = active["activity"]
        assert activity["label"] == {"logs": "Chopping wood", "ore": "Mining", "hide": "Skinning"}[item]
        assert activity["start"] == active["tick"]
        state = await until(socket, lambda f: not actor(f).get("swing"))
        assert state["activity"] is None and state["tick"] == activity["end"]
        assert state["goal"] is None
        gained = state["inventory"].get(item, 0) - before["inventory"].get(item, 0)
        assert 0 <= gained <= 2
        if not gained:
            assert state["inventory"] == before["inventory"]
            skill = {"logs": "Lumberjacking", "ore": "Mining", "hide": "Skinning"}[item]
            old = before["skills"][skill]
            allowed = (old, round(old + 0.1, 1)) if old < 20 else (old,)
            assert state["skills"][skill] in allowed
        if state["inventory"].get(item, 0) >= start + minimum:
            return state
    raise AssertionError((verb, args))


async def craft(socket, *items):
    for item in items:
        recipe = RECIPES[item]
        previous = socket.game_state["skills"].get(recipe["skill"], 0)
        changes = {key: -n for key, n in recipe["inputs"].items()}
        changes[item] = recipe["count"]
        materials = {
            socket.game_state["lots"][key][0]["key"]: n
            for key, n in recipe["inputs"].items() if key in ("hide", "leather", "hardened_leather")
        }
        state = await exchange(socket, "craft", changes, item=item, materials=materials)
        assert state["skills"][recipe["skill"]] == previous >= recipe["ceiling"], item
        assert not state.get("activity")


async def workshop(folder):
    objects = [
        ("tree", 19, 20), ("aspen", 18, 20), ("wheat", 19, 18),
        ("fir", 17, 20), ("tree", 16, 20), ("mill", 19, 17), ("oven", 18, 18),
        ("loom", 21, 18), ("tannery", 22, 20), ("sawbench", 18, 22),
        ("hearth", 20, 22), ("anvil", 22, 22), ("leatherbench", 24, 20),
    ]
    terrain = GRASSLAND["terrain"].copy()
    for z in (19, 21):
        terrain[z] = "g" * 22 + "m" + "g" * 18
    world = dict(GRASSLAND, terrain=terrain, objects=[dict(kind=k, x=x, z=z) for k, x, z in objects],
                 spawns=[resident("deer", 21, 19), resident("deer", 21, 21), resident("sheep", 19, 21), resident("villager", 18, 19, "Cal the Trader")])
    path = write_world(folder, world)
    with serve(folder, path) as url:
        token = register(url, 0)
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
        skills = {skill: max(r["ceiling"] for r in RECIPES.values() if r["skill"] == skill)
                  for skill in {r["skill"] for r in RECIPES.values()}}
        db.executemany("INSERT INTO character_skills SELECT id,?,? FROM characters",
                       [(skill, rank * 10) for skill, rank in skills.items()])
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        await until(player)

        async def walk(x, z):
            if position(player.game_state) != (x, z):
                await move(player, x, z)
                await until(player, lambda f: position(f) == (x, z))

        await rejected(player, "craft", item="sword")
        await rejected(player, "craft", item="invented")
        await rejected(player, "craft", item="bread", count=999)
        await rejected(player, "gather", x=-1, z=-1)
        await rejected(player, "chop", x=19, z=20, run=True)
        await rejected(player, "recover")
        await exchange(player, "use", {"axes": -1}, item="axes")
        await harvest(player, "chop", "logs", 3, x=17, z=20, run=True)
        trader = next(a["id"] for a in player.game_state["actors"] if a["name"] == "Cal the Trader")
        await exchange(player, "trade", {"logs": -3}, id=trader, item="logs", count=3, buy=False)
        await exchange(player, "trade", {"pickaxe": 1}, id=trader, item="pickaxe", count=1, buy=True)
        for x in (16, 19, 18):
            await harvest(player, "chop", "logs", 3, x=x, z=20, run=True)
        bark = player.game_state["inventory"]["bark"]
        assert 4 <= bark <= 12
        await action(player, "craft", item="spear")
        active = await until(player, lambda f: f.get("activity"))
        assert active["activity"]["start"] <= active["tick"] < active["activity"]["end"]
        await action(player, "stop")
        stopped = await until(player, lambda f: not f.get("activity"))
        assert stopped["inventory"] == active["inventory"] == {"axes": 0, "knife": 1, "logs": 9, "bark": bark, "pickaxe": 1}
        await craft(player, "spear")
        state = await exchange(player, "use", {"spear": -1, "axes": 1}, item="spear")
        assert actor(state)["gear"]["weapon"] == "spear" and not actor(state).get("axe")
        prey = [a["id"] for a in state["actors"] if a.get("kind") == "deer"]
        assert len(prey) == 2
        for index, target in enumerate(prey):
            before = player.game_state["inventory"]
            await action(player, "attack", id=target)
            state = await until(player, lambda f: any(body["animal"] == target for body in f["corpses"]))
            assert state["inventory"] == before
            assert actor(state)["strike"] and not state["hunting"]
            assert target in player.last_update["slain"]
            assert all(a["id"] != target for a in state["actors"])
            assert all(0 <= state["skills"][skill] <= (index + 1) * 0.2 for skill in ("Melee", "Tactics"))
            assert "Hunting" not in state["skills"]
            if index == 0:
                assert state["skills"]["Skinning"] == 0
            else:
                assert state["stamina"] < state["max_stamina"]
                fed = await exchange(player, "use", {"cooked": -1}, item="cooked")
                assert fed["stamina"] == fed["max_stamina"]
                await rejected(player, "use", item="cooked")
            await rejected(player, "attack", id=target)
            body, = state["corpses"]
            await rejected(player, "skin", id=body["id"])
            blade = ("knife", "axes")[index]
            await exchange(player, "use", {blade: -1, "spear": 1}, item=blade)
            state = await harvest(player, "skin", "hide", 1, id=body["id"])
            assert body not in state["corpses"]
            assert state["inventory"]["meat"] == 2
            await exchange(player, "use", {"spear": -1, blade: 1}, item="spear")
            if index == 0:
                await walk(19, 22)
                await craft(player, "campfire", "cooked")
        assert player.game_state["inventory"]["campfire"] == 1
        await move(player, 20, 17)
        await until(player, lambda f: position(f) == (20, 17))
        await rejected(player, "place", item="campfire", x=20, z=15)
        fire = {"x": 20, "z": 16}
        state = await exchange(player, "place", {"campfire": -1}, item="campfire", **fire)
        assert state["campfires"] == [fire]
        assert player.last_update["campfires"] == {"put": [fire]}
        await exchange(player, "craft", {"meat": -2, "cooked": 2}, item="cooked", at=fire)
        await rejected(player, "gather", x=22, z=19)
        await exchange(player, "use", {"pickaxe": -1, "spear": 1}, item="pickaxe")
        for z in (19, 21):
            state = await harvest(player, "gather", "ore", 6, x=22, z=z)
            assert {"x": 22, "z": z} not in state["depleted"]
        sheep = next(a["id"] for a in state["actors"] if a.get("kind") == "sheep")
        await rejected(player, "gather", x=19, z=21)
        await rejected(player, "shear", id=sheep)
        await exchange(player, "trade", {"cooked": -2}, id=trader, item="cooked", count=2, buy=False)
        await exchange(player, "trade", {"shears": 1}, id=trader, item="shears", count=1, buy=True)
        await rejected(player, "shear", id=sheep)
        await exchange(player, "use", {"shears": -1, "pickaxe": 1}, item="shears")
        state = await exchange(player, "shear", {"wool": 2}, id=sheep)
        assert actor(state, sheep)["vitals"]["shorn"]
        assert not state["depleted"]
        await rejected(player, "shear", id=sheep)
        await exchange(player, "use", {"spear": -1, "shears": 1}, item="spear")
        await exchange(player, "gather", {"wheat": 2}, x=19, z=18)
        assert player.last_update["depleted"] == {"put": [{"x": 19, "z": 18}]}
        await rejected(player, "gather", x=19, z=18)
        await walk(18, 17)
        await craft(player, "flour", "bread")
        await walk(20, 18)
        await craft(player, "yarn", "yarn", "thread", "cloth", "bandage")
        await walk(21, 20)
        await craft(player, "leather", "hardened_leather")
        leather = player.game_state["lots"]["leather"][0]["key"]
        hardened = player.game_state["lots"]["hardened_leather"][0]["key"]
        await rejected(player, "craft", item="straps", materials={leather: 1})
        await rejected(player, "craft", item="hardened_helm", materials={hardened: 1})
        await walk(23, 20)
        await rejected(player, "craft", item="straps", materials={hardened: 1})
        await rejected(player, "craft", item="hardened_helm", materials={leather: 1})
        await craft(player, "straps", "hardened_helm")
        await rejected(player, "craft", item="boards")
        await walk(19, 22)
        await craft(player, "boards", "boards", "handle", "shield", "handle")
        await craft(player, "charcoal", "charcoal", "charcoal")
        await walk(21, 22)
        await craft(player, "ingot", "ingot", "ingot", "ingot", "ingot", "ingot", "shears")
        await craft(player, "pickaxe", "axes", "knife", "sword")
        witness = await enter(url, register(url, 1), world)
        nearby = await until(witness)
        assert nearby["campfires"] == [fire]
        assert actor(nearby, player.game_state["me"])["gear"]["weapon"] == "spear"
        await exchange(player, "use", {"sword": -1, "spear": 1}, item="sword")
        for item in ("hardened_helm", "shield"):
            state = await exchange(player, "use", {item: -1}, item=item)
        assert actor(state)["gear"] == {"weapon": "sword", "armor": {"head": "hardened_helm"}, "shield": True, "clothes": STARTER}
        nearby = await until(witness, lambda f: actor(f, state["me"])["gear"] == actor(state)["gear"])
        assert nearby["inventory"] == STARTING_PACK
        assert not any(nearby["skills"].values())
        assert {"x": 22, "z": 19} not in nearby["depleted"]
        print("Gathered resources, hunted, interrupted a craft and equipped a hardened helm made at a separate bench.")
    await asyncio.gather(closed(player, 1001), closed(witness, 1001))
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        restored = await until(player)
        assert not restored["campfires"]
        for key in ("skills", "stats", "inventory", "worn"):
            assert restored[key] == state[key], key
        assert actor(restored)["gear"] == actor(state)["gear"]
        assert position(restored) == position(state)
        print("Restart preserved crafted equipment, backpack, skills, attributes and position.")
    await closed(player, 1001)


async def armor(folder):
    world = dict(GRASSLAND, objects=[{"kind": "leatherbench", "x": 21, "z": 20}])
    path = write_world(folder, world)
    with serve(folder, path) as url:
        token = register(url, 0, boots=7)

    def leather(species, durability, count, quality, hardened=False):
        item = "hardened_leather" if hardened else "leather"
        units = durability * 2500 * 2500
        material = dict(species=species, original=30, units=units, hardened=hardened, quality_thirds=3 * quality)
        return dict(key=f"{item}#{species}-30-{units}-{int(hardened)}-{3 * quality}", count=count, material=material)

    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
        character_id, = db.execute("UPDATE characters SET str=20 RETURNING id").fetchone()
        db.execute("INSERT INTO character_skills VALUES (?, 'Leatherworking', 900)", (character_id,))
        plain = [leather("deer", 24, 2, 40), leather("deer", 36, 13, 65), leather("bear", 36, 1, 65)]
        db.executemany("INSERT INTO inventory(character_id,item,quantity,lots) VALUES (?,?,?,?)", [
            (character_id, "leather", 16, json.dumps(plain)),
            (character_id, "hardened_leather", 2, json.dumps([leather("deer", 46, 2, 65, True)])),
            (character_id, "thread", 16, "[]"),
            (character_id, "straps", 6, "[]"),
        ])
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        start = await until(player)
        common, fine, bear = (lot["key"] for lot in start["lots"]["leather"])
        await rejected(player, "craft", item="leather_cuirass", materials={common: 3})
        await rejected(player, "craft", item="leather_cuirass", materials={common: 2, bear: 1})
        made = await exchange(player, "craft", {"leather": -3, "thread": -2, "leather_cuirass": 1},
                              item="leather_cuirass", materials={common: 2, fine: 1})
        assert made["lots"]["leather_cuirass"][0]["material"]["quality_thirds"] == 145
        assert made["lots"]["leather_cuirass"][0]["condition"] == {"current": 28, "max": 28}
        kit = {
            "torso": "leather_cuirass", "head": "leather_helm", "neck": "leather_gorget",
            "shoulders": "leather_spaulders", "forearms": "leather_bracers", "hands": "leather_gloves",
            "thighs": "leather_cuisses", "shins": "leather_greaves", "feet": "leather_boots",
        }
        for slot, item in kit.items():
            if slot != "torso":
                await craft(player, item)
            changes = {item: -1}
            if slot == "feet":
                changes["boots:7"] = 1
            state = await exchange(player, "use", changes, item=item)
        assert actor(state)["gear"]["armor"] == kit
        assert actor(state)["gear"]["clothes"] == {"cloak": 0, "shirt": 0, "pants": 0}
        assert state["lots"]["leather"] == [start["lots"]["leather"][2]]
        await craft(player, "hardened_boots")
        message = await rejected(player, "use", item="hardened_boots")
        assert "21 total Strength" in message
        assert player.game_state["worn"] == state["worn"]
    await closed(player, 1001)
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        restored = await until(player)
        assert restored["worn"] == state["worn"]
        assert actor(restored)["gear"]["armor"] == kit
        swapped = await exchange(player, "use", {"boots:7": -1, "leather_boots": 1}, item="boots:7")
        assert actor(swapped)["gear"]["clothes"]["boots"] == 7
        assert "feet" not in actor(swapped)["gear"]["armor"]
        assert swapped["lots"]["leather_boots"] == [state["worn"]["armor"]["feet"]]
        await exchange(player, "use", {"leather_gloves": 1}, item="leather_gloves")
        upgraded = await exchange(player, "use", {"hardened_boots": -1, "boots:7": 1}, item="hardened_boots")
        assert actor(upgraded)["gear"]["armor"]["feet"] == "hardened_boots"
        print("Mixed-grade crafting, nine worn pieces, strength limits and dyed boots survived a restart.")
    await closed(player, 1001)


async def trade(folder):
    world = dict(GRASSLAND, axes=[AXE], arrival={"x": 20, "z": 20, "w": 2, "h": 1},
                 objects=[{"kind": "wheat", "x": 21, "z": 19}, {"kind": "mill", "x": 21, "z": 21}])
    path = write_world(folder, world)
    with serve(folder, path) as url:
        tokens = [register(url, i) for i in range(2)]
        players = [await enter(url, token, world) for token in tokens]
        await asyncio.gather(*(until(s, lambda f: len(f["actors"]) == 2) for s in players))
        await asyncio.gather(*(action(s, "gather", x=21, z=19) for s in players))
        await asyncio.gather(*(receive(s, lambda f: f.get("depleted")) for s in players))
        buyer, farmer = sorted(players, key=lambda s: s.game_state["inventory"].get("wheat", 0))
        assert farmer.game_state["inventory"]["wheat"] == 2 and "wheat" not in buyer.game_state["inventory"]
        await action(farmer, "craft", item="flour")
        await until(farmer, lambda f: f.get("activity"))
        await exchange(farmer, "give", {"wheat": -2}, item="wheat", count=2, to=buyer.game_state["me"])
        await receive(buyer, lambda f: f["type"] == "state" and f["inventory"].get("wheat") == 2)
        await receive(farmer, lambda f: f["type"] == "state" and not f.get("activity"))
        assert "flour" not in farmer.game_state["inventory"]
        await asyncio.gather(*(action(s, "pickup", **AXE, run=True, equip=False) for s in players))
        await asyncio.gather(*(receive(s, lambda f: f.get("axes") == []) for s in players))
        other, owner = sorted(players, key=lambda s: s.game_state["inventory"]["axes"])
        assert owner.game_state["inventory"]["axes"] == 2 and other.game_state["inventory"]["axes"] == 1
        me, peer = owner.game_state["me"], other.game_state["me"]
        await rejected(owner, "attack", id=peer)
        await rejected(owner, "give", to=me, item="axes", count=1)
        await rejected(owner, "give", to=peer, item="axes", count=3)
        await rejected(owner, "give", to=peer, item="axes", count=0)
        await move(other, 25, 20)
        await receive(other, lambda f: f["type"] == "state" and position(f) == (25, 20))
        await until(owner, lambda f: position(f, peer) == (25, 20))
        await rejected(owner, "give", to=peer, item="axes", count=1)
        await move(other, 20, 21)
        await until(owner, lambda f: position(f, peer) == (20, 21))
        axe = owner.game_state["lots"]["axes"][1]["key"]
        await exchange(owner, "give", {"axes": -1}, to=peer, item=axe, count=1)
        await until(other, lambda f: f["inventory"]["axes"] == 2)
        await rejected(owner, "give", to=peer, item="axes", count=2)
        await exchange(other, "use", {"axes": -1}, item=axe)
        assert other.game_state["worn"]["weapon"]["key"] == axe
        await until(owner, lambda f: actor(f, peer).get("axe"))
        await rejected(other, "give", to=me, item="axes", count=2)
        await exchange(other, "use", {"axes": 1}, item="axes")
        await rejected(other, "drop", item="axes", count=1)
        piece = next(lot for lot in other.game_state["lots"]["axes"] if lot["key"] == axe)
        await exchange(other, "drop", {"axes": -1}, item=axe, count=1)
        drop = {"x": 20, "z": 21, "item": "axes", "count": 1, "lot": piece}
        await until(owner, lambda f: f.get("drops") == [drop])
        assert owner.last_update["drops"] == {"put": [drop]}
        await asyncio.gather(*(action(s, "take", x=20, z=21) for s in players))
        states = await asyncio.gather(*(receive(s, lambda f: f.get("drops") == []) for s in players))
        assert all(s.last_update["drops"] == {"remove": [{"x": 20, "z": 21}]} for s in players)
        assert sum(state["inventory"]["axes"] for state in states) == 3
    await asyncio.gather(*(closed(s, 1001) for s in players))
    with serve(folder, path) as url:
        for token, saved in zip(tokens, states, strict=True):
            player = await enter(url, token, world)
            assert (await until(player))["inventory"] == saved["inventory"]
            await player.close()
        print("Contested nodes, axes and drops awarded only once. Gifts survived restart and prevented double spending.")


async def clothing(folder):
    world = dict(GRASSLAND, arrival={"x": 20, "z": 20, "w": 2, "h": 1})
    path = write_world(folder, world)
    dyes = {"cloak": 18, "shirt": 7, "pants": 20, "boots": 3}
    look = dict(figure=1, style=6, facialHair=5, glasses=1, hair=9, hood=True, **dyes)
    with serve(folder, path) as url:
        tokens = [register(url, 0, **look), register(url, 1)]
        wearer, peer = players = [await enter(url, token, world) for token in tokens]
        start, nearby = await asyncio.gather(*(until(s, lambda f: len(f["actors"]) == 2) for s in players))
        me, other = start["me"], nearby["me"]
        assert actor(start) == actor(nearby, me)
        assert all(actor(start)[key] == value for key, value in look.items())
        assert actor(start)["gear"]["clothes"] == dyes
        assert start["inventory"] == STARTING_PACK
        for item in ("shirt", "shirt:07", "shirt:22", "shirt:3", "boots:-1"):
            await rejected(wearer, "use", item=item)
        await rejected(wearer, "give", item="shirt:7", count=1, to=other)
        await rejected(wearer, "drop", item="boots:3", count=1)
        remaining = dict(dyes)
        for slot, dye in dyes.items():
            item = f"{slot}:{dye}"
            del remaining[slot]
            state = await exchange(wearer, "use", {item: 1}, item=item)
            assert actor(state)["gear"]["clothes"] == remaining
            seen = await until(peer, lambda f: actor(f, me)["gear"]["clothes"] == remaining)
            assert seen["inventory"] == nearby["inventory"] and "inventory" not in peer.last_update
        await exchange(wearer, "give", {"shirt:7": -1}, item="shirt:7", count=1, to=other)
        await until(peer, lambda f: f["inventory"].get("shirt:7") == 1)
        swapped = await exchange(peer, "use", {"shirt:7": -1, "shirt:0": 1}, item="shirt:7")
        assert actor(swapped)["gear"]["clothes"] == dict(STARTER, cloak=1, shirt=7)
        await until(wearer, lambda f: actor(f, other)["gear"] == actor(swapped)["gear"])
        dropped = await exchange(peer, "drop", {"shirt:0": -1}, item="shirt:0", count=1)
        x, z = position(dropped)
        assert dropped["drops"] == [{"x": x, "z": z, "item": "shirt:0", "count": 1, "lot": {"key": "shirt:0", "count": 1}}]
        await exchange(wearer, "take", {"shirt:0": 1}, x=x, z=z)
        saved = [s.game_state for s in players]
    await asyncio.gather(*(closed(s, 1001) for s in players))
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        shirts = db.execute("""
            SELECT c.name, a.shirt, e.item
            FROM characters c JOIN character_appearance a ON a.character_id=c.id
            LEFT JOIN equipment e ON e.character_id=c.id AND e.slot='shirt'
        """)
        assert set(shirts) == {(actor(start)["name"], 7, None), (actor(nearby)["name"], 0, "shirt:7")}
        packed = db.execute("""
            SELECT c.name, i.item, i.quantity FROM inventory i JOIN characters c ON c.id=i.character_id
        """)
        assert set(packed) == {(actor(s)["name"], item, n) for s in saved for item, n in s["inventory"].items() if n}
    with serve(folder, path) as url:
        for token, previous in zip(tokens, saved, strict=True):
            player = await enter(url, token, world)
            restored = await until(player)
            assert restored["inventory"] == previous["inventory"]
            assert actor(restored)["gear"] == actor(previous)["gear"]
            if token == tokens[0]:
                assert all(actor(restored)[key] == value for key, value in look.items())
                assert actor(restored)["gear"]["clothes"] == {}
                for slot, dye in dict(dyes, shirt=0).items():
                    item = f"{slot}:{dye}"
                    state = await exchange(player, "use", {item: -1}, item=item)
                assert actor(state)["gear"]["clothes"] == dict(dyes, shirt=0)
                assert state["inventory"] == start["inventory"]
            await player.close()
        print("Dyes followed clothing through stowing, swapping, gifts, drops and restart. Empty slots stayed empty.")
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        assert dict(db.execute("SELECT item, SUM(quantity) FROM inventory GROUP BY item")) == {"axes": 2, "knife": 2}


async def defeat(folder):
    world = dict(GRASSLAND, spawns=[resident("bear", 24, 20)])
    path = write_world(folder, world)
    belongings = {"axes": 1, "knife": 1, **{f"{slot}:{dye}": 1 for slot, dye in STARTER.items()}}
    with serve(folder, path) as url:
        token = register(url, 0)
        player = await enter(url, token, world)
        start = await until(player)
        assert start["grave"] is None
        await exchange(player, "use", {"axes": -1}, item="axes")
        await move(player, 23, 20)
        hit = await until(player, lambda f: f["vitals"]["hp"] < f["vitals"]["max_hp"])
        assert position(hit) == (23, 20)
        await rejected(player, "command", text="recall")
        fallen = await receive(player, lambda f: f.get("grave"))
        assert position(fallen) == (20, 20) and fallen["inventory"] == {"axes": 0, "logs": 0}
        assert not actor(fallen).get("axe")
        assert actor(fallen)["gear"]["clothes"] == {}
        assert fallen["grave"] == {"x": 23, "z": 20}
    await closed(player, 1001)
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        assert db.execute("SELECT x, z, floor FROM graves").fetchall() == [(23, 20, 0)]
        assert dict(db.execute("SELECT item, quantity FROM grave_items")) == belongings
        assert db.execute("SELECT 1 FROM equipment").fetchone() is None
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        restored = await until(player, lambda f: f["grave"])
        assert restored["grave"] == fallen["grave"] and restored["inventory"] == fallen["inventory"]
        witness = await enter(url, register(url, 1), world)
        assert (await until(witness))["grave"] is None
        await rejected(witness, "recover")
        await rejected(witness, "take", **restored["grave"])
        await witness.close()
        assert actor(restored)["gear"]["clothes"] == {}
        await rejected(player, "command", text="/recover")
        recovered = await exchange(player, "recover", belongings)
        assert recovered["grave"] is None
        await rejected(player, "recover")
        print("Bear combat blocked recall. Defeat left a grave that survived restart and could be recovered once.")
    await closed(player, 1001)
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        assert db.execute("SELECT 1 FROM graves UNION ALL SELECT 1 FROM grave_items").fetchone() is None


async def market(folder):
    prices = json.loads((ROOT / "data/market.json").read_text())
    world = dict(GRASSLAND, spawns=[
        resident("villager", 22, 20, "Cal the Trader"),
        resident("villager", 20, 22, "Ada the Baker"),
    ])
    path = write_world(folder, world)
    with serve(folder, path) as url:
        token = register(url, 0, style=2, cloak=4, skin=1)
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
        db.execute("PRAGMA foreign_keys=ON")
        character_id, = db.execute("UPDATE characters SET map=?, x=18, z=20 RETURNING id", (world["name"],)).fetchone()
        db.executemany("INSERT INTO character_skills VALUES (?, ?, ?)", [
            (character_id, "Healing", 15), (character_id, "Carpentry", 300),
        ])
        db.execute("INSERT INTO inventory(character_id,item,quantity) VALUES (?, 'logs', 4)", (character_id,))
        piece = {"key":"axes#" + "a"*32, "count":1, "condition":{"current":39, "max":40}}
        db.execute("INSERT INTO equipment (character_id, slot, item, piece) VALUES (?, 'weapon', 'axes', ?)", (character_id, json.dumps(piece)))
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        state = await until(player)
        assert state["inventory"] == dict(STARTING_PACK, logs=4) and actor(state)["axe"]
        assert actor(state)["gear"]["clothes"] == dict(STARTER, cloak=4)
        assert actor(state)["style"] == 2
        assert position(state) == (18, 20) and state["skills"]["Healing"] == 1.5
        assert state["vitals"]["hp"] == state["stamina"] == 100
        await rejected(player, "craft", item="boards")
        await craft(player, "spear")
        assert player.game_state["skills"]["Carpentry"] == 30
        assert player.game_state["stats"] == state["stats"]
        await action(player, "training", field="Mining", mode="lock")
        await until(player, lambda f: f["training"] == {"Mining": "lock"})
        await action(player, "training", field="Dexterity", mode="lower")
        await until(player, lambda f: f["training"].get("Dexterity") == "lower")
        print("A saved character retained equipped and spare axes, logs, skill and position and could craft.")
        ids = {a["name"]: a["id"] for a in state["actors"]}
        trader = ids["Cal the Trader"]
        assert state["coins"] == 0
        await rejected(player, "trade", id=trader, item="bread", count=1, buy=True)
        await rejected(player, "trade", id=ids["Ada the Baker"], item="logs", count=1, buy=False)
        await rejected(player, "trade", id=trader, item="axes", count=1, buy=False)
        await rejected(player, "trade", id=trader, item="logs", count=1, buy=False, price=999)
        await move(player, 17, 20)
        await until(player, lambda f: position(f) == (17, 20))
        await rejected(player, "trade", id=trader, item="logs", count=1, buy=False)
        await move(player, 18, 20)
        await until(player, lambda f: position(f) == (18, 20))
        total = 0
        for item, count in (("logs", 3), ("spear", 1)):
            sold = await exchange(player, "trade", {item: -count}, id=trader, item=item, count=count, buy=False)
            total += count * prices[item]["sell"]
            assert sold["coins"] == total
        await rejected(player, "trade", id=trader, item="spear", count=1, buy=False)
        bought = await exchange(player, "trade", {"bread": 1}, id=trader, item="bread", count=1, buy=True)
        assert bought["coins"] == total - prices["bread"]["buy"] > 0
        witness = await enter(url, register(url, 1), world)
        other = await until(witness)
        assert other["coins"] == 0
        paid = await exchange(player, "give", {"bread": -1}, item="bread", count=1, to=other["me"])
        gift = await until(witness, lambda f: f["inventory"].get("bread") == 1)
        assert gift["coins"] == 0 and paid["coins"] == bought["coins"]
    await asyncio.gather(closed(player, 1001), closed(witness, 1001))
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        trained = db.execute("SELECT skill, tenths FROM character_skills WHERE character_id=?", (character_id,))
        assert set(trained) == {("Healing", 15), ("Carpentry", 300)}
        row = db.execute("SELECT int, coins FROM characters WHERE id=?", (character_id,)).fetchone()
        assert row == (10, paid["coins"])
    with serve(folder, path) as url:
        player = await enter(url, token, world)
        restored = await until(player)
        for key in ("coins", "inventory", "skills", "stats", "training"):
            assert restored[key] == paid[key], key
        print("A trader paid for supplies and crafts. Prices, range, private balances and restart verified.")
    await closed(player, 1001)


async def banking(folder):
    world = dict(GRASSLAND, objects=[dict(kind="bank", x=20, z=16)])
    path = write_world(folder, world)

    async def open_box(socket):
        await action(socket, "station", x=20, z=15, run=False)
        reply = await receive(socket, lambda f: f["type"] == "bank" or f.get("kind") == "error")
        assert reply["type"] == "bank", reply
        return reply["box"]

    async def transfer(socket, box, **change):
        await action(socket, "bank", revision=box["revision"], action=change)
        reply = await receive(socket, lambda f: f["type"] == "bank")
        assert not reply.get("error"), reply
        return reply["box"]

    with serve(folder, path) as url:
        token = register(url, 0)
        other = register(url, 1)
        roster, _ = api(url, "character", dict(name="Rowan", cloak=0, skin=0, style=0, slot=1), token)
        first, second, *_ = roster["characters"]
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db:
        db.execute("UPDATE characters SET coins=100 WHERE id=?", (first["id"],))
        db.execute("INSERT INTO inventory (character_id,item,quantity) VALUES (?,'logs',10)", (first["id"],))
        db.commit()
    with serve(folder, path) as url:
        one = await enter(url, token, world, character=first["id"])
        await until(one)
        await action(one, "command", text="open")
        await receive(one, lambda f: f["type"] == "tellers")
        box = await open_box(one)
        assert box["slots"] == [None] * 25 and not box["coins"]
        box = await transfer(one, box, op="deposit", item="logs", count=10, to=4)
        box = await transfer(one, box, op="coins", deposit=True, count=80)
        two = await enter(url, token, world, character=second["id"])
        await closed(one, 4009)
        await until(two)
        assert await open_box(two) == box
        box = await transfer(two, box, op="withdraw", count=4, **{"from": 4})
        assert box["slots"][4] == dict(key="logs", count=6)
        assert two.game_state["inventory"]["logs"] == 4
        await action(two, "command", text="close")
        assert (await receive(two, lambda f: f["type"] == "bank"))["box"] is None
        await two.close()
    with serve(folder, path) as url:
        one = await enter(url, token, world)
        state = await until(one)
        assert state["coins"] == 20 and not state["inventory"]["logs"]
        await action(one, "command", text="open")
        await receive(one, lambda f: f["type"] == "tellers")
        assert await open_box(one) == box
        api(url, "leave", {"id": first["id"]}, token)
        await closed(one, 1000)
        visitor = await enter(url, other, world)
        await until(visitor)
        empty = await open_box(visitor)
        assert empty["slots"] == [None] * 25 and not empty["coins"]
        await visitor.close()
    print("Bank shared across characters, private across accounts, stable after restart.")


if __name__ == "__main__":
    for scenario in (banking, market, trade, clothing, defeat, armor, workshop):
        with tempfile.TemporaryDirectory() as temporary:
            asyncio.run(scenario(Path(temporary)))
