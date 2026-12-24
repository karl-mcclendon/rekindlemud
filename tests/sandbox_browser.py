# /// script
# dependencies = ["playwright==1.66.0"]
# ///

from pathlib import Path
import json
import secrets
import shutil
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
    submit = page.locator("#craft-submit")
    back = page.locator(".recipe-back")

    def item(name):
        return player.state["inventory"].get(name, 0)

    def me():
        return player.actor(player.name)

    def target(x, y, name, clicks=1):
        mouse.move(x, y)
        expect(tip).to_contain_text(name)
        mouse.click(x, y, click_count=clicks)

    def make(product, quantity=1):
        expect(page.locator(f"#recipes [data-recipe={product}]")).to_have_attribute("aria-pressed", "true")
        for node in (page.locator("#station-filter"), page.locator(".recipe-title"), submit):
            expect(node).to_be_in_viewport(ratio=0.99)
        submit.click()
        player.wait(lambda: item(product) == quantity, "made " + product)

    player.enter(create=True)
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
    expect(page.locator("#station-filter option:checked")).to_have_text("Uses logs")
    expect(page.locator("#recipes [data-recipe=boards]")).to_be_visible()
    expect(page.locator("#recipes [data-recipe=armor]")).to_be_hidden()
    page.locator("#recipes [data-recipe=spear]").click()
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
    expect(page.locator("#station-filter")).to_have_value("tannery")
    page.locator("#recipes [data-recipe=armor]").click()
    expect(submit).to_be_disabled()
    key("Escape")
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
    player.activate("Trade")
    for name in ("wool", "wool", "meat", "meat"):
        page.locator(f'[data-offer="{name}"]').click()
    player.activate("Buy")
    page.locator('[data-offer="shears"]').click()
    player.wait(lambda: item("shears"), "bought sheep shears")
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
    page.locator("#recipes [data-recipe=armor]").click()
    page.locator("[data-ingredient=leather]").click()
    make("leather")
    assert item("hide") == hides - 1 and item("bark") == bark - 1
    back.click()
    expect(submit).to_be_disabled()
    page.locator("[data-ingredient=thread]").click()
    page.locator("[data-ingredient=yarn]").click()
    make("yarn", 2)
    back.click()
    make("thread", 2)
    back.click()
    player.capture("armor-recipe")
    make("armor")
    assert not item("leather") and not item("thread")
    page.locator("#back-pack").click()
    player.activate("Equip leather armor")
    player.wait(lambda: me()["gear"].get("armor"), "wore the leather armor")
    assert me()["gear"]["weapon"] == "spear"
    player.capture("armor-equipped")
    page.locator("#details-tab").click()
    for skill in ("Lumberjacking", "Carpentry", "Skinning", "Spinning", "Tanning", "Leatherworking"):
        value = player.state["skills"][skill]
        if skill in ("Lumberjacking", "Skinning") and not value:
            continue
        assert value > 0, skill
        expect(page.get_by_role("progressbar", name=skill, exact=True)).to_have_js_property("value", value)

    key("i")
    expect(page.locator("#inventory-pane")).to_be_visible()
    key("i")
    expect(page.locator("#wardrobe")).to_be_hidden()
    key("k")
    page.locator("#recipes [data-recipe=cooked]").click()
    expect(page.locator("[data-ingredient=campfire]")).to_have_count(0)
    expect(submit).to_be_disabled()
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
    expect(page.locator("#station-filter")).to_have_value("campfire")
    expect(page.locator("[data-recipe=charcoal] small")).to_have_text("Campfire")
    player.capture("campfire")
    make("cooked", 2)
    assert not item("meat")
    page.locator("#recipes [data-recipe=charcoal]").click()
    make("charcoal", 2)
    assert player.state["campfires"] == fire
    key("Escape")


def recover_belongings(player):
    page = player.page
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
    expect(marker).to_be_hidden()
    page.keyboard.press("m")
    expect(page.locator("#atlas")).to_be_visible()
    expect(pin).to_be_hidden()


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    expect.set_options(timeout=12000)
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as automation:
        folder = Path(directory)
        world, path = workshop(folder)
        channel = "chrome" if CHROME.exists() or shutil.which("google-chrome") else None
        with serve(folder, path) as url:
            browser = automation.chromium.launch(channel=channel)
            try:
                player = Hunter(browser, url, "Eira", secrets.token_urlsafe(18), world=world)
                try:
                    journey(player)
                    recover_belongings(player)
                except Exception:
                    player.page.screenshot(path=OUTPUT / "sandbox-failure.png")
                    raise
                player.close()
            finally:
                browser.close()
