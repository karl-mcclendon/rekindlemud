# /// script
# dependencies = ["playwright==1.66.0"]
# ///

import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import tempfile

from browser import CHROME, Player
from playwright.sync_api import expect, sync_playwright


def build():
    output = subprocess.check_output([
        os.environ["CARGO"], "test", "--locked", "--release", "--bin", "rekindlemud",
        "--no-run", "--message-format=json",
    ], text=True)
    executables = [r["executable"] for r in map(json.loads, output.splitlines()) if r.get("executable")]
    executable, = executables
    return executable


def runner(executable, **options):
    env = {k: v for k, v in os.environ.items() if not k.startswith("BOT_")}
    env.update({"BOT_" + k.upper(): str(v) for k, v in options.items()})
    return dict(args=[executable, "game::bots::run", "--exact", "--ignored", "--nocapture"],
                env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def compare(executable):
    name = "qa-" + secrets.token_hex(8)
    baseline = Path(".local/bots/baselines") / (name + ".json")
    with tempfile.TemporaryDirectory() as folder:
        config = Path(folder) / "trial.json"
        settings = json.loads(Path("tools/bots/dirty-save.json").read_text())
        settings.update(players=8, seconds=1)

        def run(limits, success=True, **options):
            config.write_text(json.dumps({**settings, "limits": limits}))
            result = subprocess.run(**runner(executable, scenario=config, **options), timeout=30)
            assert (result.returncode == 0) == success, result.stdout
            return result.stdout

        try:
            run({}, save=name)
            original = baseline.read_bytes()
            output = run({"tick_ms.p95": {"warn": 0, "fail_percent": 100000}}, baseline=name)
            assert "Warning" in output and "Baseline p95" in output
            run({"tick_ms.p95": {"fail": 0}}, success=False, save=name)
            assert baseline.read_bytes() == original
            for overrides in [dict(baseline=name, seed=123), dict(mode="websocket")]:
                assert "Local simulation" not in run({}, success=False, **overrides)
        finally:
            baseline.unlink(missing_ok=True)


def join(browser, url):
    password = secrets.token_urlsafe(18)
    player = Player(browser, url, "Visitor", password)
    page = player.page
    player.activate("Create account")
    page.get_by_label("Email address", exact=True).fill("visitor@example.test")
    page.get_by_label("Password", exact=True).fill(password)
    page.get_by_label("Confirm password", exact=True).fill(password)
    player.activate("Create account")
    player.activate("Create character in slot 1")
    page.get_by_label("Character name", exact=True).fill("Visitor")
    player.activate("Enter world")
    player.activate("I understand")
    player.check_ready()
    assert player.state["me"] == "p501"
    assert [c["name"] for c in page.context.cookies()] == ["rekindlemud_sim"]
    assert not player.errors, player.errors
    page.context.close()


def check(browser, executable, mode):
    with subprocess.Popen(**runner(executable, scenario="idle", mode=mode, players=500, seconds=20)) as process:
        try:
            for line in process.stdout:
                print(line, end="", flush=True)
                if match := re.search(r"http://127\.0\.0\.1:\d+/", line):
                    url = match.group()
                if "bots ready" in line:
                    join(browser, url)
                if line.startswith("Report "):
                    report = json.loads(Path(line.split()[1]).read_text())
            assert process.wait() == 0 and report["interactive"]
            assert any(t["bots"] == 500 and t["humans"] == 1 for t in report["samples"])
        finally:
            if process.poll() is None:
                process.terminate()


if __name__ == "__main__":
    executable = build()
    compare(executable)
    expect.set_options(timeout=12000)
    with sync_playwright() as automation:
        channel = "chrome" if CHROME.exists() or shutil.which("google-chrome") else None
        browser = automation.chromium.launch(channel=channel)
        for mode in ("in-process", "websocket"):
            check(browser, executable, mode)
        browser.close()
