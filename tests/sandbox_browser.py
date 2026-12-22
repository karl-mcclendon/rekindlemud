# /// script
# dependencies = ["playwright==1.66.0"]
# ///

from pathlib import Path
import secrets
import shutil
import tempfile

from playwright.sync_api import expect, sync_playwright

from browser import CHROME, OUTPUT, Player
from fixture import GRASSLAND, serve, write_world


def workshop(folder):
    meadow = {"x": 22, "z": 22, "w": 1, "h": 1}
    world = dict(
        GRASSLAND, name="Frontier",
        axes=[{"x": 19, "z": 21}],
        objects=[
            {"kind": "tree", "x": 21, "z": 19},
            {"kind": "tannery", "x": 23, "z": 19},
            {"kind": "sheep", "x": 18, "z": 20},
            {"kind": "loom", "x": 17, "z": 22},
        ],
        spawns=[{"kind": "deer", "name": "Meadow", "area": meadow, "range": meadow, "count": 1}],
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
    target(650, 495, "Copper axe", 2)
    player.wait(lambda: item("axes"), "picked up the axe")
    key("c")
    player.activate("Equip copper axe")
    player.wait(lambda: me().get("axe"), "equipped the axe")
    key("Escape")
    for _ in range(45):
        target(790, 470, "Tree", 2)
        player.wait(lambda: me().get("swing"), "starts chopping")
        player.wait(lambda: not me().get("swing"), "finishes one chop")
        if item("bark"):
            break
    assert item("logs") == 3 and item("bark") == 1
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
    target(720, 600, "Deer")
    expect(page.locator("#action-marker.working")).to_be_visible()
    player.wait(lambda: player.state["corpses"], "killed the deer")
    assert not item("hide") and not item("meat")
    key("c")
    player.activate("Equip copper axe")
    player.wait(lambda: me().get("axe"), "equipped a blade")
    key("Escape")
    for _ in range(30):
        x, z = player.position(player.name)
        target(720 + (z - x) * 35, 484 + (44 - x - z) * 35, "Skin deer", 2)
        player.wait(lambda: player.state["activity"], "starts skinning")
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
    target(650, 392, "Sheep")
    expect(page.locator("#action-marker.working")).to_be_visible()
    player.wait(lambda: item("wool"), "sheared the sheep")

    key("k")
    page.locator("#recipes [data-recipe=armor]").click()
    page.locator("[data-ingredient=leather]").click()
    make("leather")
    assert item("hide") == hides - 1 and not item("bark")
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
                except Exception:
                    player.page.screenshot(path=OUTPUT / "sandbox-failure.png")
                    raise
                player.close()
            finally:
                browser.close()
