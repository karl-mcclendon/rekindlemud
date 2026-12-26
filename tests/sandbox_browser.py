# /// script
# dependencies = ["playwright==1.66.0"]
# ///

from contextlib import closing
from pathlib import Path
import json
import re
import secrets
import shutil
import sqlite3
import tempfile

from playwright.sync_api import expect, sync_playwright

from browser import CHROME, OUTPUT, Player
from fixture import GRASSLAND, serve, write_world


def workshop(folder):
    def resident(kind, name, x, z):
        tile = {"x": x, "z": z, "w": 1, "h": 1}
        return {"kind": kind, "name": name, "area": tile, "range": tile, "count": 1}

    world = dict(
        GRASSLAND, name="Frontier",
        objects=[
            {"kind": "tree", "x": 21, "z": 19},
            {"kind": "tannery", "x": 23, "z": 19},
            {"kind": "leatherbench", "x": 17, "z": 19},
            {"kind": "loom", "x": 17, "z": 22},
        ],
        spawns=[
            resident("deer", "Meadow", 22, 22),
            resident("sheep", "West", 18, 20),
            resident("sheep", "East", 22, 20),
            resident("villager", "Cal the Trader", 20, 17),
            resident("bear", "Ridge", 38, 20),
        ],
    )
    return world, write_world(folder, world)


class Hunter(Player):
    def capture(self, stage):
        super().capture("sandbox-" + stage)


def journey(player):
    page = player.page
    mouse = page.mouse
    key = page.keyboard.press
    tip = page.locator("#interaction-tip")
    crafting = page.locator("#crafting")
    rows = crafting.locator("#craft-rows")
    submit = rows.locator(".current .single")

    def tab(name):
        return page.locator(f"#recipes [data-recipe={name}]")

    def item(name):
        return player.state["inventory"].get(name, 0)

    def me():
        return player.actor(player.name)

    def target(x, y, name, clicks=1):
        mouse.move(x, y)
        expect(tip).to_contain_text(name)
        mouse.click(x, y, click_count=clicks)

    def make(product, quantity=1):
        expect(tab(product)).to_have_attribute("aria-pressed", "true")
        for node in (tab(product), submit):
            expect(node).to_be_in_viewport(ratio=0.99)
        submit.click()
        player.wait(lambda: item(product) == quantity, "made " + product)

    player.enter(create=False)
    assert item("axes") == item("knife") == 1
    mouse.click(720, 450)
    mouse.click(720, 450, delay=550)
    expect(page.locator("#wardrobe")).to_be_visible()
    player.capture("starter-tools")
    player.activate("Equip copper axe")
    player.wait(lambda: me().get("axe"), "equipped the axe")
    key("Escape")
    for attempt in range(45):
        if attempt == 0:
            target(790, 470, "Tree")
            mouse.click(790, 440)
        else:
            target(790, 470, "Tree", 2)
        player.wait(lambda: me().get("swing"), "starts chopping")
        player.wait(lambda: not me().get("swing"), "finishes one chop")
        if item("logs") == 3:
            break
    bark = item("bark")
    assert item("logs") == 3 and 1 <= bark <= 3
    key("c")
    player.activate("Recipes with logs")
    expect(page.locator("#doll-name")).to_have_text("Uses logs")
    expect(page.locator("#recipes [data-recipe=boards]")).to_be_visible()
    expect(tab("hardened_helm")).to_be_hidden()
    page.locator("#recipes [data-recipe=spear]").click()
    expect(crafting.locator(".batch")).to_have_text("All")
    key("Shift+Enter")
    expect(page.locator("#work-progress")).to_contain_text("1 of 3")
    key("Escape")
    expect(page.locator("#work-progress")).to_be_hidden()
    expect(crafting).to_be_visible()
    assert item("logs") == 3 and not item("spear")
    make("spear")
    page.locator("#back-pack").click()
    player.activate("Equip wooden spear")
    player.wait(lambda: me()["gear"].get("weapon") == "spear", "equipped a crafted spear")
    assert item("axes") == 1 and not me().get("axe")
    key("Escape")
    sent = []
    def record(raw):
        sent.append(json.loads(raw)["type"])

    socket = player.sockets[-1]
    socket.on("framesent", record)
    target(727, 642, "Deer · Double-click to attack")
    page.wait_for_timeout(600)
    assert "attack" not in sent and "move" not in sent, sent
    mouse.move(765, 600)
    expect(tip).to_be_hidden()
    mouse.move(753, 600)
    expect(tip).to_contain_text("Deer · Double-click to attack")
    mouse.down()
    mouse.move(764, 600)
    mouse.up()
    mouse.click(765, 600)
    expect(page.locator("#action-marker.working")).to_be_visible()
    assert sent.count("attack") == 1 and "move" not in sent, sent
    player.wait(lambda: player.state["corpses"], "killed the deer")
    assert not item("hide") and not item("meat")
    key("c")
    player.activate("Equip copper skinning knife")
    player.wait(lambda: me()["gear"].get("weapon") == "knife", "equipped the skinning knife")
    player.capture("knife-equipped")
    key("Escape")
    for attempt in range(30):
        x, z = player.position(player.name)
        cx, cy = 720 + (z - x) * 35, 484 + (44 - x - z) * 35
        if attempt == 0:
            target(cx, cy, "Skin deer")
            page.wait_for_timeout(600)
            assert "skin" not in sent, sent
            mouse.click(cx - 10, cy)
            mouse.click(cx + 10, cy)
        else:
            target(cx, cy, "Skin deer", 2)
        player.wait(lambda: player.state["activity"], "starts skinning")
        if attempt == 0:
            socket.remove_listener("framesent", record)
            assert sent.count("skin") == 1, sent
            page.wait_for_timeout(800)
            player.capture("skinning")
        player.wait(lambda: not player.state["activity"], "finishes one cut")
        if item("hide"):
            break
    hides = item("hide")
    assert hides in (1, 2) and item("meat") == 2 and not player.state["corpses"]
    key("c")
    player.activate("Equip wooden spear")
    player.wait(lambda: me()["gear"].get("weapon") == "spear", "reequipped the spear")
    key("Escape")
    player.command("go 20 20")
    player.arrive(20, 20)
    page.wait_for_timeout(500)
    expect(page.locator("#action-marker")).to_be_hidden()
    target(860, 532, "Tannery")
    player.wait(lambda: player.state["goal"], "walking to the tannery")
    expect(crafting).to_be_hidden()
    expect(crafting).to_be_visible()
    x, z = player.position(player.name)
    assert max(abs(x - 23), abs(z - 19)) == 1 and not player.state["goal"]
    expect(page.locator("#doll-name")).to_have_text("Tannery")
    expect(crafting.locator("select")).to_have_count(0)
    expect(crafting.locator("#recipes button:visible")).to_have_text(["Leather", "Hardened Leather"])
    panel = page.locator("#wardrobe")
    bounds = panel.bounding_box()
    assert bounds["x"] == 403 and bounds["width"] == 634 and 200 < bounds["height"] < 400, bounds
    expect(tab("straps")).to_be_hidden()
    expect(tab("hardened_helm")).to_be_hidden()
    player.command("go 20 20")
    expect(crafting).to_be_hidden()
    player.arrive(20, 20)
    page.wait_for_timeout(500)
    target(790, 530, "Sheep · Double-click to attack", 2)
    player.wait(lambda: player.state["corpses"], "killed the unshorn sheep")
    assert not item("wool")
    key("i")
    player.activate("Equip copper skinning knife")
    player.wait(lambda: me()["gear"].get("weapon") == "knife", "equipped the blade")
    key("Escape")
    target(790, 540, "Skin sheep")
    page.wait_for_timeout(550)
    mouse.down(click_count=2)
    mouse.up(click_count=2)
    for _ in range(30):
        player.wait(lambda: player.state["activity"], "started skinning the sheep")
        page.wait_for_timeout(1800)
        mouse.click(790, 540)
        player.wait(lambda: not player.state["activity"], "finished skinning attempt")
        if item("wool"):
            break
        mouse.click(790, 540)
    assert item("wool") == 2 and item("meat") == 4 and item("hide") == hides
    player.command("talk n4")
    expect(page.locator("#market")).to_be_visible()
    for name in ("wool", "meat"):
        offer = page.locator(f'[data-offer="{name}"]')
        count = item(name)
        offer.click()
        mouse.down(click_count=2)
        player.wait(lambda: item(name) == count - 1, "first sale")
        assert page.evaluate("getSelection().isCollapsed")
        mouse.up(click_count=2)
        player.wait(lambda: item(name) == count - 2, "second sale")
    expect(page.locator("#balance")).to_have_text("8 coins")
    player.activate("Buy")
    page.locator('[data-offer="shears"]').click()
    player.wait(lambda: item("shears"), "bought sheep shears")
    expect(page.locator("#balance")).to_have_text("2 coins")
    expect(page.locator('[data-offer="shears"]')).to_be_disabled()
    player.activate("Close")
    key("i")
    player.activate("Equip sheep shears")
    player.wait(lambda: me()["gear"].get("weapon") == "shears", "equipped sheep shears")
    player.capture("shears-equipped")
    page.set_viewport_size({"width": 1024, "height": 640})
    player.capture("shears-compact")
    page.set_viewport_size({"width": 1440, "height": 900})
    key("Escape")
    player.command("go 20 20")
    player.arrive(20, 20)
    page.wait_for_timeout(500)
    target(650, 392, "Sheep · Shear")
    expect(page.locator("#action-marker.working")).to_be_visible()
    player.wait(lambda: me().get("swing"), "began shearing")
    page.wait_for_timeout(400)
    player.capture("shearing")
    player.wait(lambda: item("wool"), "sheared the sheep")
    assert player.actor("Sheep")["vitals"]["shorn"]
    player.capture("sheep-shorn")
    key("i")
    player.activate("Equip wooden spear")
    player.wait(lambda: me()["gear"].get("weapon") == "spear", "reequipped the spear")
    key("Escape")

    key("k")
    tab("leather").click()
    expect(page.locator("#craft-site")).to_have_text("Tannery required")
    expect(submit).to_have_count(0)
    player.command("go 22 19")
    expect(crafting).to_be_hidden()
    player.arrive(22, 19)
    key("k")
    tab("hardened_leather").click()
    preview = crafting.locator(".current svg + .craft-item")
    expect(preview).to_have_text("deer hardened leather")
    leather = preview.inner_text()
    expect(crafting.locator("[data-ingredient=hide]")).to_contain_text(f"deer hide×{hides}")
    supply = crafting.locator("#craft-supply")
    expect(supply).to_contain_text(f"{bark} bark in backpack")
    tabs = crafting.locator("#recipes").bounding_box()
    requirements = supply.bounding_box()
    assert requirements["y"] == tabs["y"] + tabs["height"]
    assert requirements["y"] + requirements["height"] == crafting.locator("#craft-headings").bounding_box()["y"]
    expect(crafting.locator(".batch")).to_have_count(int(min(hides, bark) > 1))
    expect(submit).to_be_enabled()
    bounds = panel.bounding_box()
    assert bounds["x"] == 403 and bounds["height"] < 480, bounds
    player.capture("tanning")
    page.set_viewport_size({"width": 1024, "height": 640})
    expect(submit).to_be_in_viewport(ratio=0.99)
    compact = panel.bounding_box()
    assert compact["x"] == 195 and compact["height"] == bounds["height"], compact
    player.capture("tanning-compact")
    page.set_viewport_size({"width": 1440, "height": 900})
    make("hardened_leather")
    assert item("hide") == hides - 1 and item("bark") == bark - 1
    expect(crafting.locator("[data-stack]")).to_have_count(int(hides > 1))
    tab("hardened_helm").click()
    expect(submit).to_be_disabled()
    expect(crafting.locator("#craft-supply .short")).to_have_text("0 thread in backpack")
    page.locator("#back-pack").click()
    stack = page.locator("#contents [data-item=hardened_leather]")
    stack.hover()
    expect(page.locator("#item-info strong")).to_have_text(leather)
    player.capture("leather")
    page.set_viewport_size({"width": 1024, "height": 640})
    stack.hover()
    player.capture("leather-compact")
    page.set_viewport_size({"width": 1440, "height": 900})
    player.command("go 18 22")
    player.arrive(18, 22)
    key("k")
    tab("yarn").click()
    make("yarn", 2)
    tab("thread").click()
    make("thread", 2)
    tab("hardened_helm").click()
    expect(page.locator("#craft-site")).to_have_text("Leatherworking required")
    expect(submit).to_be_disabled()
    player.command("go 20 20")
    player.arrive(20, 20)
    page.wait_for_timeout(500)
    target(650, 330, "Leatherworking")
    expect(crafting).to_be_visible()
    expect(page.locator("#doll-name")).to_have_text("Leatherworking")
    expect(crafting.locator("#recipes button:visible")).to_have_count(19)
    expect(tab("hardened_leather")).to_be_hidden()
    expect(tab("straps")).to_be_visible()
    tab("leather_helm").click()
    expect(rows).to_have_text("No leather in your backpack.")
    expect(rows.locator("button")).to_have_count(0)
    tab("hardened_helm").click()
    expect(crafting.locator("#craft-result")).to_have_text("Standard stats")
    expect(rows.locator("[data-ingredient=hardened_leather]")).to_contain_text(leather)
    expect(preview).to_contain_text("deer hardened leather helm")
    expect(preview).to_contain_text("13 armor")
    expect(submit).to_have_text("One")
    expect(submit).to_be_enabled()
    expect(rows.locator(".batch")).to_be_disabled()
    player.capture("armor-recipe")
    page.set_viewport_size({"width": 1024, "height": 640})
    expect(submit).to_be_in_viewport(ratio=0.99)
    player.capture("armor-recipe-compact")
    page.set_viewport_size({"width": 1440, "height": 900})
    make("hardened_helm")
    assert not item("hardened_leather") and not item("thread")
    expect(rows).to_have_text("No hardened leather in your backpack.")
    expect(rows.locator("button")).to_have_count(0)
    helm = player.state["lots"]["hardened_helm"][0]
    page.locator("#back-pack").click()
    page.locator("#contents [data-item=hardened_helm]").click()
    player.wait(lambda: me()["gear"]["armor"] == {"head": "hardened_helm"}, "wore the hardened helm")
    assert player.state["worn"]["armor"]["head"] == helm
    assert me()["gear"]["weapon"] == "spear"
    player.capture("armor-equipped")
    page.set_viewport_size({"width": 1024, "height": 640})
    expect(page.locator("#equipment [data-item=hardened_helm]")).to_be_in_viewport(ratio=0.99)
    player.capture("armor-equipped-compact")
    page.set_viewport_size({"width": 1440, "height": 900})
    page.locator("#details-tab").click()
    for skill in ("Carpentry", "Cooking", "Tailoring", "Leatherworking"):
        value = player.state["skills"][skill]
        assert value > 0, skill
        expect(page.get_by_role("progressbar", name=skill, exact=True)).to_have_js_property("value", value)

    expect(page.locator("#skills select")).to_have_count(24)
    expect(page.locator("#skills h4")).to_have_count(8)
    expect(page.locator("#stats select")).to_have_count(3)
    expect(page.locator("#skill-total")).to_have_text(f"{sum(player.state['skills'].values()):.1f} / 500")
    expect(page.locator("#stat-total")).to_have_text(f"{sum(player.state['stats'].values())} / 225")
    page.get_by_role("combobox", name="Mining advancement").select_option("lock")
    page.get_by_role("combobox", name="Strength advancement").select_option("lower")
    player.wait(lambda: player.state["training"] == {"Mining": "lock", "Strength": "lower"}, "set advancement")
    last = page.get_by_role("combobox", name="Stealing advancement")
    page.locator("#skills").evaluate("el => el.scrollTop = 0")
    player.capture("training")
    page.set_viewport_size({"width": 1024, "height": 640})
    last.press("l")
    player.wait(lambda: player.state["training"].get("Stealing") == "lock", "locked Stealing by keyboard")
    expect(last).to_be_focused()
    expect(last).to_be_in_viewport(ratio=0.99)
    player.capture("training-compact")
    page.set_viewport_size({"width": 1440, "height": 900})
    page.locator("#details-tab").focus()
    key("i")
    expect(page.locator("#inventory-pane")).to_be_visible()
    key("i")
    expect(page.locator("#wardrobe")).to_be_hidden()
    player.command("go 20 20")
    player.arrive(20, 20)
    key("k")
    page.locator("#recipes [data-recipe=cooked]").click()
    expect(page.locator("[data-ingredient=campfire]")).to_have_count(0)
    expect(submit).to_have_count(0)
    player.activate("Make campfire kit")
    make("campfire")
    key("i")
    player.activate("Place campfire kit")
    mouse.click(720, 720)
    expect(page.locator("#placement-hint")).to_be_visible()
    key("Escape")
    expect(page.locator("#placement-hint")).to_be_hidden()
    assert item("campfire") == 1 and not player.state["campfires"]
    key("i")
    player.activate("Place campfire kit")
    x, z = player.position(player.name)
    mouse.move(720, 570)
    mouse.click(720, 570)
    player.wait(lambda: not item("campfire"), "placed campfire")
    fire = [{"x": x + 1, "z": z + 1}]
    assert player.state["campfires"] == fire
    target(720, 555, "Campfire")
    expect(page.locator("#doll-name")).to_have_text("Campfire")
    expect(tab("charcoal")).to_be_visible()
    player.capture("campfire")
    make("cooked", 2)
    assert not item("meat")
    page.locator("#recipes [data-recipe=charcoal]").click()
    make("charcoal", 2)
    assert player.state["campfires"] == fire
    key("Escape")


def recover_belongings(player):
    page = player.page
    helm = player.state["worn"]["armor"]["head"]
    pin = page.locator("#map-grave")
    marker = page.locator("#minimap-grave svg")
    expect(marker).to_be_hidden()
    player.command("go 37 20")
    player.wait(lambda: player.state["grave"], "fell near the bear", timeout=25)
    assert player.state["grave"] == {"x": 37, "z": 20}
    expect(marker).to_be_visible()
    expect(page.get_by_role("button", name="Recover belongings")).to_have_count(0)
    expect(page.locator("#log")).to_contain_text("Select your cairn on the map")
    page.keyboard.press("m")
    expect(pin).to_be_visible()
    page.locator("#map-layer").select_option("Resources")
    expect(pin).to_have_accessible_name("Your cairn · Recover at 37, 20")
    chart = page.locator("#chart").bounding_box()
    box = pin.bounding_box()
    assert abs(box["x"] + box["width"] / 2 - chart["x"] - 37.5 * chart["width"] / 41) < 2
    assert abs(box["y"] + box["height"] - chart["y"] - chart["height"] / 2) < 2
    player.capture("cairn")
    pin.click()
    expect(page.locator("#atlas")).to_be_hidden()
    player.wait(lambda: player.state["grave"] is None, "recovered belongings from the map")
    recovered, = player.state["lots"]["hardened_helm"]
    assert recovered["key"] == helm["key"]
    assert not player.state["worn"]["armor"]
    expect(marker).to_be_hidden()
    page.keyboard.press("m")
    expect(page.locator("#atlas")).to_be_visible()
    expect(pin).to_be_hidden()


def banking(browser, folder):
    world = dict(GRASSLAND, objects=[dict(kind="bank", x=20, z=16)])
    path = write_world(folder, world)
    password = secrets.token_urlsafe(18)
    with serve(folder, path) as url:
        player = Hunter(browser, url, "Finch", password, world=world)
        player.enter(create=True)
        player.close()
    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
        db.execute("UPDATE characters SET coins=100")
        db.execute("INSERT INTO inventory(character_id,item,quantity) SELECT id,'logs',50 FROM characters")
    with serve(folder, path) as url:
        player = Hunter(browser, url, "Finch", password, world=world)
        player.enter(create=False)
        page = player.page
        page.keyboard.press("Enter")
        page.mouse.dblclick(755, 415)
        expect(page.locator("#log p").last).to_have_text("You open the door.")
        page.wait_for_timeout(500)
        player.capture("bank-doorway")
        page.mouse.move(896, 261)
        expect(page.locator("#interaction-tip")).to_contain_text("Teller")
        page.mouse.click(896, 261)
        panel = page.locator("#bank")
        expect(panel).to_be_visible()
        pack = panel.locator("#bank-pack")
        slots = panel.locator("#bank-box button")
        expect(slots).to_have_count(25)
        logs = pack.locator("[data-item=logs]")
        quantity = panel.locator("#bank-count")
        page.keyboard.down("Shift")
        logs.drag_to(slots.nth(4))
        page.keyboard.up("Shift")
        quantity.fill("10")
        quantity.press("Enter")
        expect(slots.nth(4)).to_have_text("10")
        logs.drag_to(slots.first)
        expect(slots.first).to_have_text("40")
        slots.nth(4).drag_to(slots.first)
        expect(slots.first).to_have_text("50")
        pack.locator("[data-item=axes]").dblclick()
        expect(slots.nth(1)).to_have_text("40/40")
        panel.locator("#bank-deposit").click()
        quantity.fill("80")
        quantity.press("Enter")
        expect(panel.locator("#bank-purse")).to_have_text("20 coins")
        expect(panel.locator("#bank-balance")).to_have_text("80 coins")
        page.set_viewport_size({"width": 1024, "height": 640})
        expect(panel).to_be_in_viewport(ratio=.99)
        slots.first.press("Shift+Enter")
        quantity.fill("4")
        quantity.press("Enter")
        expect(logs).to_have_text("4")
        slots.nth(1).press("Space")
        slots.last.press("Enter")
        expect(slots.last).to_have_text("40/40")
        player.capture("bank-compact")
        page.keyboard.press("s")
        expect(panel).to_be_hidden()
        page.wait_for_timeout(750)
        player.capture("bank-away-compact")
        page.keyboard.press("w")
        expect(page.locator("#map-here")).to_contain_text("20, 20")
        page.wait_for_timeout(750)
        player.capture("bank-doorway-compact")
        player.close()


def species_stacks(browser, folder):
    world = dict(GRASSLAND, objects=[{"kind": "leatherbench", "x": 21, "z": 20}])
    path = write_world(folder, world)
    password = secrets.token_urlsafe(18)
    with serve(folder, path) as url:
        player = Hunter(browser, url, "Wren", password, world=world)
        player.enter(create=True)
        player.close()

    def leather(species, count, hardened=False):
        item = "hardened_leather" if hardened else "leather"
        material = dict(species=species, hardened=hardened)
        return dict(key=f"{item}#{species}", count=count, material=material)

    with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
        db.execute("INSERT INTO character_skills SELECT id,'Leatherworking',700 FROM characters")
        db.execute("UPDATE inventory SET lots=json_set(lots, '$[0].condition.current', 20) WHERE item='axes'")
        plain = [leather("deer", 10), leather("bear", 1)]
        db.executemany("INSERT INTO inventory(character_id,item,quantity,lots) SELECT id,?,?,? FROM characters", [
            ("leather", 11, json.dumps(plain)),
            ("hardened_leather", 1, json.dumps([leather("deer", 1, True)])),
            ("thread", 6, "[]"),
        ])
    with serve(folder, path) as url:
        player = Hunter(browser, url, "Wren", password, world=world)
        player.enter(create=False)
        page = player.page

        def capture(stage):
            player.capture(stage)
            page.set_viewport_size({"width": 1024, "height": 640})
            player.capture(stage + "-compact")
            page.set_viewport_size({"width": 1440, "height": 900})

        page.keyboard.press("i")
        axe = page.locator("#contents [data-item=axes]")
        bar = axe.locator(".item-durability[data-wear=low]")
        expect(bar).to_be_visible()
        assert bar.evaluate("bar => parseFloat(getComputedStyle(bar, '::before').width) === bar.clientWidth / 2")
        axe.hover()
        expect(page.locator("#item-info span")).to_have_text("Standard · 9 damage · Durability 20/40")
        capture("backpack-wear")
        page.keyboard.press("Escape")
        page.keyboard.press("k")
        page.locator("[data-recipe=leather_cuirass]").click()
        rows = page.locator("#craft-rows [data-stack]")
        expect(rows).to_have_count(2)
        expect(rows.locator("[data-ingredient=hardened_leather]")).to_have_count(0)
        expect(rows.filter(has_text="bear leather").locator(".single")).to_be_disabled()
        deer = rows.filter(has_text="deer leather")
        expect(deer).to_contain_text("8 armor")
        expect(deer).to_contain_text("30 durability")
        expect(rows.filter(has_text="bear leather")).to_contain_text("40 durability")
        expect(deer.locator(".batch")).to_have_text("All ×3")
        capture("armor-stacks")
        deer.locator(".batch").click()
        player.wait(lambda: player.state["inventory"].get("leather_cuirass") == 3, "crafted three deer cuirasses")
        for lot in player.state["lots"]["leather_cuirass"]:
            assert lot["condition"]["max"] == {"Standard": 30, "Exceptional": 33, "Masterwork": 36}[lot["grade"]]
        assert player.state["inventory"]["leather"] == 2 and player.state["inventory"]["hardened_leather"] == 1
        page.locator("#back-pack").click()
        page.locator("#contents [data-item=leather_cuirass]").first.hover()
        expect(page.locator("#item-info span")).to_contain_text(player.state["lots"]["leather_cuirass"][0]["grade"])
        capture("armor-grade")
        player.close()


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    expect.set_options(timeout=12000)
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as automation:
        folder = Path(directory)
        world, path = workshop(folder)
        channel = "chrome" if CHROME.exists() or shutil.which("google-chrome") else None
        password = secrets.token_urlsafe(18)
        browser = automation.chromium.launch(channel=channel)
        with serve(folder, path) as url:
            novice = Hunter(browser, url, "Eira", password, world=world)
            novice.enter(create=True)
            novice.page.keyboard.press("k")
            expect(novice.page.locator("[data-recipe=leather_helm]")).to_be_hidden()
            expect(novice.page.locator("[data-recipe=hardened_helm]")).to_be_hidden()
            expect(novice.page.locator("[data-recipe=leather_gorget]")).to_be_visible()
            novice.page.keyboard.press("Escape")
            novice.page.mouse.click(650, 330)
            expect(novice.page.locator("#doll-name")).to_have_text("Leatherworking")
            expect(novice.page.locator("#recipes button:visible")).to_have_text(["Leather Straps", "Leather Gorget"])
            novice.page.keyboard.press("ArrowRight")
            expect(novice.page.locator("[data-recipe=leather_gorget]")).to_have_attribute("aria-pressed", "true")
            expect(novice.page.locator("#craft-skill")).to_have_text("Leatherworking 0.0 · 50% success")
            novice.capture("novice-leatherworking")
            novice.page.set_viewport_size({"width": 1024, "height": 640})
            novice.capture("novice-leatherworking-compact")
            novice.command("go 20 20")
            novice.arrive(20, 20)
            novice.close()
        with closing(sqlite3.connect(folder / "saves/world.sqlite3")) as db, db:
            db.executemany("INSERT INTO character_skills SELECT id,?,? FROM characters", [
                ("Carpentry", 300), ("Cooking", 450), ("Tailoring", 450), ("Leatherworking", 800),
            ])
        with serve(folder, path) as url:
            try:
                with tempfile.TemporaryDirectory() as isolated:
                    banking(browser, Path(isolated))
                with tempfile.TemporaryDirectory() as isolated:
                    species_stacks(browser, Path(isolated))
                player = Hunter(browser, url, "Eira", password, world=world)
                try:
                    journey(player)
                    recover_belongings(player)
                except Exception:
                    player.page.screenshot(path=OUTPUT / "sandbox-failure.png")
                    raise
                player.close()
            finally:
                browser.close()
