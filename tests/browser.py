# /// script
# dependencies = ["playwright==1.66.0"]
# ///

import json
from pathlib import Path
import secrets
import shutil
import tempfile
import time

from playwright.sync_api import expect, sync_playwright

from editor import HOLD_FIRST_FRAME, edit_map, lose_device, pixel_changes, rendered_canvas, snapshot, unsupported_pages, wait_frame, watch_gpu
from staff_ui import check_staff
from fixture import GRASSLAND, GROVE, ROOT, reduce_state, serve, write_world

OUTPUT = ROOT / ".local" / "qa"
CHROME = Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")
COMPACT = {"width": 1024, "height": 640}
DYES = {dye["name"]: dye for dye in json.loads((ROOT / "data/clothing.json").read_text())}
GARMENTS = {"cloak": "Indigo", "shirt": "Moss", "pants": "Umber", "boots": "Walnut"}
OUTFIT = {slot: DYES[color]["ids"][slot] for slot, color in GARMENTS.items()}


def option(page, group, name):
    return page.get_by_role("radiogroup", name=group, exact=True).get_by_role("radio", name=name, exact=True)


def check_palette(page):
    columns = []
    for slot in GARMENTS:
        swatches = page.locator(f"#{slot} label").evaluate_all("""labels => labels.map(label => [
            label.title, label.style.getPropertyValue('--dye'), label.getBoundingClientRect().left
        ])""")
        assert [(name, color) for name, color, _ in swatches] == [(name, dye["color"]) for name, dye in DYES.items()]
        columns.append([x for _, _, x in swatches])
    assert all(row == columns[0] for row in columns)


def customize(player):
    page = player.page
    choices = {
        "Hair": "Topknot", "Hair color": "Wheat", "Facial hair": "Goatee", "Glasses": "Brass",
        **{slot.title(): color for slot, color in GARMENTS.items()},
    }
    expect(page.get_by_role("radiogroup", name="Figure", exact=True).get_by_role("radio")).to_have_count(2)
    for group, name in choices.items():
        option(page, group, name).check()
    option(page, "Figure", "Figure 1").press("ArrowRight")
    second = option(page, "Figure", "Figure 2")
    expect(second).to_be_checked()
    expect(second).to_be_focused()
    for group, name in choices.items():
        expect(option(page, group, name)).to_be_checked()
    page.keyboard.press("Tab")
    expect(page.get_by_role("radiogroup", name="Skin tone").get_by_role("radio", checked=True)).to_be_focused()
    portrait = option(page, "Preview", "Portrait")
    portrait.check()
    for figure in ("Figure 1", "Figure 2"):
        option(page, "Figure", figure).check()
        expect(portrait).to_be_checked()
    player.activate("Rotate left")
    player.activate("Rotate right")
    player.capture("creation-portrait")
    hood = page.get_by_role("checkbox", name="Hood up")
    hood.check()
    expect(page.get_by_text("Lower the hood to see hair.")).to_be_visible()
    expect(option(page, "Hair", "Topknot")).to_be_checked()
    hood.uncheck()
    option(page, "Boots", "Tan").check()
    expect(option(page, "Preview", "Full figure")).to_be_checked()
    option(page, "Boots", GARMENTS["boots"]).check()
    check_palette(page)
    viewport = page.viewport_size
    page.set_viewport_size(COMPACT)
    expect(page.locator("#creation")).to_be_in_viewport(ratio=1)
    check_palette(page)
    player.capture("compact-creation")
    page.set_viewport_size(viewport)


def check_unsupported(browser, url):
    for page in unsupported_pages(browser, url):
        expect(page.locator("#entering")).to_be_hidden()
        expect(page.locator("#auth-error")).to_be_visible()
        expect(page.locator("#auth-error")).to_contain_text("WebGPU")
        expect(page.locator("#login button[type=submit]")).to_be_disabled()
        expect(page.locator("#world")).to_be_hidden()
    print("Without WebGPU, an adapter or a device, login is disabled without WebGL fallback")


def check_loading(page, text):
    status = page.locator("#gate #portal #entering")
    expect(status).to_have_role("status")
    expect(status).to_have_text(text)
    expect(status).to_be_visible()
    expect(status).to_be_in_viewport(ratio=1)
    spinning = status.evaluate("""node => node.getAnimations({subtree: true})
        .some(animation => animation.playState === 'running' && animation.effect.getTiming().iterations === Infinity)""")
    assert spinning == page.evaluate("matchMedia('(prefers-reduced-motion: no-preference)').matches")


def check_connection(browser, url):
    page = browser.new_page(reduced_motion="no-preference")
    pending = []
    page.route("**/api/session", lambda route: pending.append(route))
    with page.expect_request("**/api/session"):
        page.goto(url)
    check_loading(page, "Connecting…")
    expect(page.locator("input[type=password]")).to_have_count(0)
    page.emulate_media(reduced_motion="reduce")
    check_loading(page, "Connecting…")
    pending[0].fulfill(status=503, body="Unavailable")
    expect(page.locator("#auth-error")).to_be_visible()
    expect(page.locator("#entering")).to_be_hidden()
    expect(page.locator("#login button[type=submit]")).to_be_enabled()
    page.close()


def check_update(browser, url):
    context = browser.new_context(base_url=url, viewport={"width": 1440, "height": 900})
    api = context.request
    credentials = {"email": "update@example.test", "password": secrets.token_urlsafe(18)}
    assert api.post("/api/register", data=credentials).ok
    page = context.new_page()
    writes = []
    page.on("request", lambda r: writes.append(r.url) if r.method == "POST" else None)
    page.goto("/")
    page.get_by_role("button", name="Create character in slot 3").click()
    page.get_by_label("Character name", exact=True).fill("Astrid")
    page.route("**/assets/game-*.js", lambda route: route.fulfill(status=404))
    page.route("**/healthz", lambda route: route.fulfill(status=503), times=1)
    page.get_by_role("button", name="Enter world").click()
    check_loading(page, "World temporarily offline. Retrying…")
    page.unroute("**/assets/game-*.js")
    for width, height in [(1440, 900), (1024, 640)]:
        page.set_viewport_size(dict(width=width, height=height))
        page.screenshot(path=OUTPUT / f"update-{width}.png")
    page.get_by_role("button", name="I understand").click()
    expect(page.locator("#player-name")).to_have_text("Astrid", timeout=30000)
    expect(page.locator("#game")).to_have_js_property("inert", False, timeout=30000)
    assert writes == [url + "/api/character"], writes
    assert page.evaluate("history.state") is None
    page.keyboard.press("Escape")
    page.get_by_role("button", name="Switch character").click()
    expect(page.locator("#roster")).to_be_visible()

    page.reload()
    enter = page.get_by_role("button", name="Enter world as Astrid")
    expect(enter).to_be_visible()
    page.route("**/assets/game-*.css", lambda route: route.fulfill(status=404), times=2)
    enter.click()
    expect(page.locator("#notice")).to_have_text("Game files unavailable")
    expect(page.locator("#reason")).not_to_contain_text("/assets/")
    page.screenshot(path=OUTPUT / "update-unavailable.png")
    page.get_by_role("button", name="Reload game").click()
    expect(page.locator("#alpha")).to_be_visible()
    page.reload()
    expect(enter).to_be_visible()

    page.route("**/api/session", lambda route: route.abort(), times=1)
    pending = []
    page.route("**/healthz", lambda route: pending.append(route), times=1)
    with page.expect_request("**/healthz"):
        enter.click()
    character = api.get("/api/session").json()["characters"][2]
    assert api.post("/api/character/delete", data=dict(slot=2, id=character["id"], name="Astrid")).ok
    pending[0].continue_()
    expect(page.locator("#roster-error")).to_contain_text("slot has changed")
    expect(page.locator("#alpha")).to_be_hidden()
    context.close()


def check_password_forms(browser, url):
    page = browser.new_page()
    page.goto(url)
    fields = page.locator("form input[autocomplete=username], form input[type=password]")

    def check_form(route, hints):
        form = page.locator(f'form[action="/api/{route}"]')
        expect(form).to_be_visible()
        expect(form).to_have_attribute("method", "post")
        assert fields.evaluate_all("inputs => inputs.map(i => [i.form.id, i.autocomplete])") == [
            [route, hint] for hint in ["username", *hints]
        ]

    check_form("login", ["current-password"])
    email = page.get_by_label("Email address", exact=True)
    password = page.get_by_label("Password", exact=True)
    email.fill("forms@example.test")
    password.fill(secrets.token_urlsafe(18))
    page.get_by_role("button", name="Create account").click()
    check_form("register", ["new-password", "new-password"])
    expect(email).to_have_value("forms@example.test")
    expect(password).to_have_value("")
    password.fill(secrets.token_urlsafe(18))
    confirm = page.get_by_label("Confirm password")
    confirm.fill("different")
    confirm.press("Enter")
    expect(page.locator("#auth-error")).to_have_text("The passwords do not match.")
    expect(confirm).to_be_focused()
    page.get_by_role("button", name="Sign in").click()
    check_form("login", ["current-password"])
    expect(password).to_have_value("")
    expect(email).to_be_focused()
    page.close()


def check_roster(page, names):
    expect(page.locator("#roster")).to_be_in_viewport(ratio=1)
    expect(page.locator("input[type=password]")).to_have_count(0)
    expect(page.locator("#slots").get_by_role("group")).to_have_count(4)
    expect(page.locator("#creation")).to_be_hidden()
    expect(page.locator("#game")).to_be_hidden()
    for index, name in enumerate(names, start=1):
        slot = page.get_by_role("group", name=f"Slot {index}", exact=True)
        action = "Enter world as " + name if name else f"Create character in slot {index}"
        expect(slot.get_by_role("button", name=action, exact=True)).to_be_in_viewport(ratio=1)
        expect(slot.get_by_role("button")).to_have_count(2 if name else 1)
        if name:
            expect(slot.get_by_role("button", name="Delete " + name, exact=True)).to_be_in_viewport(ratio=1)
    if any(names):
        expect(page.locator("#slots")).to_have_attribute("aria-busy", "false")
        previews = page.locator("#slots canvas")
        expect(previews).to_have_count(sum(bool(name) for name in names))
        assert previews.evaluate_all("""canvases => canvases.every(canvas => {
            const {width, height} = canvas
            const pixels = canvas.getContext('2d').getImageData(0, 0, width, height).data
            let count = 0
            for (let i = 0; i < width * height; i++) {
                if (!pixels[i * 4 + 3]) continue
                if (i < width || i >= width * (height - 1) || i % width === 0 || i % width === width - 1) return false
                count++
            }
            return count > width * height * 0.05
        })"""), "Blank or cropped character preview"


def check_slots(page, api, trial):
    def button(label):
        return page.get_by_role("button", name=label, exact=True)

    def switch():
        page.keyboard.press("Escape")
        button("Switch character").click()
        expect(page.locator("#roster")).to_be_visible()

    button("Back").click()
    fourth = button("Create character in slot 4")
    expect(fourth).to_be_focused()
    fourth.press("Home")
    expect(button("Create character in slot 1")).to_be_focused()
    page.keyboard.press("Enter")
    field = page.get_by_label("Character name", exact=True)
    expect(field).to_have_value("")
    long_name = "W" * 20
    assert api.post("/api/character", data=dict(trial, name=long_name, slot=0, style=3)).ok
    field.fill("Visitor")
    button("Enter world").click()
    expect(page.locator("#roster-error")).to_be_visible()
    check_roster(page, [long_name, None, None, None])

    page.get_by_role("group", name="Slot 4").click()
    field.fill("Edda")
    option(page, "Figure", "Figure 2").check()
    button("Enter world").click()
    button("I understand").click()
    expect(page.locator("#player-name")).to_have_text("Edda")
    expect(page.locator("#game")).to_have_js_property("inert", False, timeout=30000)
    page.keyboard.press("i")
    button("Unequip vermilion cloak").click()
    expect(button("Equip vermilion cloak")).to_be_visible()
    page.keyboard.press("Escape")
    switch()
    check_roster(page, [long_name, None, None, "Edda"])
    assert "cloak" not in api.get("/api/session").json()["characters"][3]["gear"]["clothes"]
    page.screenshot(path=OUTPUT / "desktop-compact-characters.png")

    page.get_by_role("group", name="Slot 1").click()
    expect(page.locator("#player-name")).to_have_text(long_name)
    expect(page.locator("#game")).to_have_js_property("inert", False, timeout=30000)
    page.keyboard.press("i")
    expect(page.locator("#contents button span")).to_have_text(["Copper axe", "Copper skinning knife"])
    expect(button("Unequip vermilion cloak")).to_be_visible()
    page.keyboard.press("Escape")
    for index, name in ((1, "Hagen"), (2, "Willow")):
        assert api.post("/api/character", data=dict(trial, slot=index, name=name, cloak=index)).ok
    switch()
    full = [long_name, "Hagen", "Willow", "Edda"]
    check_roster(page, full)
    page.screenshot(path=OUTPUT / "desktop-compact-full-roster.png")
    page.set_viewport_size({"width": 390, "height": 844})
    check_roster(page, full)
    page.screenshot(path=OUTPUT / "mobile-full-roster.png")
    page.set_viewport_size({"width": 1440, "height": 900})
    page.screenshot(path=OUTPUT / "desktop-full-roster.png")

    remove = button("Delete " + long_name)
    remove.click()
    dialog = page.get_by_role("dialog", name="Delete character?")
    expect(dialog).to_contain_text("slot 1")
    expect(button("Cancel")).to_be_focused()
    confirmation = dialog.get_by_label(f"Type {long_name} to confirm")
    confirmation.fill(long_name.lower())
    confirm = button("Delete character")
    expect(confirm).to_be_disabled()
    confirmation.fill(long_name)
    expect(confirm).to_be_enabled()
    confirmation.press("Enter")
    expect(dialog).to_be_visible()
    page.screenshot(path=OUTPUT / "desktop-delete-character.png")
    page.keyboard.press("Escape")
    expect(remove).to_be_focused()
    remove.click()
    expect(confirmation).to_have_value("")
    confirmation.fill(long_name)
    confirm.click()
    expect(button("Create character in slot 1")).to_be_focused()
    page.reload()
    remaining = [None, "Hagen", "Willow", "Edda"]
    check_roster(page, remaining)
    old = api.get("/api/session").json()["characters"][2]
    assert api.post("/api/character/delete", data=dict(slot=2, id=old["id"], name="Willow")).ok
    assert api.post("/api/character", data=dict(trial, slot=2, name="Willow")).ok
    button("Enter world as Willow").click()
    expect(page.locator("#roster-error")).to_be_visible()
    expect(page.locator("#alpha")).to_be_hidden()
    check_roster(page, remaining)
    button("Create character in slot 1").click()
    field.fill("Visitor")
    assert api.post("/api/logout", data={}).ok
    button("Enter world").click()
    expect(button("Sign in")).to_be_visible()
    expect(page.locator("#auth-error")).to_be_visible()
    print("Gapped slots, stale creation, switching, isolated equipment, name-confirmed deletion and expired sessions passed")


def check_account_boundaries(browser, url):
    context = browser.new_context(base_url=url)
    trial = {"slot": 3, "name": "rowan", "skin": 0, "style": 0, "cloak": 0}
    credentials = {"email": "rowan@example.test", "password": secrets.token_urlsafe(18)}
    api = context.request
    assert api.post("/api/login", data=credentials).status == 401
    assert api.post("/api/character", data=trial).status == 401
    credentials["email"] = "visitor@example.test"
    assert api.post("/api/register", data=credentials, headers={"Origin": "https://other.test"}).status == 403
    assert api.post("/api/register", data=credentials).status == 200
    invalid = {"figure": 2, "style": 7, "hair": 10, "facialHair": 6, "glasses": 3, "hood": 1,
               **{slot: len(DYES) for slot in GARMENTS}}
    for key, value in invalid.items():
        assert api.post("/api/character", data={**trial, key: value}).status == 400, key
    assert api.post("/api/character", data=trial).status == 409
    page = context.new_page()
    errors = []
    watch_gpu(page, errors)
    page.set_viewport_size(COMPACT)
    page.goto(url)
    check_roster(page, [None] * 4)
    page.get_by_role("button", name="Create character in slot 3").press("ArrowRight")
    expect(page.get_by_role("button", name="Create character in slot 4")).to_be_focused()
    page.keyboard.press("Enter")
    page.get_by_label("Character name", exact=True).fill(trial["name"])
    option(page, "Figure", "Figure 2").check()
    option(page, "Glasses", "Iron").check()
    page.get_by_role("button", name="Enter world").click()
    expect(page.locator("#character-error")).to_contain_text("already taken")
    expect(page.locator("#creation")).to_be_in_viewport(ratio=1)
    expect(option(page, "Figure", "Figure 2")).to_be_checked()
    expect(option(page, "Glasses", "Iron")).to_be_checked()
    page.screenshot(path=OUTPUT / "desktop-compact-name-error.png")
    check_slots(page, api, trial)
    expect(page.locator("#password")).to_have_value("")
    page.locator("#email").fill(credentials["email"])
    page.locator("#password").fill("wrong-password")
    page.locator("#password").press("Enter")
    expect(page.locator("#auth-error")).to_have_text("Incorrect email or password.")
    expect(page.locator("#password")).to_have_value("wrong-password")
    expect(page.locator("#login button[type=submit]")).to_be_enabled()
    assert not errors, errors
    context.close()
    print("Rejected incorrect password, unauthenticated creation, foreign origin and duplicate name")


class Player:
    def __init__(self, browser, url, name, password, mobile=False, world=GRASSLAND):
        self.name = name
        self.password = password
        self.mobile = mobile
        self.world = world
        self.received_world = False
        self.maps = []
        self.sockets = []
        self.errors = []
        self.state = {}
        self.lines = []
        self.device = "mobile" if mobile else "desktop"
        context = browser.new_context(
            viewport={"width": 390, "height": 844} if mobile else {"width": 1440, "height": 900},
            has_touch=mobile, is_mobile=mobile,
        )
        self.page = context.new_page()
        self.page.set_default_timeout(12000)
        watch_gpu(self.page, self.errors)
        self.page.on("console", lambda msg: self.errors.append(msg.text) if msg.type == "error" else None)
        self.page.on("response", self.record_map)
        self.page.on("websocket", self.connected)
        self.page.goto(url)
        expect(self.button("Sign in")).to_be_enabled()

    def record_map(self, response):
        if "/api/maps/" in response.url:
            self.maps.append(response)

    def connected(self, socket):
        self.sockets.append(socket)
        socket.on("framereceived", self.receive)

    def receive(self, payload):
        message = json.loads(payload)
        if message["type"] == "world":
            if self.received_world or not self.maps or message != {"type": "world", "cached": True}:
                self.errors.append("Unexpected map at connection startup")
            self.received_world = True
        elif message["type"] in ("state", "delta"):
            if not self.received_world:
                self.errors.append("Player state arrived before the map")
            self.state = reduce_state(self.state or None, message)
        elif message["type"] == "line":
            self.lines.append(message)

    def wait(self, condition, description, timeout=12):
        deadline = time.monotonic() + timeout
        while not self.state or not condition():
            if self.errors or time.monotonic() >= deadline:
                summary = {k: v for k, v in self.state.items() if k != "actors"}
                raise AssertionError((description, self.errors, summary, self.lines[-5:]))
            self.page.wait_for_timeout(50)
        print(self.name, description, flush=True)

    def position(self, name):
        for actor in self.state["actors"]:
            if actor["name"] == name:
                return actor["x"], actor["z"]
        return None

    def actor(self, name):
        return next(a for a in self.state["actors"] if a["name"] == name)

    def button(self, name):
        return self.page.get_by_role("button", name=name, exact=True)

    def activate(self, name):
        print(self.name, name, flush=True)
        button = self.button(name)
        if self.mobile:
            button.tap()
        else:
            button.click()

    def capture(self, stage):
        self.page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)))")
        self.page.evaluate("document.fonts.ready")
        self.page.screenshot(path=OUTPUT / f"{self.device}-{stage}.png", animations="disabled")
        assert self.page.evaluate("document.documentElement.scrollWidth <= innerWidth"), stage
        assert self.page.evaluate("""password =>
            ![document.body.innerText, location.href, JSON.stringify(localStorage),
              JSON.stringify(sessionStorage)].some(value => value.includes(password))
        """, self.password)
        assert not self.errors, self.errors

    def check_entering(self, text):
        page = self.page
        check_loading(page, text)
        expect(page.locator("#gate .brand")).to_be_visible()
        art = page.locator("#gate .landscape")
        expect(art).to_be_visible()
        assert "title.jpg" in art.evaluate("node => getComputedStyle(node).backgroundImage")
        for selector in ("#alpha", "#auth", "#roster", "#creation", "#gate footer", "#hud", "#world"):
            expect(page.locator(selector)).to_be_hidden()
        expect(page.locator("#game")).to_have_js_property("inert", True)
        visible = page.locator("#game *").evaluate_all("""nodes => nodes
            .filter(node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true }))
            .map(node => node.id || node.getAttribute("class") || node.localName)""")
        assert not visible, visible
        assert page.locator("#world").evaluate("canvas => canvas.clientWidth > 0 && canvas.clientHeight > 0")

    def check_ready(self):
        expect(self.page.locator("#world")).to_be_visible(timeout=30000)
        expect(self.page.locator("#entering")).to_be_hidden()
        expect(self.page.locator("#gate")).to_be_hidden()
        expect(self.page.locator("#game")).to_have_js_property("inert", False)
        expect(self.page.locator("#hud")).to_be_visible()

    def enter(self, create, nearby=None):
        alpha_copy = self.page.locator("#alpha-description").text_content()
        warning = self.page.locator("#signup-warning")
        expect(warning).to_be_hidden()
        if create:
            self.capture("login")
            expect(self.page).to_have_title("RekindleMUD")
            expect(self.page.locator("html")).to_have_css("overscroll-behavior-y", "none")
            expect(self.page.get_by_role("heading", name="RekindleMUD", exact=True)).to_be_in_viewport(ratio=1)
            expect(self.page.locator("#password + #reveal")).to_be_visible()
            self.activate("Create account")
            expect(warning).to_be_visible()
            expect(warning).to_contain_text("Early alpha")
            expect(warning).to_contain_text(alpha_copy)
            expect(self.button("Create account")).to_have_accessible_description(warning.text_content())
            self.capture("signup")
            if not self.mobile:
                viewport = self.page.viewport_size
                self.page.set_viewport_size(COMPACT)
                expect(self.page.locator("footer")).to_be_in_viewport(ratio=1)
                self.capture("compact-signup")
                self.page.set_viewport_size(viewport)
        self.page.get_by_label("Email address", exact=True).fill(f"{self.name}@example.test")
        self.page.get_by_label("Password", exact=True).fill(self.password)
        if create:
            confirm = self.page.get_by_label("Confirm password", exact=True)
            expect(self.page.locator("#repeat + #reveal")).to_be_visible()
            if not self.mobile:
                self.page.keyboard.press("Tab")
                expect(confirm).to_be_focused()
            confirm.fill(self.password)
        with self.page.expect_request(lambda r: r.is_navigation_request() and r.frame == self.page.main_frame) as navigation:
            self.activate("Create account" if create else "Sign in")
        assert navigation.value.method == "GET" and navigation.value.url == self.page.url
        if create:
            check_roster(self.page, [None] * 4)
            self.capture("empty-roster")
            assert not self.sockets and not self.maps
            self.activate("Create character in slot 1")
            self.page.get_by_label("Character name", exact=True).fill(self.name)
            expect(self.button("Enter world")).to_be_enabled()
            if not self.mobile:
                customize(self)
            expect(self.button("Enter world")).to_be_in_viewport(ratio=1)
            rendered_canvas(self.page, "#preview")
            self.capture("creation")
            self.activate("Enter world")
        else:
            check_roster(self.page, [self.name, None, None, None])
            assert not self.sockets and not self.maps
            self.activate("Enter world as " + self.name)
        alpha = self.page.get_by_role("dialog", name="Early alpha")
        expect(alpha).to_be_visible()
        expect(alpha).to_have_accessible_description(alpha_copy)
        expect(alpha).to_contain_text("wipe the database")
        expect(alpha).to_contain_text("try to preserve your account")
        expect(alpha).to_contain_text("lose your character and all progress")
        expect(self.page.locator("#game")).to_be_hidden()
        assert not self.received_world
        if create:
            self.capture("alpha")
            self.page.evaluate(HOLD_FIRST_FRAME)
        if self.mobile:
            self.activate("I understand")
        else:
            self.page.keyboard.press("Escape")
            expect(self.button("I understand")).to_be_focused()
            self.page.keyboard.press("Enter")
        expect(alpha).to_be_hidden()
        traveler = self.page.locator("#labels .nametag.traveler:not([hidden])")
        if create:
            self.page.wait_for_function("() => !!window.releaseFrame", timeout=30000)
            sent = []

            def record(raw):
                sent.append(json.loads(raw)["type"])

            socket = self.sockets[-1]
            socket.on("framesent", record)
            try:
                if nearby:
                    expect(traveler).to_have_text(nearby)
                self.check_entering(f"Entering {self.world['name']}…")
                for key in ("d", "i", "m"):
                    self.page.keyboard.press(key)
                expect(self.page.locator("dialog[open]")).to_have_count(0)
                expect(self.page.locator("#wardrobe")).to_have_js_property("hidden", True)
                self.capture("entering")
                assert set(sent) <= {"viewport"}, sent
            finally:
                socket.remove_listener("framesent", record)
                self.page.evaluate("() => window.releaseFrame()")
        self.check_ready()
        if nearby:
            expect(traveler).to_be_visible()
        self.wait(lambda: self.position(self.name) is not None, "joins " + self.world["name"])
        expect(self.page.locator("#player-name")).to_have_text(self.name)
        rendered_canvas(self.page, "#world")
        if not self.mobile:
            actor = self.actor(self.name)
            assert actor["gear"]["clothes"] == OUTFIT
            for key, value in dict(figure=1, style=3, hair=7, facialHair=3, glasses=2, **OUTFIT).items():
                assert actor[key] == value, key
        assert self.received_world and self.state["area"] == self.world["name"]
        assert len(self.maps) == 1 and self.maps[0].json() == {"type": "world", "world": self.world}
        expect(self.page.locator("#hud #area, #hud .flourish")).to_have_count(0)
        expect(self.page.locator("#hud nav")).to_have_count(0)
        expect(self.page.locator("#show-map canvas#minimap")).to_be_visible()
        expect(self.page.locator('#hud #backpack, #hud button[aria-label="Backpack"]')).to_have_count(0)
        expect(self.page.locator("#game #zoom, #game #closer, #game #farther")).to_have_count(0)
        if create:
            assert self.state["stats"] == {"str": 10, "int": 10, "dex": 10}
            assert self.state["skills"] and not any(self.state["skills"].values())
            if not self.mobile:
                assert self.position(self.name) == (20, 20)
            self.capture("grassland")

    def arrive(self, x, z):
        self.wait(lambda: self.position(self.name) == (x, z) and not self.state["goal"],
                  f"arrives at {x}, {z}")

    def show_map(self, keyboard=False):
        button = self.button("World map")
        if keyboard:
            self.button("Character").press("Tab")
            expect(button).to_be_focused()
            self.page.keyboard.press("Enter")
        elif self.mobile:
            button.tap()
            button.tap()
        else:
            button.dblclick()
        expect(self.page.locator("#atlas")).to_be_visible()
        expect(self.page.locator("#teleport")).to_be_hidden()
        expect(self.page.locator("#map-title")).to_have_text(self.world["name"])
        x, z = self.position(self.name)
        expect(self.page.locator("#map-here")).to_contain_text(f"{x}, {z}")
        chart = self.page.locator("#chart").bounding_box()
        marker = self.page.locator("#map-player").bounding_box()
        assert abs(marker["x"] + marker["width"] / 2 - chart["x"]
                   - (x + 0.5) * chart["width"] / len(self.world["terrain"][0])) < 2
        assert abs(marker["y"] + marker["height"] / 2 - chart["y"]
                   - (z + 0.5) * chart["height"] / len(self.world["terrain"])) < 2

    def pick_tile(self, x, z, blocked=False):
        chart = self.page.locator("#chart")
        box = chart.bounding_box()
        point = {
            "x": (x + 0.5) * box["width"] / len(self.world["terrain"][0]),
            "y": (z + 0.5) * box["height"] / len(self.world["terrain"]),
        }
        if self.mobile:
            chart.tap(position=point)
        else:
            chart.click(position=point)
        if blocked:
            expect(self.page.locator("#map-hint")).to_contain_text(f"Blocked at {x}, {z}")
            expect(self.page.locator("#atlas")).to_be_visible()
        else:
            expect(self.page.locator("#atlas")).to_be_hidden()
            self.arrive(x, z)

    def command(self, text):
        print(self.name, text, flush=True)
        command = self.page.locator("#command")
        command.fill(text)
        command.press("Enter")

    def say(self, listener, text):
        self.command(f"say {text}")
        expect(listener.page.locator("#log")).to_contain_text(text)
        print(self.name, "heard by", listener.name, flush=True)

    def check_labels(self):
        self.page.wait_for_function("""() => {
            const visible = node => node.checkVisibility({ opacityProperty: true, visibilityProperty: true })
            const nodes = [...document.querySelectorAll("#labels .speech, #labels .nametag")].filter(visible)
            if (nodes.filter(node => node.matches(".speech")).length !== 2) return false
            const boxes = nodes.map(node => node.getBoundingClientRect())
            return boxes.every((a, i) => boxes.slice(i + 1).every(b =>
                a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top))
        }""", timeout=3000)
        print(self.name, "sees two speech bubbles without overlapping labels")
        self.capture("chat")

    def open_another_tab(self):
        duplicate = self.page.context.new_page()
        watch_gpu(duplicate, self.errors)
        duplicate.goto(self.page.url)
        check_roster(duplicate, [self.name, None, None, None])
        expect(self.page.locator("#disconnected")).to_be_hidden()
        duplicate.get_by_role("button", name="Enter world as " + self.name).click()
        expect(duplicate.get_by_role("dialog", name="Early alpha")).to_be_visible()
        expect(self.page.locator("#disconnected")).to_be_hidden()
        duplicate.get_by_role("button", name="I understand").click()
        expect(duplicate.locator("#world")).to_be_visible(timeout=30000)
        expect(self.page.locator("#notice")).to_have_text("Open in another tab")
        self.state = {}
        self.received_world = False
        self.activate("Reconnect")
        self.check_ready()
        self.wait(lambda: self.position(self.name) is not None, "resumes after tab replacement")
        transfers = self.page.evaluate("""() => performance.getEntriesByType('resource')
            .filter(e => e.name.includes('/api/maps/')).map(e => e.transferSize)""")
        assert len(transfers) == 2 and transfers[0] > 0 and transfers[1] == 0, transfers
        expect(duplicate.locator("#notice")).to_have_text("Open in another tab")
        duplicate.get_by_role("button", name="Characters", exact=True).click()
        check_roster(duplicate, [self.name, None, None, None])
        duplicate.close()
        assert not self.sockets[-1].is_closed()
        expect(self.page.locator("#disconnected")).to_be_hidden()

    def recover_device(self):
        position = self.position(self.name)
        canvas = self.page.locator("#world")
        connections = len(self.sockets)
        lose_device(canvas)
        expect(self.page.locator("#reason")).to_contain_text("WebGPU device lost")
        self.state = {}
        self.received_world = False
        self.maps.clear()
        self.page.route("**/api/maps/*", lambda route: None, times=1)
        with self.page.expect_request("**/api/maps/*") as loading:
            self.activate("Reconnect")
        self.check_entering("Loading map…")
        assert not self.received_world
        self.page.wait_for_function("() => !!document.querySelector('#world').getContext('webgpu').getConfiguration()")
        with self.page.expect_event("requestfailed", lambda request: request.url == loading.value.url, timeout=5000):
            lose_device(canvas)
        expect(self.page.locator("#disconnected")).to_be_visible()
        expect(self.page.locator("#reason")).to_contain_text("WebGPU device lost")
        expect(self.page.locator("#entering")).to_be_hidden()
        assert len(self.sockets) == connections
        stale = {"type": "world", "world": dict(self.world, name="Stale map")}
        self.page.route("**/api/maps/*", lambda route: route.fulfill(json=stale), times=1)
        self.activate("Reconnect")
        self.check_ready()
        assert len(self.sockets) == connections + 1
        self.arrive(*position)
        assert [r.json() for r in self.maps] == [stale, {"type": "world", "world": self.world}]
        assert self.state["area"] == self.world["name"]
        expect(self.page.locator("#disconnected")).to_be_hidden()
        rendered_canvas(self.page, "#world")
        print("Reconnected at the same position after WebGPU device loss")

    def close(self):
        self.page.context.close()
        assert not self.errors, self.errors


def check_fixed_camera(player, other):
    page = player.page
    tag = page.locator("#labels .nametag").filter(has_text=other.name)
    expect(tag).to_be_visible()
    position = player.position(player.name)
    minimap = page.locator("#minimap")

    def view():
        wait_frame(page.locator("#world"))
        return tag.bounding_box(), minimap.evaluate("canvas => canvas.toDataURL()")

    initial = view()
    if player.mobile:
        session = page.context.new_cdp_session(page)
        for event, xs in (("touchStart", (165, 225)), ("touchMove", (95, 295)), ("touchEnd", ())):
            points = [{"x": x, "y": 490, "id": i} for i, x in enumerate(xs)]
            session.send("Input.dispatchTouchEvent", {"type": event, "touchPoints": points})
        session.detach()
        page.wait_for_timeout(500)
        assert view() == initial, "Pinching changed the camera or minimap"
    else:
        page.mouse.move(720, 450)
        for delta in (-150, 150):
            page.mouse.wheel(0, delta)
            assert view() == initial, "Scrolling changed the camera or minimap"
        for key in ("+", "-", "="):
            page.keyboard.press(key)
            assert view() == initial, f"{key} changed the camera or minimap"
    assert player.position(player.name) == position and not player.state["goal"]
    print(player.device, "keeps the game camera and minimap fixed")


def check_pointer(player):
    page = player.page
    x, y = page.viewport_size["width"] // 2, page.viewport_size["height"] // 2
    page.wait_for_timeout(player.actor("Finch")["step_ms"])
    canvas = page.locator("#world")

    def tile_snapshot(offset):
        page.mouse.move(x + offset, y + 50)
        wait_frame(canvas)
        return snapshot(page, x + 140, y + 50, 94)

    page.emulate_media(reduced_motion="reduce")
    try:
        before = tile_snapshot(-140)
        hovered = tile_snapshot(140)
        after = tile_snapshot(-140)
    finally:
        page.emulate_media(reduced_motion="null")
    _, highlighted = pixel_changes(page, [before, hovered], 16)
    _, residual = pixel_changes(page, [before, after], 16)
    assert highlighted > 0.005 and residual < highlighted / 4, (highlighted, residual)
    print("A hovered tile gains a visible outline that clears on pointer exit")
    a, b = player.position(player.name)
    page.mouse.click(x, y + 100)
    player.wait(lambda: player.position(player.name) == (a + 1, b + 1), "walks to a clicked tile")
    goals = []

    def track_goal(payload):
        goal = json.loads(payload).get("goal")
        if goal:
            goals.append(goal)

    socket = player.sockets[-1]
    socket.on("framereceived", track_goal)
    page.mouse.move(x + 90, y)
    page.mouse.down(button="right")
    player.wait(lambda: player.position(player.name)[0] >= a + 2, "follows the held right button")
    page.mouse.up(button="right")
    player.wait(lambda: not player.state["goal"], "stops on release")
    stopped = player.position(player.name)
    page.wait_for_timeout(500)
    assert player.position(player.name) == stopped
    page.keyboard.down("a")
    player.wait(lambda: player.position(player.name)[0] <= stopped[0] - 2, "walks with A")
    page.keyboard.up("a")
    socket.remove_listener("framereceived", track_goal)
    assert not goals, ("Direct movement displayed destinations", goals)


def check_character(player):
    page = player.page
    key = page.keyboard.press
    profile = player.button("Character")
    panel = page.locator("#wardrobe")
    inventory = panel.get_by_role("tab", name="Inventory", exact=True)
    details = panel.get_by_role("tab", name="Stats & Skills", exact=True)

    expect(profile).to_have_text(player.name)
    vitals = player.state["vitals"]
    for name, amount, limit in (
        ("health", vitals["hp"], vitals["max_hp"]),
        ("stamina", player.state["stamina"], player.state["max_stamina"]),
    ):
        gauge = profile.locator("#" + name)
        expect(gauge).to_be_visible()
        expect(gauge).to_have_attribute("aria-valuenow", str(amount))
        expect(gauge).to_have_attribute("aria-valuemax", str(limit))
    expect(page.locator("#attributes")).to_have_count(0)
    emblem = profile.locator("img")
    expect(emblem).to_be_visible()
    assert emblem.evaluate("img => img.complete && img.naturalWidth > 0")
    badge = profile.bounding_box()
    player.activate("Character")
    expect(panel).to_be_visible()
    origin = panel.bounding_box()
    assert abs(origin["x"] - badge["x"]) < 1
    assert origin["y"] >= badge["y"] + badge["height"]

    def check_inventory():
        expect(inventory).to_be_focused()
        assert panel.bounding_box() == origin
        expect(inventory).to_have_attribute("aria-selected", "true")
        expect(panel.locator("#inventory-pane")).to_be_visible()
        expect(panel.locator("#details-pane")).to_be_hidden()
        expect(panel.locator("#paper-doll")).to_be_visible()
        expect(panel.locator("#pack")).to_be_visible()

    expect(page.locator("#sheet, :modal")).to_have_count(0)
    expect(panel.locator("#character-tabs")).to_have_attribute("role", "tablist")
    expect(panel.locator('[role="tabpanel"]')).to_have_count(2)
    check_inventory()
    rendered_canvas(page, "#doll")
    player.capture("character-inventory")
    if not player.mobile:
        size = page.viewport_size
        page.set_viewport_size(COMPACT)
        expect(page.locator("#log .global")).to_be_visible()
        player.capture("compact-chat-inventory")
        page.set_viewport_size(size)
    if player.mobile:
        details.tap()
    else:
        details.click()
    expect(details).to_have_attribute("aria-selected", "true")
    expect(panel.locator("#inventory-pane")).to_be_hidden()
    expect(panel.locator("#details-pane")).to_be_visible()
    expect(panel.locator("#stats b")).to_have_text(["10", "10", "10"])
    expect(panel.locator("#skills progress")).to_have_count(len(player.state["skills"]))
    player.capture("character")
    if player.mobile:
        panel.locator("#close-pack").tap()
        expect(panel).to_be_hidden()
        player.activate("Character")
        check_inventory()
        panel.locator("#close-pack").tap()
        expect(panel).to_be_hidden()
        return

    handle = panel.locator("header").bounding_box()
    x, y = handle["x"] + 16, handle["y"] + 16
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 200, y + 80, steps=8)
    page.mouse.up()
    moved = panel.bounding_box()
    assert moved["x"] > origin["x"] + 190 and moved["y"] > origin["y"] + 70
    inventory.click()
    expect(inventory).to_have_attribute("aria-selected", "true")
    assert panel.bounding_box() == moved
    key("Escape")
    expect(panel).to_be_hidden()
    expect(profile).to_be_focused()
    key("c")
    check_inventory()
    position = player.position(player.name)
    for press, tab in (
        ("ArrowRight", details), ("ArrowLeft", inventory),
        ("ArrowDown", details), ("ArrowUp", inventory),
        ("End", details), ("Home", inventory),
    ):
        key(press)
        expect(tab).to_be_focused()
        expect(tab).to_have_attribute("aria-selected", "true")
    key("c")
    expect(panel).to_be_hidden()
    key("i")
    check_inventory()
    key("i")
    expect(panel).to_be_hidden()
    key("b")
    expect(panel).to_be_hidden()
    assert player.position(player.name) == position and not player.state["goal"]


def check_clothing(player, peer):
    page = player.page
    page.keyboard.press("i")
    rendered_canvas(page, "#doll")
    expect(page.locator("#contents button span")).to_have_text(["Copper axe", "Copper skinning knife"])
    doll = page.locator("#doll")
    box = doll.bounding_box()

    def sample():
        wait_frame(doll)
        return snapshot(page, box["x"] + box["width"] / 2, box["y"] + box["height"] / 2, 100)

    dressed = sample()
    for slot, color in GARMENTS.items():
        name = f"{color.lower()} {slot}"
        worn = player.button("Unequip " + name)
        packed = player.button("Equip " + name)
        icon = worn.locator("svg")
        expect(icon).to_be_in_viewport(ratio=1)
        assert icon.evaluate("svg => svg.getBBox().width > 0")
        rgb = bytes.fromhex(DYES[color]["color"][1:])
        dye = f"rgb({rgb[0]}, {rgb[1]}, {rgb[2]})"
        expect(icon).to_have_css("color", dye)
        if slot == "cloak":
            worn.drag_to(page.locator("#contents"))
        elif slot == "shirt":
            worn.press("Enter")
            expect(packed).to_be_focused()
        else:
            worn.click()
        expect(player.button("Empty " + slot)).to_be_disabled()
        expect(packed).to_be_in_viewport(ratio=1)
        expect(packed.locator("svg")).to_have_css("color", dye)
    peer.wait(lambda: peer.actor(player.name)["gear"]["clothes"] == {}, "sees starter clothes removed")
    assert player.state["inventory"] == {"axes": 1, "knife": 1, "logs": 0, **{f"{k}:{v}": 1 for k, v in OUTFIT.items()}}
    assert peer.state["inventory"] == {"axes": 1, "knife": 1, "logs": 0}
    _, changed = pixel_changes(page, [dressed, sample()], 30)
    assert changed > 0.05, ("Clothing did not change on the paper doll", changed)
    player.capture("clothes-packed")
    viewport = page.viewport_size
    page.set_viewport_size(COMPACT)
    expect(page.locator("#wardrobe")).to_be_in_viewport(ratio=1)
    player.capture("compact-clothes-packed")
    for slot, color in GARMENTS.items():
        name = f"{color.lower()} {slot}"
        packed = player.button("Equip " + name)
        if slot == "boots":
            packed.drag_to(doll)
        else:
            packed.click()
        expect(player.button("Unequip " + name)).to_be_in_viewport(ratio=1)
    peer.wait(lambda: peer.actor(player.name)["gear"]["clothes"] == OUTFIT, "sees every dye restored")
    expect(page.locator("#contents button span")).to_have_text(["Copper axe", "Copper skinning knife"])
    player.capture("compact-clothes-worn")
    page.set_viewport_size(viewport)
    page.keyboard.press("Escape")


def check_controls(player):
    page = player.page
    player.activate("Expand log")
    expect(page.locator("#journal.expanded")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#journal.expanded")).to_be_hidden()
    page.keyboard.press("Enter")
    entry = page.locator("#command")
    expect(entry).to_be_focused()
    entry.press("ArrowUp")
    expect(entry).to_have_value("/global Copper for sale at the market")
    entry.press("ArrowUp")
    expect(entry).to_have_value("say Can you hear me?")
    entry.press("Escape")
    expect(page.locator("#settings")).to_be_hidden()
    player.button("World map").click()
    expect(page.locator("#atlas")).to_be_hidden()
    player.show_map(keyboard=True)
    page.keyboard.press("Escape")
    expect(page.locator("#atlas")).to_be_hidden()
    page.keyboard.press("m")
    expect(page.locator("#atlas")).to_be_visible()
    page.keyboard.press("m")
    expect(page.locator("#atlas")).to_be_hidden()
    page.keyboard.press("?")
    expect(page.locator("#guide")).to_be_hidden()


def check_settings(player):
    page = player.page
    settings = page.locator("#settings")
    slider = settings.locator("#volume")
    position = player.position(player.name)
    expect(settings).to_be_hidden()
    page.keyboard.press("Escape")
    expect(settings).to_be_visible()
    expect(player.button("Log out")).to_be_visible()
    expect(player.button("Switch character")).to_be_visible()
    if not player.mobile:
        player.activate("Enter fullscreen")
        expect(player.button("Exit fullscreen")).to_be_visible()
        assert page.evaluate("document.fullscreenElement === document.documentElement")
        player.activate("Exit fullscreen")
        expect(player.button("Enter fullscreen")).to_be_visible()
        assert page.evaluate("document.fullscreenElement === null")
        player.button("Enter fullscreen").press("Enter")
        expect(player.button("Exit fullscreen")).to_be_visible()
        page.evaluate("document.exitFullscreen()")
        expect(player.button("Enter fullscreen")).to_be_visible()
    expect(slider).to_have_value("0")
    slider.fill("38")
    slider.press("ArrowLeft")
    expect(slider).to_have_value("37")
    expect(settings.locator("#volume-value")).to_have_text("37%")
    player.capture("settings")
    player.activate("Mute sound")
    expect(slider).to_have_value("0")
    player.activate("Enable sound")
    expect(slider).to_have_value("37")
    slider.press("Home")
    expect(slider).to_have_value("0")
    expect(player.button("Enable sound")).to_be_visible()
    player.activate("How to play")
    expect(page.locator("#guide")).to_be_visible()
    page.keyboard.press("Escape")
    expect(page.locator("#guide")).to_be_hidden()
    expect(settings).to_be_visible()
    page.keyboard.press("Escape")
    expect(settings).to_be_hidden()
    if not player.mobile:
        player.button("World map").click(button="right")
        expect(settings).to_be_visible()
        settings.get_by_role("heading").click(button="right")
        expect(settings).to_be_hidden()
    assert player.position(player.name) == position and not player.state["goal"]


def check_journal(player, sender):
    page = player.page
    log = page.locator("#log")
    form = page.locator("#composer")
    entry = page.locator("#command")

    def hidden():
        expect(log).to_be_hidden()
        expect(form).to_be_hidden()
        expect(player.button("Show journal")).to_have_attribute("aria-expanded", "false")

    expect(player.button("Expand log")).to_have_attribute("aria-expanded", "false")
    expect(player.button("Hide journal")).to_have_attribute("aria-expanded", "true")
    expect(log).to_be_visible()
    expect(form).to_be_visible()
    player.activate("Hide journal")
    hidden()
    message = f"Welcome back, {player.name}."
    sender.say(player, message)
    hidden()
    player.capture("journal-hidden")
    if not player.mobile:
        for key, prefix in (("Enter", ""), ("/", "/")):
            page.keyboard.press(key)
            expect(entry).to_be_focused()
            expect(entry).to_have_value(prefix)
            entry.fill("Unsent reply")
            entry.press("Escape")
            hidden()
    player.activate("Show journal")
    expect(player.button("Expand log")).to_have_attribute("aria-expanded", "false")
    expect(entry).to_be_visible()
    expect(entry).to_have_value("")
    expect(log).to_be_visible()
    expect(log).to_contain_text("Can you hear me?")
    expect(log).to_contain_text(message)
    player.capture("journal-compact")
    player.activate("Expand log")
    player.activate("Character")
    expect(page.locator("#wardrobe")).to_be_visible()
    expect(player.button("Expand log")).to_have_attribute("aria-expanded", "false")
    player.activate("Expand log")
    expect(page.locator("#wardrobe")).to_be_hidden()
    expect(player.button("Collapse log")).to_have_attribute("aria-expanded", "true")
    player.capture("journal-expanded")
    entry.fill("Keep this draft")
    player.activate("Hide journal")
    hidden()
    player.activate("Show journal")
    expect(player.button("Expand log")).to_have_attribute("aria-expanded", "false")
    expect(entry).to_have_value("Keep this draft")
    entry.press("Escape")


def check_mobile(player):
    page = player.page
    page.set_viewport_size({"width": 375, "height": 667})
    player.show_map()
    player.capture("map")
    player.pick_tile(17, 18)
    page.set_viewport_size({"width": 844, "height": 390})
    player.show_map()
    player.capture("landscape-map")
    page.keyboard.press("Escape")
    page.set_viewport_size({"width": 390, "height": 844})
    player.capture("walk")


def check_grove(browser, folder, password):
    path = write_world(folder, GROVE)
    with serve(folder, path) as url:
        visitor = Player(browser, url, "Rowan", password, world=GROVE)
        visitor.enter(create=False)
        visitor.arrive(8, 6)
        visitor.page.mouse.click(755, 535)
        expect(visitor.page.locator("#alerts")).to_be_empty()
        log = visitor.page.locator("#log")
        expect(log).to_be_empty()
        visitor.capture("grove")
        minimap = visitor.page.locator("#minimap")
        start = minimap.evaluate("canvas => canvas.toDataURL()")
        visitor.show_map()
        visitor.capture("grove-map")
        visitor.pick_tile(9, 6, blocked=True)
        for obstacle in GROVE["objects"]:
            visitor.pick_tile(obstacle["x"], obstacle["z"], blocked=True)
        visitor.pick_tile(13, 6)
        visitor.wait(lambda: minimap.evaluate("canvas => canvas.toDataURL()") != start,
                     "sees the minimap update after walking")
        visitor.show_map()
        visitor.activate("Recall")
        visitor.arrive(8, 6)
        confirmation = f"You recall to {GROVE['name']}."
        expect(log.locator("p")).to_have_text([confirmation])
        visitor.command("look")
        expect(log.locator("p")).to_have_text([confirmation, "No villagers nearby."])
        visitor.show_map()
        chart = visitor.page.locator("#chart")
        chart.press("ArrowLeft")
        chart.press("Enter")
        visitor.arrive(7, 6)
        visitor.close()


def check_shadow_edge(page):
    ira = page.locator('#labels button[aria-label="Talk to Ira the Smith"]')

    def shadow(width, labels):
        page.set_viewport_size({"width": width, "height": 900})
        expect(ira).to_have_count(labels)
        wait_frame(page.locator("#world"))
        return snapshot(page, width // 2 + 780, 550, 112)

    page.emulate_media(reduced_motion="reduce")
    try:
        outside = shadow(1680, 0)
        inside = shadow(1704, 1)
        back = shadow(1680, 0)
    finally:
        page.emulate_media(reduced_motion="null")
    _, changed = pixel_changes(page, [outside, inside, back], 20)
    assert changed < 0.02, changed
    print("The same patch of ground stays shaded across the villager targeting boundary")


def check_villagers(browser, folder, password):
    def villager(name, x, z):
        tile = {"x": x, "z": z, "w": 1, "h": 1}
        return {"kind": "villager", "name": name, "count": 1, "area": tile, "range": tile}

    village = dict(GRASSLAND, name="Village", objects=[
        {"kind": "loom", "x": 23, "z": 20},
    ], spawns=[
        villager("Ada the Baker", 18, 22), villager("Cal the Trader", 22, 18),
        dict(villager("Flock", 23, 22), kind="sheep"),
        villager("Nell the Ranger", 11, 29),
        villager("Ira the Smith", 33, 7), villager("Tor the Weaver", 35, 5),
    ])
    with serve(folder, write_world(folder, village)) as url:
        for mobile in (False, True):
            player = Player(browser, url, "Rowan", password, mobile=mobile, world=village)
            player.enter(create=False)
            player.arrive(20, 20)
            page = player.page
            ada = player.button("Talk to Ada the Baker")
            cal = player.button("Talk to Cal the Trader")
            for tag in (ada, cal):
                expect(tag).to_have_css("opacity", "0")
                expect(tag).to_have_css("pointer-events", "none")
            player.capture("villagers")
            nell_tag = page.locator('#labels button[aria-label="Talk to Nell the Ranger"]')
            assert player.position("Nell the Ranger") == (11, 29)
            if mobile:
                expect(nell_tag).to_have_count(0)
                page.touchscreen.tap(306, 422)
            else:
                expect(nell_tag).to_have_count(1)
                check_shadow_edge(page)
                page.set_viewport_size({"width": 2560, "height": 1440})
                expect(page.locator('#labels button[aria-label="Talk to Ira the Smith"]')).to_have_count(1)
                assert player.position("Tor the Weaver") == (35, 5)
                expect(page.locator('#labels button[aria-label="Talk to Tor the Weaver"]')).to_have_count(0)
                player.command("look Ira")
                expect(page.locator("#log")).to_contain_text("Ira the Smith is at (33, 7)")
                page.set_viewport_size({"width": 512, "height": 900})
                expect(nell_tag).to_have_count(0)
                player.command("look Nell")
                expect(page.locator("#log")).to_contain_text("You see no one by that name.")
                page.set_viewport_size({"width": 1440, "height": 900})
                expect(nell_tag).to_have_count(1)
                player.command("look Nell")
                expect(page.locator("#log")).to_contain_text("Nell the Ranger is at (11, 29)")
                player.activate("Hide journal")
                nell = player.button("Talk to Nell the Ranger")
                expect(nell).to_have_css("opacity", "0")
                page.mouse.move(86, 450)
                expect(nell).to_have_css("opacity", "1")
                player.capture("villager-edge")
                page.mouse.move(580, 450)
                expect(nell).to_have_css("opacity", "0")
                expect(ada).to_have_css("opacity", "1")
                expect(cal).to_have_css("opacity", "0")
                page.mouse.move(860, 450)
                expect(ada).to_have_css("opacity", "0")
                expect(cal).to_have_css("opacity", "1")
                player.capture("villager-hover")
                page.mouse.move(860, 600)
                expect(cal).to_have_css("opacity", "0")
                page.mouse.move(860, 450)
                expect(cal).to_have_css("opacity", "1")
                box = cal.bounding_box()
                page.mouse.move(860, box["y"] + box["height"] / 2, steps=12)
                expect(cal).to_have_css("opacity", "1")
                cal.click()
                page.mouse.move(860, 600)
            shop = page.get_by_role("dialog", name="Cal the Trader", exact=True)
            expect(shop).to_be_visible()
            expect(page.locator("#log .resident strong")).to_have_text("Cal the Trader")
            expect(page.locator("#log .resident")).to_contain_text("For metalwork")
            expect(page.locator("#labels .speech:visible")).to_have_count(0)
            expect(shop.locator("#balance")).to_have_text("0 coins")
            expect(shop.locator('[data-offer="bread"]')).to_be_disabled()
            player.capture("trader")
            player.activate("Sell")
            expect(shop.locator("#offers")).to_contain_text("No goods to sell")
            player.activate("Close")
            expect(shop).to_be_hidden()
            expect(cal).to_have_css("opacity", "0")
            if not mobile:
                expect(page.locator("#log")).to_be_hidden()
                player.activate("Show journal")
                page.mouse.click(580, 450)
                expect(page.locator("#log .resident strong")).to_have_text(["Cal the Trader", "Ada the Baker"])
                expect(page.locator("#market")).to_be_hidden()
                expect(page.locator("#labels .speech:visible")).to_contain_text("Fresh bread")
                player.capture("villager-talk")
            player.show_map()
            layers = page.locator("#map-layer")
            expect(layers).to_have_value("Workshops")
            expect(page.locator('#map-pins [data-site="loom"]')).to_be_visible()
            layers.select_option("Resources")
            expect(page.locator('#map-pins [data-site="loom"]')).to_have_count(0)
            expect(page.locator('#map-pins [data-site="sheep"]')).to_be_visible()
            player.capture("resources")
            if mobile:
                player.activate("Walk to Sheep")
                expect(page.locator("#atlas")).to_be_hidden()
                player.wait(lambda: not player.state["goal"] and
                            max(abs(a - b) for a, b in zip(player.position(player.name), (23, 22))) == 1,
                            "arrived beside the sheep")
            player.close()


def check_harvest(browser, folder, password):
    axe = {"x": 19, "z": 21}
    spare = {"x": 21, "z": 21}
    tree = {"x": 21, "z": 19}
    aspen = {"x": 19, "z": 19}
    woodlot = dict(GRASSLAND, name="Woodlot", axes=[axe, spare],
                   objects=[dict(tree, kind="tree"), dict(aspen, kind="aspen")])
    path = write_world(folder, woodlot)
    with serve(folder, path) as url:
        player = Player(browser, url, "Rowan", password, world=woodlot)
        player.enter(create=False)
        player.arrive(20, 20)
        page = player.page
        mouse = page.mouse
        key = page.keyboard.press
        pack = page.locator("#wardrobe")
        inventory = pack.get_by_role("tab", name="Inventory")

        def actor():
            return player.actor(player.name)

        for shortcut in ("e", "f", "Shift+f"):
            key(shortcut)
        player.show_map()
        expect(page.locator("#map-pins")).to_be_empty()
        expect(page.locator("#directory")).to_be_hidden()
        key("Escape")
        expect(page.locator("#atlas")).to_be_hidden()
        key("Escape")
        expect(page.locator("#settings")).to_be_visible()
        player.activate("Enable sound")
        expect(player.button("Mute sound")).to_be_visible()
        key("Escape")
        expect(page.locator("#settings")).to_be_hidden()
        assert player.state["axes"] == [axe, spare]
        assert player.position(player.name) == (20, 20) and not player.state["goal"]
        expect(page.locator("#log")).to_be_empty()
        expect(page.locator("#alerts")).to_be_empty()
        x, y = page.viewport_size["width"] // 2, page.viewport_size["height"] // 2
        mouse.move(x - 70, y + 45)
        expect(page.locator("#interaction-tip")).to_have_text("Copper axe")
        expect(page.locator("#harvest")).to_have_count(0)
        player.capture("axes")
        player.activate("Character")
        expect(inventory).to_be_focused()
        rendered_canvas(page, "#doll")
        expect(page.locator("#contents button span")).to_have_text(["Copper axe", "Copper skinning knife"])
        expect(player.button("Equip copper skinning knife").locator("img")).to_be_visible()
        player.capture("backpack-starter")
        page.locator("#world").drag_to(page.locator("#pack"), source_position={"x": x - 70, "y": y + 45})
        player.wait(lambda: player.state["axes"] == [spare], "drags the ground axe into the backpack")
        assert player.state["inventory"] == {"axes": 2, "knife": 1, "logs": 0}
        expect(page.locator("#log")).to_have_text("Axe added to your backpack.")
        expect(page.locator("#alerts")).to_be_empty()
        axes = page.locator('#contents [data-item="axes"]')
        expect(axes).to_have_count(2)
        expect(axes.locator("b, .item-durability")).to_have_count(0)
        assert axes.evaluate_all("""buttons => buttons.every(button => {
            const tile = button.getBoundingClientRect()
            const image = button.querySelector('img').getBoundingClientRect()
            return Math.abs(tile.left + tile.width / 2 - image.left - image.width / 2) < 1
        })""")
        axes.last.focus()
        expect(page.locator("#item-info span")).to_have_text("Standard · 9 damage · Durability 40/40")
        expect(page.locator("#give-item")).to_be_enabled()
        expect(page.locator("#drop-item")).to_be_enabled()
        expect(page.locator("#item-info strong")).to_have_text("Copper axe")
        player.capture("backpack-axe")
        key("Escape")
        expect(pack).to_be_hidden()
        expect(page.locator("#harvest")).to_have_count(0)
        mouse.move(x + 70, y + 20)
        expect(page.locator("#interaction-tip")).to_have_text("Tree")
        player.capture("axe-packed")
        mouse.dblclick(x + 70, y + 20)
        page.wait_for_timeout(500)
        assert not page.locator("#alerts").text_content()
        expect(page.locator("#log p")).to_have_text(["Axe added to your backpack."])
        assert player.position(player.name) == (20, 20) and not player.state["goal"]
        assert not actor().get("axe") and not actor().get("swing")
        assert player.state["inventory"] == {"axes": 2, "knife": 1, "logs": 0}
        mouse.dblclick(x, y)
        expect(inventory).to_be_focused()
        pack.get_by_role("button", name="Equip copper axe", exact=True).first.drag_to(page.locator("#paper-doll"))
        player.wait(lambda: actor().get("axe"), "equips by dragging from backpack to paper doll")
        expect(page.locator("#log p").last).to_have_text("Axe equipped.")
        expect(page.locator("#alerts")).to_be_empty()
        equipped = player.button("Unequip copper axe")
        expect(equipped).to_have_text("")
        expect(equipped.locator("img")).to_be_visible()
        rendered_canvas(page, "#doll")
        player.capture("equipped")
        player.activate("Character")
        expect(pack).to_be_hidden()

        marker = page.locator("#action-marker")
        progress = page.locator("#work-progress")
        expect(marker).to_be_hidden()
        expect(progress).to_be_hidden()
        before = snapshot(page, x + 70, y - 135, 96)
        mouse.dblclick(x + 70, y + 20)
        for hit in (1, 2, 3):
            player.wait(lambda: actor().get("swing") == dict(tree, hit=hit), f"swings the axe {hit}/3")
            assert player.state["goal"] == {"target": tree, "working": True}
            expect(page.locator("#action-marker.working")).to_be_visible()
            expect(progress).to_be_visible()
            expect(progress).to_have_text("Chopping wood")
            if hit == 2:
                bar = progress.bounding_box()
                diamond = marker.bounding_box()
                assert abs(bar["x"] + bar["width"] / 2 - x) <= 1
                assert 20 <= bar["y"] - (y + 50) <= 24, bar
                assert diamond["y"] + diamond["height"] < bar["y"]
                page.screenshot(path=OUTPUT / "desktop-chopping.png")
            if hit < 3:
                assert player.state["inventory"]["logs"] == 0
                assert not player.state["stumps"]
        def finish_tree(tile, trigger):
            for _ in range(45):
                rank = player.state["skills"]["Carpentry"]
                player.wait(lambda: not actor().get("swing"), "finishes one chop")
                assert player.state["skills"]["Carpentry"] in (rank, round(rank + 0.1, 1))
                if tile in player.state["stumps"]:
                    return
                trigger()
                player.wait(lambda: actor().get("swing"), "starts another chop")
            raise AssertionError("Tree did not fall")

        finish_tree(tree, lambda: mouse.dblclick(x + 70, y + 20))
        expect(marker).to_be_hidden()
        expect(progress).to_be_hidden()
        bark = player.state["inventory"]["bark"]
        assert 1 <= bark <= 3
        assert player.state["inventory"] == {"axes": 1, "knife": 1, "logs": 3, "bark": bark}
        expect(page.locator("#log")).to_contain_text("You fell the tree and collect 1 bark.")
        player.arrive(20, 20)
        page.wait_for_timeout(1000)
        expect(page.locator("#alerts")).to_be_empty()
        wait_frame(page.locator("#world"))
        after = snapshot(page, x + 70, y - 135, 96)
        _, changed = pixel_changes(page, [before, after], 20)
        assert changed > 0.1, ("Tree canopy still visible", changed)
        player.capture("stump")

        key("c")
        expect(page.locator("#log-count")).to_have_text("3")
        expect(page.locator('#contents [data-item="bark"]')).to_have_text("Bark" if bark == 1 else f"Bark{bark}")
        expect(inventory).to_be_focused()
        key("Tab")
        expect(player.button("Unequip copper axe")).to_be_focused()
        key("Enter")
        player.wait(lambda: not actor().get("axe"), "unequips from the keyboard")
        key("Escape")
        expect(pack).to_be_hidden()
        expect(player.button("Character")).to_be_focused()
        key("c")
        expect(inventory).to_be_focused()
        for slot in ("cloak", "boots", "shirt", "pants"):
            key("Tab")
            expect(player.button(f"Unequip {GARMENTS[slot].lower()} {slot}")).to_be_focused()
        key("Tab")
        expect(player.button("Equip copper axe").first).to_be_focused()
        key("Enter")
        player.wait(lambda: actor().get("axe"), "equips from the keyboard")
        key("Escape")
        expect(pack).to_be_hidden()
        key("/")
        page.keyboard.type("chop")
        expect(page.locator("#command")).to_have_value("/chop")
        key("Enter")
        player.wait(lambda: actor().get("swing"), "starts chopping the aspen")
        expect(progress).to_be_visible()
        key("Escape")
        player.wait(lambda: not actor().get("swing"), "cancels chopping without gaining logs")
        expect(progress).to_be_hidden()
        expect(marker).to_be_hidden()
        expect(page.locator("#settings")).to_be_hidden()
        assert player.state["inventory"]["logs"] == 3 and player.state["stumps"] == [tree]
        player.command("chop")
        player.wait(lambda: actor().get("swing"), "starts over")
        key("c")
        expect(pack).to_be_visible()
        key("Escape")
        expect(pack).to_be_hidden()
        finish_tree(aspen, lambda: player.command("chop"))
        player.command("pickup")
        player.wait(lambda: not player.state["axes"], "takes the spare axe from the keyboard")
        total_bark = player.state["inventory"]["bark"]
        assert 1 <= total_bark - bark <= 3
        assert player.state["inventory"] == {"axes": 2, "knife": 1, "logs": 6, "bark": total_bark}
        skills = player.state["skills"]
        stats = player.state["stats"]
        player.close()

    with serve(folder, path) as url:
        player = Player(browser, url, "Rowan", password, world=woodlot)
        player.enter(create=False)
        assert player.actor(player.name)["axe"]
        assert player.state["stumps"] == []
        assert player.state["inventory"] == {"axes": 2, "knife": 1, "logs": 6, "bark": total_bark}
        assert player.state["skills"] == skills and player.state["stats"] == stats
        player.page.keyboard.press("c")
        expect(player.button("Unequip copper axe")).to_be_visible()
        expect(player.button("Equip copper axe")).to_have_count(2)
        expect(player.page.locator("#log-count")).to_have_text("6")
        player.capture("harvest-restored")
        player.close()


def play(browser, folder):
    check_staff(browser, OUTPUT)
    path = write_world(folder, GRASSLAND)
    password = secrets.token_urlsafe(18)
    with serve(folder, path) as url:
        check_unsupported(browser, url)
        check_connection(browser, url)
        check_update(browser, url)
        check_password_forms(browser, url)
        desktop = Player(browser, url, "Rowan", password)
        desktop.enter(create=True)
        check_account_boundaries(browser, url)
        mobile = Player(browser, url, "Finch", secrets.token_urlsafe(24), mobile=True)
        mobile.enter(create=True, nearby=desktop.name)
        desktop.wait(lambda: desktop.position("Finch") is not None, "sees Finch arrive")
        assert len(desktop.state["actors"]) == 2
        assert desktop.position("Finch") != desktop.position("Rowan")
        desktop.page.keyboard.press("d")
        desktop.arrive(21, 19)
        mobile.wait(lambda: mobile.position("Rowan") == (21, 19), "sees Rowan move")
        desktop.say(mobile, "Can you hear me?")
        mobile.say(desktop, "Loud and clear.")
        mobile.check_labels()
        desktop.check_labels()
        desktop.command("/global Copper for sale at the market")
        for player in (desktop, mobile):
            expect(player.page.locator("#log .global")).to_have_text('[Global] Rowan says, “Copper for sale at the market”')
            expect(player.page.locator("#labels")).not_to_contain_text("Copper for sale")
        check_character(desktop)
        check_character(mobile)
        check_controls(desktop)
        check_settings(desktop)
        check_settings(mobile)
        check_journal(desktop, mobile)
        check_journal(mobile, desktop)
        check_clothing(desktop, mobile)
        check_fixed_camera(desktop, mobile)
        check_fixed_camera(mobile, desktop)
        check_mobile(mobile)
        desktop.wait(lambda: desktop.position("Finch") == (17, 18), "sees Finch walk from the map")
        check_pointer(desktop)
        desktop.show_map()
        desktop.capture("map")
        desktop.pick_tile(24, 22)
        position = desktop.position("Rowan")
        mobile.wait(lambda: mobile.position("Rowan") == position, "sees Rowan reach the destination")
        mobile.page.touchscreen.tap(195, 517)
        mobile.arrive(18, 19)
        desktop.wait(lambda: desktop.position("Finch") == (18, 19), "sees a mobile tap move Finch")
        desktop.command("where")
        expect(desktop.page.locator("#log")).to_contain_text("24, 22")
        desktop.capture("walk")
        desktop.open_another_tab()
        assert desktop.position("Rowan") == position
        stale = browser.new_context(storage_state=desktop.page.context.storage_state())
        assert stale.request.get(f"{url}/api/session").json()["characters"][0]["name"] == "Rowan"
        desktop.page.keyboard.press("Escape")
        expect(desktop.page.locator("#settings")).to_be_visible()
        desktop.activate("Log out")
        expect(desktop.button("Sign in")).to_be_visible()
        assert stale.request.get(f"{url}/api/session").json()["email"] is None
        stale.close()
        mobile.wait(lambda: mobile.position("Rowan") is None, "sees Rowan leave")
        desktop.close()
        mobile.close()

    with serve(folder, path) as url:
        returning = Player(browser, url, "Rowan", password)
        returning.enter(create=False)
        returning.arrive(*position)
        returning.capture("restored")
        returning.recover_device()
        returning.close()
    print("Server restart preserved character appearance, attributes, skills and position", position)
    check_grove(browser, folder, password)
    check_villagers(browser, folder, password)
    check_harvest(browser, folder, password)
    path, world = edit_map(browser, folder, OUTPUT)
    with serve(folder, path) as url:
        visitor = Player(browser, url, "Rowan", password, world=world)
        visitor.enter(create=False)
        visitor.arrive(21, 20)
        visitor.capture("edited")
        for route in ("/world", "/editor/", "/editor/server.mjs", "/data/world.json", "/playtest", "/play.html"):
            assert visitor.page.request.get(url + route).status == 404
        assert visitor.page.request.put(url + "/world", data=GRASSLAND).status != 200
        assert json.loads(path.read_text()) == world
        visitor.close()
    print("Editor saved a temporary world, gameplay loaded it, production exposed no editor")


if __name__ == "__main__":
    OUTPUT.mkdir(parents=True, exist_ok=True)
    expect.set_options(timeout=12000)
    with tempfile.TemporaryDirectory() as directory, sync_playwright() as automation:
        channel = "chrome" if CHROME.exists() or shutil.which("google-chrome") else None
        browser = automation.chromium.launch(channel=channel)
        try:
            play(browser, Path(directory))
        except Exception:
            for index, context in enumerate(browser.contexts):
                for page in context.pages:
                    page.screenshot(path=OUTPUT / f"failure-{index}.png")
            raise
        finally:
            browser.close()
