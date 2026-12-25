"""Rerunnable Chromium acceptance suite. No network outside its loopback fixture."""
from __future__ import annotations

import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import threading
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
PREFIX = "/apps/jsonvista/"
ASSETS = {"", "index.html", "assets/mark.svg", "src/style.css", "src/app.js", "src/core.js", "src/demo.js", "src/i18n.js"}
CHECKS = 0


class FixtureServer(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        relative = urlsplit(path).path
        if not relative.startswith(PREFIX):
            return str(ROOT / "__missing__")
        asset = relative.removeprefix(PREFIX)
        return str(ROOT / (asset or "index.html")) if asset in ASSETS else str(ROOT / "__missing__")

    def log_message(self, *_):
        pass


def eq(locator, value):
    global CHECKS
    expect(locator).to_have_text(str(value))
    CHECKS += 1


def check(condition, reason):
    global CHECKS
    assert condition, reason
    CHECKS += 1


def desktop(context, url, images):
    page = context.new_page()
    failures, requests = [], []
    page.on("pageerror", lambda error: failures.append(str(error)))
    page.on("console", lambda message: failures.append(message.text) if message.type == "error" else None)
    page.on("request", lambda request: requests.append(request.url))
    page.goto(url)
    check(page.title() == "JsonVista · Local JSON workspace", "desktop title")
    eq(page.locator("#metric-nodes"), 31)
    eq(page.locator("#metric-keys"), 26)
    eq(page.locator("#metric-depth"), 4)
    eq(page.locator(".pointer"), "/limits/dailyQuota")
    eq(page.locator(".readout"), "9007199254740993")
    check(page.evaluate("document.documentElement.scrollWidth === innerWidth"), "desktop no overflow")
    if images:
        page.screenshot(path=images / "desktop.png", animations="disabled", full_page=True)

    # A pointer search uses RFC escaped labels from the actual parsed tree.
    page.locator("#search").fill("/metadata/doc~1type")
    expect(page.locator(".tree-line")).to_have_count(1)
    page.locator(".tree-line .pick").click()
    eq(page.locator(".pointer"), "/metadata/doc~1type")
    eq(page.locator(".readout"), '"synthetic example"')
    page.get_by_role("button", name="Copy path").click()
    expect(page.locator("#toast")).to_have_text("Copied.")
    check(page.evaluate("navigator.clipboard.readText()") == "/metadata/doc~1type", "actual clipboard pointer")
    page.locator("#search").fill("does-not-exist")
    eq(page.locator("#empty"), "No matching results.")
    page.locator("#search").fill("")
    page.locator("#type-filter").select_option("number")
    expect(page.locator(".tree-line")).to_have_count(4)

    # Object order and different decimal spelling do not invent false changes.
    page.locator("#mode-compare").click()
    for key, n in {"nodes": 2, "keys": 1, "depth": 6, "bytes": 9}.items():
        eq(page.locator(f"#metric-{key}"), n)
    page.locator("#search").fill("dailyQuota")
    expect(page.locator(".tree-line")).to_have_count(1)
    page.locator(".tree-line .pick").click()
    eq(page.locator(".pointer"), "/limits/dailyQuota")
    eq(page.locator(".readout").first, "9007199254740993")
    eq(page.locator(".readout").last, "9007199254740994")
    page.locator("#search").fill("")
    page.locator("#type-filter").select_option("removed")
    expect(page.locator(".tree-line")).to_have_count(1)
    expect(page.locator(".tree-line")).to_contain_text("/features/beta")
    page.locator("#type-filter").select_option("all")
    expect(page.locator(".tree-line")).to_have_count(9)
    if images:
        expect(page.locator("#toast")).to_be_hidden()
        page.evaluate("document.activeElement?.blur()")
        page.screenshot(path=images / "compare.png", animations="disabled", full_page=True)
    page.locator("#swap").click()
    eq(page.locator("#metric-nodes"), 1)
    eq(page.locator("#metric-keys"), 2)
    eq(page.locator("#name-a"), "horizon-b.json")
    page.locator("#swap").click()
    eq(page.locator("#metric-nodes"), 2)

    # Assert validation cannot silently display stale parsed content after an error.
    page.locator("#mode-explore").click()
    page.locator("#json-a").fill('{"x":1, "x":2}')
    eq(page.locator("#state-a"), "EDITED")
    page.locator("#validate-a").click()
    expect(page.locator("#error-a")).to_contain_text("Duplicate object key")
    eq(page.locator("#metric-nodes"), "—")
    eq(page.locator("#empty"), "Validate JSON to show the tree.")

    # Real explicit UTF-8 pick; HTML-shaped strings remain inert, exact numbers survive formatting and downloads.
    page.locator("#file-a").set_input_files({
        "name": "local.json",
        "mimeType": "application/json",
        "buffer": '\ufeff{"items":["<img src=https://invalid.test/x>",9007199254740993,1e10000],"__proto__":8}'.encode(),
    })
    eq(page.locator("#name-a"), "local.json")
    eq(page.locator("#state-a"), "VALID")
    eq(page.locator("#metric-nodes"), 6)
    page.locator("#expand").click()
    check(page.locator(".tree-line").count() == 6, "expand includes all actual nodes")
    page.locator(".tree-line .pick").filter(has_text="9007199254740993").click()
    eq(page.locator(".readout"), "9007199254740993")
    check(page.locator("#rows img, #inspection img").count() == 0, "data never became HTML")
    page.locator("#indent").select_option("0")
    page.locator("#format-a").click()
    check(page.locator("#json-a").input_value().startswith('{"items":['), "format uses selected indent")
    with page.expect_download() as job:
        page.locator("#save-a").click()
    content = job.value.path().read_bytes().decode("utf-8")
    check(job.value.suggested_filename == "local-formatted.json", "meaningful filename")
    check(json.loads(content)["items"][1] == 9007199254740993 and '1e10000' in content, "export retains exact literals")
    page.locator("#file-a").set_input_files({
        "name": "broken.json", "mimeType": "application/json", "buffer": b"\xff\xfe[]",
    })
    expect(page.locator("#error-a")).to_contain_text("UTF-8")
    eq(page.locator("#name-a"), "local.json")
    eq(page.locator("#metric-nodes"), 6)

    # Paged list remains responsive and keyboard-operable.
    page.locator("#json-a").fill("[" + ",".join(str(i) for i in range(175)) + "]")
    page.locator("#validate-a").click()
    eq(page.locator("#metric-nodes"), 176)
    expect(page.locator(".tree-line")).to_have_count(80)
    page.locator("#next").click()
    eq(page.locator("#pages"), "2 / 3")
    page.locator("#next").click()
    expect(page.locator(".tree-line")).to_have_count(16)
    page.locator("#collapse").click()
    expect(page.locator(".tree-line")).to_have_count(1)
    root_toggle = page.locator(".tree-line .twist")
    root_toggle.focus()
    page.keyboard.press("Enter")
    expect(page.locator(".tree-line")).to_have_count(80)
    expect(page.locator(".tree-line .twist").first).to_be_focused()

    page.locator("#language").click()
    eq(page.locator("h1"), "Рабочая область JSON")
    page.locator("#mode-compare").click()
    eq(page.locator("#metric-depth"), 1)
    page.locator("#json-b").fill("[1,2,]")
    page.locator("#compare-run").click()
    expect(page.locator("#error-b")).to_contain_text("Замыкающая запятая")
    eq(page.locator("#empty"), "Исправьте оба источника и повторите сравнение.")
    check(not failures, failures)
    origin = urlsplit(url).netloc
    check(all(urlsplit(r).netloc == origin for r in requests), requests)
    page.close()


def mobile(context, url, images):
    page = context.new_page()
    page.goto(url)
    eq(page.locator("h1"), "Рабочая область JSON")
    check(not page.locator("#source-a").evaluate("a => a.open"), "mobile source starts collapsed")
    check(page.evaluate("document.documentElement.scrollWidth === innerWidth"), "mobile no overflow")
    if images:
        page.screenshot(path=images / "mobile.png", animations="disabled", full_page=True)
    page.locator("#source-a summary").tap()
    page.locator("#json-a").fill('{"папка":"пример","целое":9007199254740993}')
    page.locator("#validate-a").tap()
    eq(page.locator("#metric-nodes"), 3)
    page.locator("#source-a summary").tap()
    page.locator("#search").fill("целое")
    expect(page.locator(".tree-line")).to_have_count(1)
    page.locator(".tree-line .pick").tap()
    eq(page.locator(".pointer"), "/целое")
    eq(page.locator(".readout"), "9007199254740993")
    page.locator("#inspect-jump").tap()
    expect(page.locator("#inspect-title")).to_be_focused()
    page.locator("#mode-compare").tap()
    eq(page.locator("#nav-title"), "Сравнение JSON")
    for width in [320, 360, 390, 540, 768]:
        page.set_viewport_size({"width": width, "height": 844})
        check(page.evaluate("document.documentElement.scrollWidth === innerWidth"), f"no horizontal overflow at {width}px")
    page.close()


def run():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--chromium", type=Path)
    cli.add_argument("--screenshots", type=Path)
    args = cli.parse_args()
    if args.screenshots:
        args.screenshots.mkdir(parents=True, exist_ok=True)
    server = ThreadingHTTPServer(("127.0.0.1", 0), FixtureServer)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{server.server_port}{PREFIX}"
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(headless=True, executable_path=str(args.chromium.resolve()) if args.chromium else None)
            print("Chromium", browser.version)
            context = browser.new_context(viewport={"width": 1440, "height": 900}, locale="en-US", accept_downloads=True)
            context.grant_permissions(["clipboard-read", "clipboard-write"])
            desktop(context, url, args.screenshots)
            context.close()
            context = browser.new_context(
                viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, accept_downloads=True, locale="ru-RU",
            )
            mobile(context, url, args.screenshots)
            context.close()
            browser.close()
    finally:
        server.shutdown()
        server.server_close()
    print(f"{CHECKS} counted desktop/mobile checks (plus locator assertions) passed at {PREFIX}.")


if __name__ == "__main__":
    run()
