from pathlib import Path
import os
import sys
import tempfile
from unittest.mock import patch

from playwright.sync_api import expect

from fixture import ROOT, serve

sys.path.insert(0, str(ROOT / "tools"))
from roles import submit


def check_staff(browser, output):
    with tempfile.TemporaryDirectory(dir="/tmp") as directory:
        path = Path(directory) / "staff.sock"
        with patch.dict(os.environ, REKINDLEMUD_STAFF_SOCKET=str(path)), serve(Path(directory)) as url:
            context = browser.new_context(base_url=url, viewport={"width": 1440, "height": 900})
            page = context.new_page()
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            credentials = {"email": "admin@example.test", "password": "Private-test-00099"}
            request = context.request
            account = request.post("/api/register", data=credentials).json()["accountId"]
            page.goto("/")
            expect(page.locator("#roster code")).to_have_text(account)
            expect(page.locator("#admin-link")).to_be_hidden()
            submit(path, account, "admin", "", "12345", "10")
            assert request.post("/api/login", data=credentials).ok
            for i, name in enumerate(["Orin", "Brynn", "Tobin Reed", "Signe", "Aldric"]):
                avatar = dict(slot=i, name=name, skin=i, style=i % 3, cloak=i % 3)
                assert request.post("/api/character", data=avatar).ok
            page.reload()
            expect(page.locator("#slots")).to_have_attribute("aria-busy", "false")
            expect(page.locator(".slot")).to_have_count(5)
            expect(page.locator("#admin-link")).to_be_visible()

            def capture(active, name):
                for width, height in [(1440, 900), (1024, 640)]:
                    active.set_viewport_size(dict(width=width, height=height))
                    active.evaluate("document.fonts.ready")
                    active.wait_for_timeout(350)
                    active.screenshot(path=output / f"staff-{name}-{width}.png")
                    assert active.evaluate("document.body.scrollWidth <= innerWidth")
                active.set_viewport_size(dict(width=1440, height=900))

            capture(page, "roster")
            with page.expect_popup() as opened:
                page.locator("#admin-link").click()
            admin = opened.value
            with admin.expect_event("close"):
                admin.get_by_role("button", name="Close administration").click()
            expect(page.locator("#slots")).to_be_visible()
            with page.expect_popup() as opened:
                page.locator("#admin-link").click()
            audit = opened.value
            expect(audit.locator("tbody tr")).to_have_count(1)
            page.bring_to_front()
            page.locator(".slot").last.locator(".choose").click()
            page.get_by_role("button", name="I understand").click()
            expect(page.locator("#player-name")).to_have_text("[GM] Aldric", timeout=35000)
            expect(page.locator("#game")).to_have_js_property("inert", False, timeout=35000)
            page.keyboard.press("F2")
            field = page.locator("#gm-input")
            expect(field).to_be_focused()
            field.fill("set ski")
            field.press("Tab")
            expect(page.locator("#gm-options")).to_contain_text("self")
            field.press("Tab")
            field.press_sequentially("Min")
            field.press("Tab")
            field.press_sequentially("80.5")
            field.press("Enter")
            expect(page.locator("#log")).to_contain_text("[GM] Aldric changed your Mining from 0.0 to 80.5.")
            page.keyboard.press("i")
            expect(page.locator("#wardrobe")).to_be_visible()
            capture(page, "inventory")
            page.keyboard.press("Escape")
            page.locator("#gm-open").click()
            field.fill("set stat self ")
            expect(page.locator("#gm-options")).to_contain_text("Dexterity")
            capture(page, "palette")
            field.press("Escape")
            page.keyboard.press("Escape")
            expect(page.locator("#settings code")).to_have_text(account)
            capture(page, "settings")
            audit.bring_to_front()
            audit.reload()
            expect(audit.locator("tbody tr")).to_have_count(2)
            capture(audit, "audit")
            audit.get_by_role("searchbox").fill("Aldric")
            audit.get_by_role("button", name="Search").click()
            expect(audit.locator("tbody tr")).to_have_count(1)
            expect(audit.locator("#history tbody")).to_contain_text("Set Mining")
            visitor = browser.new_context(base_url=url)
            credentials = {"email": "player@example.test", "password": "Player-test-00097"}
            assert visitor.request.post("/api/register", data=credentials).ok
            avatar = dict(slot=0, name="Kara Reed", skin=1, style=1, cloak=1)
            assert visitor.request.post("/api/character", data=avatar).ok
            target = visitor.new_page()
            target.goto("/")
            target.locator(".slot").first.locator(".choose").click()
            target.get_by_role("button", name="I understand").click()
            expect(target.locator("#player-name")).to_have_text("Kara Reed", timeout=35000)
            expect(target.locator("#game")).to_have_js_property("inert", False, timeout=35000)
            target.keyboard.press("F2")
            expect(target.locator("#gm")).to_be_hidden()
            page.bring_to_front()
            page.keyboard.press("Escape")
            expect(page.locator("#settings")).to_be_hidden()
            for level in (40, 100, 10):
                for stat in ("Strength", "Intelligence", "Dexterity"):
                    page.keyboard.press("F2")
                    field.fill("set stat Kar")
                    expect(page.locator("#gm-options")).to_contain_text("Kara Reed")
                    field.press("Tab")
                    expect(field).to_have_value('set stat "Kara Reed" ')
                    field.press_sequentially(f"{stat} {level}")
                    field.press("Enter")
                    expect(target.locator("#log p").last).to_contain_text(f"[GM] Aldric changed your {stat}")
                    expect(target.locator("#log p").last).to_contain_text(f" to {level}.")
            target.bring_to_front()
            target.keyboard.press("Escape")
            target.locator("#settings [data-delete-account]").click()
            deletion = target.locator("#delete-account")
            expect(deletion).to_be_visible()
            capture(target, "delete-self")
            deletion.get_by_role("button", name="Cancel").click()
            expect(deletion).to_have_count(0)
            expect(target.locator("#settings")).to_be_visible()
            target.locator("#settings [data-delete-account]").click()
            target.locator("#confirm-email").fill("wrong@example.test")
            target.locator("#confirm-password").fill("wrong-password")
            delete = deletion.get_by_role("button", name="Delete my account")
            expect(delete).to_be_disabled()
            target.locator("#confirm-email").fill(credentials["email"])
            delete.click()
            expect(target.locator("#account-error")).to_have_text("Incorrect password.")
            target.locator("#confirm-password").fill(credentials["password"])
            delete.click()
            expect(target.locator("#login")).to_be_visible()
            expect(target.get_by_text("Your account has been deleted.")).to_be_visible()
            assert visitor.request.get("/api/session").json()["email"] is None
            empty = visitor.request.post("/api/register", data=credentials).json()["accountId"]
            target.reload()
            target.locator("#roster [data-delete-account]").click()
            expect(deletion).to_be_visible()
            target.keyboard.press("Escape")
            expect(deletion).to_have_count(0)
            audit.bring_to_front()
            history_tab = audit.get_by_role("tab", name="Audit history")
            accounts_tab = audit.get_by_role("tab", name="Accounts")
            accounts_tab.click()
            accounts = audit.get_by_role("tabpanel", name="Accounts")
            rows = accounts.locator("tbody tr")
            expect(rows).to_have_count(2)
            expect(rows.first.locator("td")).to_have_text(["admin@example.test", account, "admin", "5", "Your account"])
            expect(rows.last.locator("td")).to_have_text([credentials["email"], empty, "player", "0", "Delete…"])
            capture(audit, "accounts")
            accounts_tab.press("ArrowLeft")
            expect(history_tab).to_be_focused()
            expect(audit.get_by_role("searchbox")).to_have_value("Aldric")
            history_tab.press("ArrowRight")
            expect(accounts_tab).to_be_focused()
            search = accounts.get_by_role("searchbox")
            search.fill("player@")
            search.press("Enter")
            expect(rows).to_have_count(1)
            expect(rows.first).to_contain_text(empty)
            rows.get_by_role("button").click()
            removal = audit.locator("#remove-account")
            expect(removal).to_contain_text(empty)
            expect(removal).to_contain_text(credentials["email"])
            expect(removal.locator("input")).to_have_count(0)
            expect(removal.get_by_role("button", name="Cancel")).to_be_focused()
            capture(audit, "delete-admin")
            audit.keyboard.press("Enter")
            expect(removal).to_be_hidden()
            assert visitor.request.get("/api/session").json()["accountId"] == empty
            rows.get_by_role("button").click()
            audit.keyboard.press("Escape")
            expect(removal).to_be_hidden()
            rows.get_by_role("button").click()
            removal.get_by_role("button", name="Delete account").click()
            expect(accounts.locator("output")).to_contain_text("Deleted account " + empty)
            expect(accounts.locator("output")).to_contain_text("No matching accounts")
            accounts.get_by_role("button", name="Clear").click()
            expect(rows).to_have_count(1)
            expect(rows.first).to_contain_text(account)
            history_tab.click()
            expect(audit.locator("tbody tr").first).to_contain_text("Delete account")
            assert visitor.request.get("/api/session").json()["email"] is None
            visitor.close()
            accounts_tab.click()
            search.fill(account)
            search.press("Enter")
            expect(rows.first).to_contain_text("Your account")
            expect(rows.get_by_role("button")).to_have_count(0)
            audit.evaluate("""() => {
                Object.defineProperty(document, 'hidden', {configurable: true, value: true})
                document.dispatchEvent(new Event('visibilitychange'))
            }""")
            expect(rows).to_have_count(0)
            expect(search).to_have_value("")
            audit.evaluate("""() => {
                delete document.hidden
                document.dispatchEvent(new Event('visibilitychange'))
            }""")
            expect(rows.first).to_contain_text(account)
            submit(path, account, "gm", "", "12345", "11")
            expect(audit).to_have_url(url + "/", timeout=12000)
            assert not errors, errors
            context.close()
