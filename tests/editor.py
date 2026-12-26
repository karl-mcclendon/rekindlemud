from base64 import b64encode
from contextlib import contextmanager
import json
import os
import re
import subprocess
import time

from playwright.sync_api import expect

from fixture import GRASSLAND, ROOT, write_world
from terrain_api import check_height_api

HOLD_FIRST_FRAME = """(() => {
    const complete = GPUQueue.prototype.onSubmittedWorkDone
    GPUQueue.prototype.onSubmittedWorkDone = async function() {
        GPUQueue.prototype.onSubmittedWorkDone = complete
        await complete.call(this)
        await new Promise(resolve => {
            window.releaseFrame = () => { delete window.releaseFrame; resolve() }
        })
    }
})()"""


@contextmanager
def editor(folder, path):
    log = folder / "editor.log"
    env = dict(os.environ, REKINDLEMUD_WORLD=str(path), REKINDLEMUD_EDITOR_PORT="0", NO_COLOR="1")
    with log.open("w") as output:
        server = subprocess.Popen(
            ["node", "editor/server.mjs"], cwd=ROOT, env=env,
            stdout=output, stderr=subprocess.STDOUT,
        )
        try:
            deadline = time.monotonic() + 15
            while time.monotonic() < deadline and server.poll() is None:
                match = re.search(r"http://127\.0\.0\.1:\d+", log.read_text())
                if match:
                    yield match[0]
                    break
                time.sleep(0.05)
            else:
                raise RuntimeError(log.read_text() or "Editor did not start")
        finally:
            if server.poll() is None:
                server.terminate()
                server.wait(timeout=10)


def watch_gpu(page, errors):
    page.on("pageerror", lambda error: errors.append(str(error)))

    def warning(message):
        if message.type == "warning" and re.search(r"WGSL|GPUValidationError|while validating", message.text, re.I):
            errors.append(message.text)

    page.on("console", warning)
    page.add_init_script("""{
        const requestDevice = GPUAdapter.prototype.requestDevice
        GPUAdapter.prototype.requestDevice = async function(...args) {
            const device = await requestDevice.apply(this, args)
            device.addEventListener('uncapturederror', event => { throw Error(event.error.message) })
            return device
        }
    }""")


def lose_device(canvas):
    reason = canvas.evaluate("""async canvas => {
        const { device } = canvas.getContext('webgpu').getConfiguration()
        await device.queue.onSubmittedWorkDone()
        device.destroy()
        return (await device.lost).reason
    }""")
    assert reason == "destroyed", reason


def unsupported_pages(browser, url, *, configure=False):
    failures = {
        "missing WebGPU": "delete Navigator.prototype.gpu",
        "no adapter": "GPU.prototype.requestAdapter = async () => null",
        "device failure": "GPUAdapter.prototype.requestDevice = async () => { throw Error('Device unavailable') }",
    }
    if configure:
        failures["configuration failure"] = "GPUCanvasContext.prototype.configure = () => { throw Error('No canvas') }"
    for failure, inject in failures.items():
        page = browser.new_page()
        errors = []
        page.on("pageerror", lambda error: errors.append(str(error)))
        page.add_init_script("""{
            window.glRequests = []
            for (const target of [HTMLCanvasElement.prototype, OffscreenCanvas.prototype]) {
                const native = target.getContext
                target.getContext = function(type, ...args) {
                    if (type.includes('webgl')) window.glRequests.push(type)
                    return native.call(this, type, ...args)
                }
            }
        }""" + inject)
        page.goto(url)
        yield page
        requests = page.evaluate("window.glRequests")
        assert not errors and requests == [], (failure, errors, requests)
        page.close()


def snapshot(page, x, y, size=200):
    clip = {"x": int(x) - size // 2, "y": int(y) - size // 2, "width": size, "height": size}
    return b64encode(page.screenshot(clip=clip)).decode()


def pixel_changes(page, frames, threshold, green_only=False, edges=False):
    return page.evaluate("""async ({ frames, threshold, green, edges }) => {
        const samples = await Promise.all(frames.map(async png => {
            const bytes = Uint8Array.from(atob(png), c => c.charCodeAt(0))
            const image = await createImageBitmap(new Blob([bytes], {type: 'image/png'}))
            const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
            ctx.drawImage(image, 0, 0)
            image.close()
            const { width, height } = ctx.canvas
            const pixels = ctx.getImageData(0, 0, width, height).data
            if (!edges) return pixels
            const gradient = new Int16Array((width - 1) * height * 4)
            let index = 0
            for (let i = 0; i < pixels.length; i++) {
                if (i % (width * 4) >= (width - 1) * 4) continue
                gradient[index++] = pixels[i] - pixels[i + 4]
            }
            return gradient
        }))
        let movement = 0, changed = 0, count = 0
        for (let frame = 1; frame < samples.length; frame++) {
            const a = samples[frame - 1], b = samples[frame]
            if (a.length !== b.length) throw Error('Frame size changed')
            for (let i = green ? 1 : 0; i < a.length; i += green ? 4 : 1) {
                const delta = Math.abs(a[i] - b[i])
                movement += delta
                if (delta > threshold) changed++
                count++
            }
        }
        return [movement, changed / count]
    }""", {"frames": frames, "threshold": threshold, "green": green_only, "edges": edges})


def wait_frame(canvas):
    canvas.evaluate("""async canvas => {
        await new Promise(requestAnimationFrame)
        const { device } = canvas.getContext('webgpu').getConfiguration()
        await device.queue.onSubmittedWorkDone()
        await new Promise(requestAnimationFrame)
    }""")


def rendered_canvas(page, selector):
    canvas = page.locator(selector)
    expect(canvas).to_be_visible()
    page.wait_for_function("""selector => {
        const canvas = document.querySelector(selector)
        return canvas.width && canvas.height && !!canvas.getContext('webgpu')?.getConfiguration()
    }""", arg=selector)
    wait_frame(canvas)
    box = canvas.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    visible = snapshot(page, x, y, 128)
    visibility = canvas.evaluate("node => node.style.visibility")
    try:
        canvas.evaluate("node => node.style.visibility = 'hidden'")
        hidden = snapshot(page, x, y, 128)
    finally:
        canvas.evaluate("(node, value) => node.style.visibility = value", visibility)
    _, changed = pixel_changes(page, [visible, hidden], 8)
    assert changed > 0.01, (selector, "WebGPU canvas is blank", changed)
    return canvas


def check_preview_pan(page, canvas, x, y, dx=17, dy=9):
    page.mouse.move(x, y)
    before = snapshot(page, x, y)
    page.mouse.down()
    page.mouse.move(x + dx, y + dy)
    page.mouse.up()
    wait_frame(canvas)
    after = snapshot(page, x + dx, y + dy)
    _, changed = pixel_changes(page, [before, after], 4, edges=True)
    assert changed < 0.001, changed


def preview_world(page, file_url, world):
    page.route(file_url, lambda route: route.fulfill(json=world), times=1)
    page.reload()
    page.locator("#preview").click()
    return rendered_canvas(page, "#scene")


def check_preview_clouds(page, file_url):
    west = {**GRASSLAND, "spawn": {"x": 0, "z": 20}}
    canvas = preview_world(page, file_url, west)
    box = canvas.bounding_box()
    x = box["x"] + box["width"] / 2 - 88
    y = box["y"] + box["height"] / 2
    boundary = [snapshot(page, x, y + offset, 56) for offset in (96, 97)]
    _, jumps = pixel_changes(page, boundary, 30)
    assert jumps < 0.003, ("Hard terrain edge", jumps)
    sky = [snapshot(page, x, y + offset, 48) for offset in (0, -36)]
    _, variation = pixel_changes(page, sky, 3)
    assert variation > 0.05, ("Flat background beyond terrain", variation)
    for _ in range(2):
        canvas.dispatch_event("wheel", {"deltaY": 120})
    wait_frame(canvas)
    distant = snapshot(page, x - 67, y - 218, 48)
    _, faded = pixel_changes(page, [sky[0], distant], 32, green_only=True)
    assert faded > 0.8, ("Mist did not fade into the distance", faded)
    check_preview_pan(page, canvas, x + 88, y + 48, dx=0, dy=-218)
    canvas = preview_world(page, file_url, GRASSLAND)
    for _ in range(2):
        canvas.dispatch_event("wheel", {"deltaY": 120})
    wait_frame(canvas)
    check_preview_pan(page, canvas, x + 88, y, dx=0, dy=-218)


def check_preview_zoom(page, file_url):
    courtyard = {
        **GRASSLAND,
        "spawn": {"x": 8, "z": 8},
        "terrain": ["p" * 17] * 17,
        "objects": [{"kind": "wall", "x": x, "z": 9} for x in range(3, 14)],
    }
    canvas = preview_world(page, file_url, courtyard)
    box = canvas.bounding_box()
    x = box["x"] + box["width"] / 2
    y = box["y"] + box["height"] / 2 + 50
    frames = []
    for _ in range(17):
        canvas.dispatch_event("wheel", {"deltaY": -0.5})
        wait_frame(canvas)
        frames.append(snapshot(page, x, y, 100))
    movement, flicker = pixel_changes(page, frames, 12, green_only=True)
    assert movement > 0
    assert flicker < 0.01, flicker


def expect_no_door_controls(game):
    expect(game.locator("#door-actions, #door-toggle, #door-leave, #door-enter")).to_have_count(0)


def check_cabin(page, game, here, output):
    line = game.locator("#log p").last
    box = game.locator("#world").bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    tile = 44 * min(box["width"] / 870, box["height"] / 562)
    outside = cx + tile / 2, cy - tile / 2
    floor_offset = (1 - 0.4) * tile / 2**0.5
    threshold = cx + tile / 2, cy - tile / 2 + floor_offset
    inside = cx - tile, cy + floor_offset

    def roof(player_z):
        page.wait_for_timeout(750)
        offset = (player_z - 16) * tile / 2
        return snapshot(page, cx + offset, cy - offset - 1.6 * tile, 84)

    expect_no_door_controls(game)
    page.emulate_media(reduced_motion="reduce")
    exterior = roof(19)
    page.mouse.dblclick(*outside)
    expect(line).to_have_text("You open the door.")
    expect_no_door_controls(game)
    expect(here).to_contain_text("19, 19")
    _, removed = pixel_changes(page, [exterior, roof(19)], 20)
    assert removed > 0.15, ("Roof still visible from the doorway", removed)
    page.screenshot(path=output / "editor-cabin-doorway.png")
    page.mouse.click(cx + 1.5 * tile, cy - tile / 2 + floor_offset)
    expect(here).to_contain_text("20, 17")
    page.wait_for_timeout(750)
    page.screenshot(path=output / "editor-cabin-inside.png")
    page.mouse.dblclick(*inside)
    expect(line).to_have_text("You close the door.")
    expect(here).to_contain_text("20, 17")
    expect_no_door_controls(game)
    page.mouse.dblclick(*inside)
    expect(line).to_have_text("You open the door.")
    page.mouse.click(*inside)
    expect(here).to_contain_text("19, 19")
    _, removed = pixel_changes(page, [exterior, roof(19)], 20)
    assert removed > 0.15, ("Roof returned in the open doorway", removed)
    field = game.locator("#command")
    field.fill("go 19 20")
    field.press("Enter")
    expect(here).to_contain_text("19, 20")
    _, restored = pixel_changes(page, [exterior, roof(20)], 20)
    assert restored < 0.08, ("Roof did not return when walking away", restored)
    page.screenshot(path=output / "editor-cabin-away.png")
    field.fill("go 19 19")
    field.press("Enter")
    expect(here).to_contain_text("19, 19")
    page.wait_for_timeout(750)
    page.mouse.dblclick(*threshold)
    expect(line).to_have_text("You close the door.")
    _, restored = pixel_changes(page, [exterior, roof(19)], 20)
    page.screenshot(path=output / "editor-cabin-closed.png")
    page.emulate_media(reduced_motion="no-preference")
    assert restored < 0.08, ("Roof did not return outside", restored)


def ready_game(page):
    game = page.frame_locator("#playtest")
    expect(game.locator("#player-name")).to_have_text("[GM] Traveler", timeout=30000)
    expect(page.locator("#notice")).to_be_hidden(timeout=30000)
    expect(game.locator("#world")).to_be_visible()
    expect(game.locator("#game")).to_have_js_property("inert", False)
    expect(game.locator("#gm-open")).to_be_visible()
    return game


def exit_game(page, game):
    settings = game.locator("#settings")
    expect(settings).to_be_hidden()
    page.keyboard.press("Escape")
    expect(settings).to_be_visible()
    expect(settings.get_by_role("button", name="Log out")).to_have_count(0)
    expect(settings.get_by_role("button", name="Switch character")).to_have_count(0)
    settings.get_by_role("button", name="Exit Game").click()
    expect(page.locator("#playtest")).to_have_count(0)


def check_frame_profile(page, game):
    def command(text):
        field = game.locator("#command")
        field.fill(text)
        field.press("Enter")

    command("/perf start")
    expect(game.locator("#log")).to_contain_text("Recording frames locally")
    page.keyboard.press("w")
    expect(game.locator("#map-here")).to_contain_text("19, 19")
    wait_frame(game.locator("#world"))
    command("/perf")
    expect(game.locator("#log")).to_contain_text("Moving camera")
    with page.expect_download() as saved:
        command("/perf save")
    report = json.loads(saved.value.path().read_text())
    frames = report["frames"]
    assert report["totalFrames"] == len(frames) > 1
    assert any(f["cameraStep"] > 0 for f in frames)
    assert any(f["queueMs"] is not None for f in frames)
    assert all(f["draws"] > 0 and f["triangles"] > 0 and f["geometries"] > 0 for f in frames)
    command("/perf stop")
    command("/perf")
    expect(game.locator("#log p").last).to_contain_text("Use /perf start")


def check_game(page, check_write, writes, x, z, step, output):
    page.locator('[data-tool="cabin"]').click()
    cabin = check_write(lambda: page.mouse.click(x - step, z - 4 * step))
    assert cabin["objects"] == [{"kind": "cabin", "x": 19, "z": 16}]
    page.locator('[data-tool="villager"]').click()
    page.locator("#spawn-name").fill("Ada the Baker")
    placed = check_write(lambda: page.mouse.click(x + 2 * step, z))
    assert placed["spawns"][0]["area"] == {"x": 22, "z": 20, "w": 1, "h": 1}
    before = len(writes)
    page.mouse.move(x, z)
    page.mouse.down(button="middle")
    page.mouse.move(x + 4 * step, z)
    page.mouse.up(button="middle")
    page.locator("#game").click()
    game = ready_game(page)
    here = game.locator("#map-here")
    expect(game.locator("head > title")).to_have_js_property("text", "Game · RekindleMUD")
    expect(page.locator("#playtest")).to_have_attribute("aria-label", "Game")
    expect(page.locator("#playtest[title]")).to_have_count(0)
    expect(here).to_contain_text("20, 20")
    expect(game.locator("#log")).to_be_empty()
    expect(page.locator("#playtest")).to_be_focused()
    page.keyboard.press("c")
    game.locator("#details-tab").click()
    expect(game.locator("#skill-total")).to_have_text("0.0 / 500")
    expect(game.locator("#stat-total")).to_have_text("30 / 225")
    expect(game.locator("#skills select")).to_have_count(24)
    page.keyboard.press("Escape")
    expect(game.locator("#wardrobe")).to_be_hidden()
    page.keyboard.press("w")
    expect(here).to_contain_text("19, 19")
    page.locator("#stop-game").press("Escape")
    expect(game.locator("#settings")).to_be_visible()
    page.keyboard.press("Escape")
    expect(game.locator("#settings")).to_be_hidden()
    expect(here).to_contain_text("19, 19")
    check_cabin(page, game, here, output)
    ada = game.get_by_role("button", name="Talk to Ada the Baker")
    expect(ada).to_have_css("opacity", "0")
    game.locator("#profile").press("Shift+Tab")
    expect(ada).to_be_focused()
    expect(ada).to_have_css("opacity", "1")
    page.keyboard.press("Tab")
    expect(ada).to_have_css("opacity", "0")
    page.keyboard.press("Shift+Tab")
    page.keyboard.press("Enter")
    expect(game.locator("#log")).to_contain_text("Fresh bread")
    page.keyboard.press("F2")
    field = game.locator("#gm-input")
    expect(field).to_be_focused()
    field.fill("set skill ")
    expect(game.locator("#gm-options")).to_contain_text("self")
    field.fill("set skill self Magic Resistance 100")
    field.press("Enter")
    expect(game.locator("#log")).to_contain_text("[GM] Traveler changed your Magic Resistance from 0.0 to 100.0.")

    def set_leatherworking(rank):
        page.keyboard.press("F2")
        field.fill(f"set skill self Leatherworking {rank}")
        expect(game.locator("#gm-form button")).to_be_enabled()
        field.press("Enter")
        expect(game.locator("#log p").last).to_contain_text(f"to {rank:.1f}.")

    page.keyboard.press("k")
    expect(game.locator("#crafting")).to_be_visible()
    helm = game.locator("[data-recipe=leather_helm]")
    expect(helm).to_be_hidden()
    set_leatherworking(15)
    helm.click()
    expect(game.locator("#craft-skill")).to_have_text("Leatherworking 15.0 · 50% success")
    set_leatherworking(14.9)
    expect(helm).to_be_hidden()
    expect(game.locator("#recipes button[aria-pressed=true]")).to_be_visible()
    expect(game.locator("#craft-skill")).to_contain_text("Carpentry")
    page.keyboard.press("Escape")
    page.locator("#play-from").select_option("view")
    page.locator("#restart-game").click()
    ready_game(page)
    expect(here).to_contain_text("16, 20", timeout=15000)
    expect(game.locator("#log")).to_be_empty()
    game.get_by_role("button", name="World map").dblclick()
    expect(game.locator("#atlas")).to_be_visible()
    teleport = game.get_by_role("button", name="Teleport", exact=True)
    teleport.click()
    expect(teleport).to_have_attribute("aria-pressed", "true")
    page.keyboard.press("Escape")
    expect(game.locator("#atlas")).to_be_hidden()
    expect(game.locator("#settings")).to_be_hidden()
    page.keyboard.press("m")
    expect(teleport).to_have_attribute("aria-pressed", "false")
    teleport.click()
    chart = game.locator("#chart")
    box = chart.bounding_box()
    point = {"x": box["width"] * 35 / 41 + 0.1, "y": box["height"] * 5.5 / 41}
    chart.hover(position=point)
    expect(game.locator("#map-hint")).to_have_text("Teleport to 35, 5")
    chart.click(position=point)
    expect(game.locator("#atlas")).to_be_hidden()
    expect(here).to_have_text("You · 35, 5")
    page.keyboard.press("m")
    expect(teleport).to_have_attribute("aria-pressed", "false")
    game.locator("#recall").click()
    expect(here).to_contain_text("20, 20")
    expect(game.locator("#log p")).to_have_text(["You recall to Grassland."])
    page.keyboard.press("c")
    expect(game.locator("#contents [title], #equipment [title]")).to_have_count(0)
    game.locator("#contents [data-item=knife]").hover()
    expect(game.locator("#item-info strong")).to_have_text("Copper skinning knife")
    game.locator("#contents [data-item=axes]").focus()
    expect(game.locator("#item-info strong")).to_have_text("Copper axe")
    game.locator("#inventory-tab").focus()
    page.keyboard.press("ArrowRight")
    expect(game.get_by_role("tab", name="Stats & Skills")).to_be_focused()
    expect(game.get_by_role("progressbar", name="Magic Resistance", exact=True)).to_have_js_property("value", 0)
    page.keyboard.press("Escape")
    expect(game.locator("#wardrobe")).to_be_hidden()
    expect(game.locator("#profile")).to_be_focused()
    game.get_by_role("button", name="Expand log").click()
    page.keyboard.press("Escape")
    expect(game.locator("#journal.expanded")).to_have_count(0)
    check_frame_profile(page, game)
    exit_game(page, game)
    expect(page.locator("#board")).to_be_visible()
    assert len(writes) == before
    assert check_write(page.locator("#undo").click) == cabin
    assert check_write(page.locator("#undo").click) == GRASSLAND
    page.locator("#fit").click()
    page.locator("#play-from").select_option("spawn")
    page.locator("#zones").click()
    print("Editor Game walked, entered and left a cabin, talked, restarted and recalled without writes")


def check_great_hall(page, check_write, writes, x, z, step, output):
    page.locator('[data-tool="greathall"]').click()
    placed = check_write(lambda: page.mouse.click(x, z - 9 * step))
    assert placed["objects"] == [{"kind": "greathall", "x": 20, "z": 11}]
    before = len(writes)
    page.locator("#game").click()
    game = ready_game(page)
    here = game.locator("#map-here")
    floor = game.locator("#hall-floor")
    stairs = game.locator("#stairs")
    canvas = game.locator("#world")
    expect(stairs).to_be_hidden()
    page.keyboard.press("m")
    hall = game.get_by_role("button", name="Walk to Great hall")
    expect(hall).to_contain_text("20, 19")
    hall.click(button="right")
    expect(game.locator("#atlas")).to_be_hidden()
    wait_frame(canvas)
    box = canvas.bounding_box()
    cx, cy = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    tile = 44 * min(box["width"] / 870, box["height"] / 562)
    page.mouse.dblclick(cx + tile, cy - tile)
    expect(here).to_contain_text("20, 19")
    expect(game.locator("#log p").last).to_have_text("You open the door.")
    expect_no_door_controls(game)
    page.wait_for_timeout(750)
    page.mouse.click(cx + 3 * tile, cy - 2 * tile + (1 - 0.4) * tile / 2**0.5)

    def view_from_aisle():
        field = game.locator("#command")
        field.fill("go 20 12")
        field.press("Enter")
        expect(here).to_contain_text("20, 12")
        page.wait_for_timeout(750)
        wait_frame(canvas)
        return snapshot(page, cx, cy - 80, 240)

    expect(here).to_contain_text("21, 14")
    ground = view_from_aisle()
    expect(floor).to_have_text("Assembly hall")
    expect(stairs).to_contain_text("Upstairs")
    page.screenshot(path=output / "editor-assembly.png")
    stairs.click()
    expect(floor).to_have_text("Council chamber", timeout=10000)
    expect(here).to_contain_text("14, 8")
    expect(stairs).to_contain_text("Downstairs")
    expect_no_door_controls(game)
    upper = view_from_aisle()
    page.screenshot(path=output / "editor-council.png")
    _, changed = pixel_changes(page, [ground, upper], 20)
    assert changed > 0.12, ("The two rendered floors look identical", changed)
    stairs.click()
    expect(floor).to_have_text("Assembly hall", timeout=10000)
    expect(here).to_contain_text("14, 13")
    _, restored = pixel_changes(page, [ground, view_from_aisle()], 20)
    assert restored < 0.12, ("The assembly hall did not return", restored)
    page.mouse.click(cx - 3 * tile, cy + 3.5 * tile)
    expect(here).to_contain_text("20, 19")
    expect(stairs).to_be_hidden()
    expect(floor).to_be_hidden()
    exit_game(page, game)
    assert len(writes) == before
    assert check_write(page.locator("#undo").click) == GRASSLAND
    print("Editor Game climbed to the council chamber, restored the assembly hall and exited without writes.")


def check_weavery(page, check_write, writes, select, tile):
    select("weavery")
    hall = check_write(lambda: tile(0, -9))
    assert hall["objects"] == [{"kind": "weavery", "x": 20, "z": 11}]
    select("sheep")
    check_write(lambda: tile(0, 1))
    before = len(writes)
    page.locator("#game").click()
    game = ready_game(page)
    page.keyboard.press("k")
    game.locator("[data-recipe=yarn]").click()
    wool = game.locator('[data-ingredient="wool"]')
    expect(wool).to_have_text("No wool in your backpack.")
    expect(game.locator("button[data-ingredient=wool]")).to_have_count(0)
    expect(game.locator("#craft-site")).to_have_text("Loom required")
    expect(game.locator(".craft-actions button")).to_have_count(0)
    page.keyboard.press("Escape")
    page.keyboard.press("m")
    game.locator("#map-layer").select_option("Workshops")
    expect(game.locator('#map-pins [data-site="loom"]')).to_have_count(1)
    destination = game.get_by_role("button", name="Walk to Loom")
    expect(destination).to_contain_text("20, 17")
    destination.click()
    expect(game.locator("#map-here")).to_contain_text("20, 17")
    field = game.locator("#command")
    field.fill("open")
    field.press("Enter")
    expect(game.locator("#log p").last).to_have_text("You open the door.")
    field.fill("go 19 11")
    field.press("Enter")
    expect(game.locator("#map-here")).to_contain_text("19, 11")
    page.keyboard.press("k")
    game.locator("[data-recipe=yarn]").click()
    expect(game.locator("#craft-site")).to_have_text("Loom")
    page.keyboard.press("Escape")
    exit_game(page, game)
    assert len(writes) == before
    assert check_write(page.locator("#undo").click) == hall
    assert check_write(page.locator("#undo").click) == GRASSLAND
    print("Editor Game routed one loom pin to the weaving hall entrance and recognized the adjacent loom indoors.")


def check_chopping(page, check_write, writes, select, tile):
    select("axe")
    placed = check_write(lambda: tile(-1, 1))
    assert placed["axes"] == [{"x": 19, "z": 21}]
    select("tree")
    check_write(lambda: tile(1, -1))
    before = len(writes)
    with page.expect_websocket(lambda socket: socket.url.endswith("/playtest")) as connected:
        page.locator("#game").click()
    game = ready_game(page)

    def delta(action):
        with connected.value.expect_event("framereceived", lambda raw: json.loads(raw)["type"] == "delta") as frame:
            action()
        return json.loads(frame.value)

    def command(text):
        field = game.locator("#command")
        field.fill(text)
        return delta(lambda: field.press("Enter"))

    pickup = command("pickup")
    assert pickup["inventory"] == {"axes": 2, "knife": 1, "logs": 0}
    assert pickup["axes"] == {"remove": placed["axes"]}
    assert command("equip")["inventory"] == {"axes": 1, "knife": 1, "logs": 0}
    assert command("chop")["hands"][0][2] == {"x": 21, "z": 19, "hit": 1}
    progress = game.locator("#work-progress")
    expect(progress).to_have_text("Chopping wood")
    expect(progress).to_be_visible()
    assert delta(lambda: page.keyboard.press("Escape"))["hands"][0][2] is None
    expect(progress).to_be_hidden()
    expect(page.locator("#playtest")).to_be_focused()
    exit_game(page, game)
    assert len(writes) == before
    assert check_write(page.locator("#undo").click) == placed
    assert check_write(page.locator("#undo").click) == GRASSLAND
    print("Escape cancels chopping before it opens editor Game settings")


def check_terrain_controls(page, check_write, writes, x, z, step):
    corner = x + 3.5 * step, z - 1.5 * step

    def diagonal():
        count = len(writes)
        page.mouse.move(x + 3 * step, z - 2 * step)
        page.mouse.down()
        page.mouse.move(x + 4 * step, z - step)
        assert len(writes) == count
        return check_write(page.mouse.up)

    page.locator('[data-tool="d"]').click()
    page.locator('[data-mode="path"]').click()
    joined = diagonal()
    assert joined["joins"] == [{"x": 24, "z": 19, "mode": "nw-se"}]
    assert [row[23:25] for row in joined["terrain"][18:20]] == ["dg", "gd"]
    page.locator('[data-mode="corners"]').click()
    expect(page.locator("#sizes button:enabled")).to_have_count(0)
    page.locator('[data-corner="square"]').click()
    before = snapshot(page, *corner, 28)
    page.mouse.move(*corner)
    movement, _ = pixel_changes(page, [before, snapshot(page, *corner, 28)], 8)
    assert movement and len(writes) == 1
    square = check_write(lambda: page.mouse.click(*corner))
    assert square == {**joined, "joins": [{"x": 24, "z": 19, "mode": "square"}]}
    assert check_write(page.locator("#undo").click) == joined
    assert check_write(page.locator("#redo").click) == square
    page.reload()
    expect(page.locator("#undo")).to_be_disabled()
    page.locator('[data-mode="corners"]').click()
    page.locator('[data-corner="reset"]').click()
    automatic = check_write(lambda: page.mouse.click(*corner))
    assert automatic == {key: value for key, value in joined.items() if key != "joins"}
    page.locator('[data-tool="d"]').click()
    page.locator('[data-corner="join"]').click()
    assert check_write(lambda: page.mouse.click(*corner)) == joined
    page.locator('[data-tool="g"]').click()
    flipped = check_write(lambda: page.mouse.click(*corner))
    assert flipped == {**joined, "joins": [{"x": 24, "z": 19, "mode": "ne-sw"}]}
    assert check_write(lambda: page.mouse.click(*corner, button="right")) == automatic
    page.locator('[data-mode="auto"]').click()
    page.locator('[data-tool="g"]').click()
    assert diagonal() == GRASSLAND
    assert len(writes) == 9
    print("Path and corner edits persist through undo, redo and reload without saving previews")


def check_height_controls(page, check_write, writes, output):
    def corner(x, z):
        box = page.locator("#board").bounding_box()
        step = min(box["width"] - 78, box["height"] - 70) / 41
        return (box["x"] + box["width"] / 2 + (x - 20.5) * step,
                box["y"] + box["height"] / 2 + (z - 20.5) * step)

    original = page.viewport_size
    page.set_viewport_size({"width": 1440, "height": 900})
    page.reload()
    page.locator('[data-tool="w"]').click()
    check_write(lambda: page.mouse.click(*corner(13.5, 13.5)))
    page.locator('[data-tool="cabin"]').click()
    flat = check_write(lambda: page.mouse.click(*corner(25.5, 13.5)))
    page.locator('[data-go="ground-tools"]').click()
    height = page.locator('[data-layer="height"]')
    height.click()
    expect(page.locator("#direction:visible, [data-tool=erase]:visible, #terrain-modes:visible")).to_have_count(0)
    expect(page.locator("#height-step")).to_be_visible()
    target = page.locator("#height-target")
    expect(target).to_be_hidden()
    sizes = page.locator("#sizes")
    sizes.get_by_role("button", name="9", exact=True).click()
    before = len(writes)
    page.mouse.move(*corner(14, 24))
    page.mouse.down()
    page.mouse.move(*corner(19, 24), steps=8)
    page.mouse.move(*corner(14, 24))
    assert len(writes) == before
    raised = check_write(page.mouse.up)
    assert raised["heights"][24][14:20] == [0.25] * 6
    assert 0 < raised["heights"][21][17] < 0.25
    assert check_write(page.locator("#undo").click) == flat
    assert check_write(page.locator("#redo").click) == raised
    page.keyboard.down("Shift")
    lowered = check_write(lambda: page.mouse.click(*corner(17, 24)))
    page.keyboard.up("Shift")
    assert lowered["heights"][24][17] == 0
    assert check_write(page.locator("#undo").click) == raised

    before = len(writes)
    sizes.get_by_role("button", name="1", exact=True).click()
    page.mouse.click(*corner(13, 13))
    page.mouse.click(*corner(25, 13))
    page.mouse.click(*corner(25, 13), button="right")
    page.mouse.move(*corner(14, 24))
    page.mouse.down()
    page.mouse.move(*corner(19, 24))
    page.keyboard.press("Escape")
    page.mouse.up()
    page.keyboard.down("Alt")
    page.mouse.click(*corner(17, 24))
    page.keyboard.up("Alt")
    level = page.locator('[data-height="level"]')
    expect(level).to_have_attribute("aria-pressed", "true")
    assert float(target.input_value()) == 0.25 and len(writes) == before
    target.fill("1.25")
    leveled = check_write(lambda: page.mouse.click(*corner(25, 13)))
    assert leveled["objects"] == flat["objects"]
    assert all(row[23:29] == [1.25] * 6 for row in leveled["heights"][11:17])
    assert leveled["heights"][17][25:27] == [1.25] * 2

    before = len(writes)
    contours = page.locator("#contours")
    contours.uncheck()
    plain = snapshot(page, *corner(25, 13))
    contours.check()
    _, changed = pixel_changes(page, [plain, snapshot(page, *corner(25, 13))], 8)
    assert changed > 0.001, ("Contours missing", changed)
    page.mouse.move(*corner(25, 13))
    expect(page.locator("#location")).to_contain_text("1.25")
    page.screenshot(path=output / "editor-height.png")
    page.set_viewport_size({"width": 1024, "height": 640})
    for selector in ("#height-target", "#height-sample", "#contours", "#shapes", "#sizes"):
        expect(page.locator(selector)).to_be_in_viewport(ratio=1)
    page.screenshot(path=output / "editor-height-compact.png")
    page.locator("#preview").click()
    rendered_canvas(page, "#scene")
    page.keyboard.press("Escape")
    expect(page.locator("#board")).to_be_visible()
    expect(height).to_have_attribute("aria-pressed", "true")
    expect(level).to_have_attribute("aria-pressed", "true")
    page.reload()
    height.click()
    level.click()
    page.locator("#height-sample").click()
    page.mouse.click(*corner(25, 13))
    assert float(target.input_value()) == 1.25 and len(writes) == before
    page.locator('[data-layer="surface"]').click()
    expect(target).to_be_hidden()
    page.locator("#settings").click()
    page.locator("#blank").check()
    assert check_write(page.get_by_text("Apply changes").click) == GRASSLAND
    page.set_viewport_size(original)
    page.reload()
    expect(page.locator("#name")).to_have_text(GRASSLAND["name"])
    print("Height strokes, protection, sampling, preview and reload preserved the expected terrain")


def check_editor_startup(browser, url):
    page = browser.new_page()
    page.add_init_script("""{
        const request = GPU.prototype.requestAdapter
        GPU.prototype.requestAdapter = async function(options) {
            if (options?.powerPreference) return null
            return request.call(this)
        }
    }""")
    page.goto(url)
    page.locator("#preview").click()
    rendered_canvas(page, "#scene")
    page.add_init_script(HOLD_FIRST_FRAME)
    page.evaluate("""() => {
        document.addEventListener('load', function simulateSafariPlayMessage(event) {
            if (event.target.id !== 'playtest') return
            event.stopImmediatePropagation()
            const frame = event.target.contentWindow
            frame.dispatchEvent(new MessageEvent('message', {
                source: frame, origin: location.origin, data: {type: 'play'}
            }))
        }, true)
    }""")
    page.locator("#game").click()
    page.wait_for_function("() => !!document.querySelector('#playtest')?.contentWindow?.releaseFrame", timeout=30000)
    game = page.frame_locator("#playtest")
    settings = game.locator("#settings")
    try:
        notice = page.locator("#notice")
        expect(notice).to_be_visible()
        expect(notice).to_have_text("Starting game…")
        expect(game.locator("#game")).to_have_js_property("inert", True)
        page.locator("#game").press("Escape")
        expect(settings).to_be_hidden()
    finally:
        page.evaluate("() => document.querySelector('#playtest').contentWindow.releaseFrame()")
    ready_game(page)
    wait_frame(game.locator("#world"))
    expect(settings).to_be_hidden()
    page.locator("#game").press("Escape")
    expect(settings).to_be_visible()
    page.close()

    page = browser.new_page()
    page.route("**/preview.ts*", lambda route: route.abort())
    page.goto(url)
    page.locator("#preview").click()
    expect(page.locator("#notice")).to_contain_text("3D preview failed to load")
    expect(page.locator("#board")).to_be_visible()
    page.close()
    print("Preview and Game use the default WebGPU adapter when needed. Loading errors preserve Paint.")


def check_tanner(browser, url):
    stall = {"x": 19, "z": 15, "w": 1, "h": 1}
    world = dict(GRASSLAND, objects=[dict(kind="tanyard", x=20, z=14)],
                 spawns=[dict(kind="villager", name="Inga the Tanner", count=1, area=stall, range=stall)])
    page = browser.new_page()
    page.route(url + "/world", lambda route: route.fulfill(json=world))
    page.goto(url)
    page.locator("#game").click()
    game = ready_game(page)

    def gm(command):
        page.keyboard.press("F2")
        field = game.locator("#gm-input")
        field.fill(command)
        expect(game.locator("#gm-form button")).to_be_enabled()
        field.press("Enter")

    def command(text):
        field = game.locator("#command")
        field.fill(text)
        field.press("Enter")

    gm("add coins self 48")
    command("open")
    expect(game.locator("#log")).to_contain_text("You open the door.")
    command("go 21 14")
    expect(game.locator("#map-here")).to_contain_text("21, 14")
    command("talk Inga")
    leather = game.locator('[data-offer^="leather#"]')
    expect(leather).to_have_count(1)
    expect(leather).to_have_text("18 coins")
    for _ in range(2):
        leather.click()
        game.locator('[data-offer="thread"]').click()
    expect(game.locator("#balance")).to_have_text("0 coins")
    page.keyboard.press("Escape")
    page.keyboard.press("k")
    game.locator("[data-recipe=leather_gorget]").click()
    one = game.locator("#craft-rows .single")
    one.click()
    expect(game.locator("#log p").last).to_contain_text("Leather gorget ×")
    gm("set skill self Leatherworking 35")
    expect(game.locator("#craft-skill")).to_contain_text("100% success")
    one.click()
    expect(game.locator("#log p").last).to_contain_text("Leather gorget × 1 added to your backpack.")
    expect(game.locator("#craft-rows")).to_have_text("No leather in your backpack.")
    page.close()
    print("Editor Game bought deer leather and thread and made a gorget at the leather bench.")


def edit_map(browser, folder, output):
    path = write_world(folder, GRASSLAND)
    with editor(folder, path) as url:
        file_url = url + "/world"
        for unsupported in unsupported_pages(browser, url, configure=True):
            unsupported.locator("#game").click()
            expect(unsupported.locator("#notice")).to_contain_text("WebGPU")
            expect(unsupported.locator("#playtest")).to_have_count(0)
            expect(unsupported.locator("#paint")).to_have_attribute("aria-pressed", "true")
            unsupported.locator("#preview").click()
            expect(unsupported.locator("#notice")).to_be_visible()
            expect(unsupported.locator("#notice")).to_contain_text("WebGPU")
            expect(unsupported.locator("#scene")).to_be_hidden()
            expect(unsupported.locator("#board")).to_be_visible()
            unsupported.locator('[data-tool="d"]').click()
            with unsupported.expect_response(file_url) as paint:
                unsupported.locator("#board").click()
            assert paint.value.ok and json.loads(path.read_text())["terrain"][20][20] == "d"
            with unsupported.expect_response(file_url) as undo:
                unsupported.locator("#undo").click()
            assert undo.value.ok and json.loads(path.read_text()) == GRASSLAND
        print("All four WebGPU failures preserve 2D painting and undo without WebGL fallback")
        localhost = url.replace("127.0.0.1", "localhost")
        check_editor_startup(browser, localhost)
        check_tanner(browser, url)
        page = browser.new_page(viewport={"width": 1366, "height": 850}, device_scale_factor=2)
        check_height_api(page.request, localhost, path)
        assert page.request.post(url + "/playtest", headers={"Origin": localhost}).status == 403
        errors = []
        writes = []

        def writing(request):
            return request.url == file_url and request.method == "PUT"

        def check_write(action, status=200):
            before = len(writes)
            with page.expect_response(lambda response: writing(response.request)) as sent:
                action()
            response = sent.value
            assert response.status == status, response.text()
            assert len(writes) == before + 1
            current = json.loads(path.read_text())
            if status == 200:
                assert current == response.request.post_data_json
                assert response.headers["etag"] != response.request.headers["if-match"]
                expect(page.locator("#save-error")).to_be_hidden()
                expect(page.locator("body")).not_to_contain_text(
                    re.compile(r"\b(saved|saving)\b", re.I), use_inner_text=True
                )
            return current

        watch_gpu(page, errors)
        page.on("request", lambda request: writes.append(request) if writing(request) else None)
        page.set_default_timeout(10000)
        page.goto(url)
        expect(page).to_have_title("Map editor · RekindleMUD")
        expect(page.locator("#name")).to_have_text(GRASSLAND["name"])
        expect(page.locator("#status, #save")).to_have_count(0)
        expect(page.locator("#save-error")).to_be_hidden()
        page.screenshot(path=output / "editor.png")
        stale = browser.new_page()
        stale.on("pageerror", lambda error: errors.append(str(error)))
        stale.goto(url)
        expect(stale.locator("#name")).to_have_text(GRASSLAND["name"])
        page.bring_to_front()
        box = page.locator("#board").bounding_box()
        x, z = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        step = min(box["width"] - 78, box["height"] - 70) / 41

        def select(tool):
            page.locator(f'[data-tool="{tool}"]').click()

        def tile(dx, dz):
            page.mouse.click(x + step * dx, z + step * dz)

        check_terrain_controls(page, check_write, writes, x, z, step)
        check_game(page, check_write, writes, x, z, step, output)
        check_great_hall(page, check_write, writes, x, z, step, output)
        check_weavery(page, check_write, writes, select, tile)
        check_chopping(page, check_write, writes, select, tile)
        check_height_controls(page, check_write, writes, output)
        writes.clear()
        select("g")
        tile(3, 2)
        select("erase")
        tile(3, 2)
        select("spawn")
        tile(0, 0)
        page.locator("#settings").click()
        page.get_by_text("Apply changes").click()
        page.locator("#in").click()
        page.mouse.move(x, z)
        page.mouse.down(button="middle")
        page.mouse.move(x + 10, z + 20)
        page.mouse.up(button="middle")
        page.locator("#fit").click()
        select("w")
        tile(0, 0)
        expect(page.locator("#notice")).to_contain_text("spawn")
        assert page.locator("#notice").evaluate("el => getComputedStyle(el).pointerEvents === 'none'")
        assert not writes and json.loads(path.read_text()) == GRASSLAND
        page.get_by_role("button", name="3", exact=True).click()
        water = check_write(lambda: tile(5, -3))
        assert all(water["terrain"][row][24:27] == "www" for row in range(16, 19))
        page.get_by_role("button", name="1", exact=True).click()
        select("d")
        page.mouse.move(x - step * 7, z)
        page.mouse.down()
        page.mouse.move(x + step * 6, z, steps=3)
        assert len(writes) == 1 and json.loads(path.read_text()) == water
        road = check_write(page.mouse.up)
        assert road["terrain"][20][13:27] == "d" * 14
        select("tree")
        page.route(file_url, lambda route: route.fulfill(status=503, body="Write unavailable"), times=1)
        assert check_write(lambda: tile(-3, -2), 503) == road
        expect(page.locator("#save-error")).to_be_visible()
        expect(page.locator("#save-error")).to_contain_text("Write unavailable")
        expect(page.locator("#retry")).to_be_visible()
        planted = check_write(page.locator("#retry").click)
        assert planted["objects"] == [{"kind": "tree", "x": 17, "z": 18}]
        assert writes[-2].post_data_json == planted
        select("erase")
        assert check_write(lambda: tile(-3, -2)) == road
        with page.expect_response(lambda r: writing(r.request) and r.request.post_data_json == planted) as undo:
            with page.expect_response(lambda r: writing(r.request) and r.request.post_data_json == road) as redo:
                page.evaluate("""() => {
                    document.querySelector('#undo').click()
                    document.querySelector('#redo').click()
                }""")
        assert undo.value.status == redo.value.status == 200
        assert redo.value.request.headers["if-match"] == undo.value.headers["etag"]
        assert len(writes) == 7 and json.loads(path.read_text()) == road
        assert check_write(lambda: page.keyboard.press("Control+z")) == planted
        select("spawn")
        moved = check_write(lambda: tile(1, 0))
        assert moved["spawn"] == {"x": 21, "z": 20}
        page.locator("#settings").click()
        expect(page.locator("dialog").get_by_role("textbox")).to_have_count(1)
        page.locator("#title").fill("East field")
        page.locator("#width").fill("38")
        assert json.loads(path.read_text()) == moved
        world = check_write(page.get_by_text("Apply changes").click)
        assert world.keys() == GRASSLAND.keys() and world["name"] == "East field"
        assert world["terrain"] == [row[:38] for row in moved["terrain"]]
        assert world["spawn"] == moved["spawn"] and world["objects"] == planted["objects"]
        expect(page.locator("#name")).to_have_text("East field")
        page.locator("#preview").click()
        canvas = rendered_canvas(page, "#scene")
        page.screenshot(path=output / "editor-preview.png")
        check_preview_pan(page, canvas, x, z)
        lose_device(canvas)
        expect(page.locator("#notice")).to_contain_text("WebGPU device lost")
        expect(page.locator("#board")).to_be_visible()
        page.locator("#preview").click()
        rendered_canvas(page, "#scene")
        print("Editor restored 3D preview after losing its WebGPU device")
        page.locator("#paint").click()
        request = page.request
        headers = {"Origin": url, "If-Match": request.get(file_url).headers["etag"]}
        assert request.put(file_url, data={}, headers=headers).status == 400
        for origin in [localhost, "https://other.test"]:
            assert request.put(file_url, data=GRASSLAND, headers={**headers, "Origin": origin}).status == 403
        stale.locator("#settings").click()
        stale.locator("#title").fill("Stale edit")
        with stale.expect_response(lambda response: writing(response.request)) as conflict:
            stale.get_by_text("Apply changes").click()
        assert conflict.value.status == 409
        expect(stale.locator("#save-error")).to_be_visible()
        expect(stale.locator("#save-error")).to_contain_text("World changed on disk")
        expect(stale.locator("#retry")).to_be_hidden()
        assert json.loads(path.read_text()) == world
        stale.close()
        page.reload()
        expect(page.locator("#name")).to_have_text("East field")
        page.screenshot(path=output / "editor-reloaded.png")
        page.set_viewport_size({"width": 390, "height": 844})
        expect(page.locator("#preview")).to_be_in_viewport(ratio=1)
        assert page.locator("#board").bounding_box()["width"] >= 380
        page.screenshot(path=output / "editor-compact.png")
        page.locator("#preview").click()
        rendered_canvas(page, "#scene")
        page.locator("#paint").click()
        expect(page.locator("#board")).to_be_visible()
        check_preview_clouds(page, file_url)
        check_preview_zoom(page, file_url)
        assert len(writes) == 10 and json.loads(path.read_text()) == world
        assert not errors, errors
        page.close()
        print("Silent writes, one write per stroke, queued undo/redo, retry and stale edit rejection passed")
    return path, world
