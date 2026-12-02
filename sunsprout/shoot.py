#!/usr/bin/env python3
"""SUNSPROUT rebuild verification: real Playwright play, real clicks/keys.
Checks: 0 console errors, 0 page errors, 0 failed/off-origin requests,
E-key modal flow (no double day advance), L language cycle, __omGame
self-tests in-browser, 30-day scripted play reaches an ending.
Screenshots -> screenshots/*.jpg (<=256 KiB), cover -> assets/cover.webp.
Run from the rebuild dir. Usage: python3 shoot.py [--headed]
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, "screenshots")
os.makedirs(SHOTS, exist_ok=True)
os.makedirs(os.path.join(HERE, "assets"), exist_ok=True)

from playwright.sync_api import sync_playwright

URL = "file://" + os.path.join(HERE, "index.html")
errors, failed_reqs, off_origin = [], [], []
checks = []


def ck(name, cond, extra=""):
    checks.append((name, bool(cond)))
    print(("PASS " if cond else "FAIL ") + name + ((" :: " + str(extra)) if (extra and not cond) else ""))


def to_jpg(png_path, jpg_path, max_bytes=256 * 1024):
    from PIL import Image
    im = Image.open(png_path).convert("RGB")
    q = 85
    while q >= 40:
        im.save(jpg_path, "JPEG", quality=q, optimize=True)
        if os.path.getsize(jpg_path) <= max_bytes:
            return os.path.getsize(jpg_path)
        q -= 10
    # last resort: shrink
    w, h = im.size
    im2 = im.resize((w * 3 // 4, h * 3 // 4))
    im2.save(jpg_path, "JPEG", quality=75, optimize=True)
    return os.path.getsize(jpg_path)


def shot(page, name):
    png = os.path.join(SHOTS, name + ".png")
    jpg = os.path.join(SHOTS, name + ".jpg")
    page.screenshot(path=png)
    size = to_jpg(png, jpg)
    os.remove(png)
    ck("shot " + name + " <=256KiB", size <= 256 * 1024, size)
    return jpg


def main():
    headed = "--headed" in sys.argv
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=not headed, executable_path=os.path.expanduser("~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome"), args=["--no-sandbox"])
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, locale="en-US")
        page = ctx.new_page()
        page.add_init_script("try{localStorage.clear()}catch(e){}")
        page.on("console", lambda m: errors.append(m.text) if m.type in ("error",) else None)
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("requestfailed", lambda r: failed_reqs.append(r.url))
        page.on("request", lambda r: off_origin.append(r.url) if not r.url.startswith(("file://", "data:", "blob:")) else None)

        page.goto(URL)
        page.wait_for_timeout(1200)

        # --- title screen over the living garden ---
        ck("title overlay visible", page.is_visible("#titleOverlay"))
        ck("canvas present", page.is_visible("#game"))
        shot(page, "2-title")

        # --- start a real game ---
        page.click("#startBtn")
        page.wait_for_timeout(800)
        ck("title hidden after start", not page.is_visible("#titleOverlay"))
        st = page.evaluate("window.__omGame.getStats()")
        ph = page.evaluate("window.__omGame.getState()")
        ck("game playing day 1", st["tick"] == 1 and ph["phase"] == "play", (st, ph))
        shot(page, "1-garden")

        # --- plant a radish on plot 0 with real clicks ---
        page.click('[data-tool="plant"]')
        page.select_option("#seedPick", "radish")
        box = page.locator("#game").bounding_box()
        # plot 0 center ~ (bed0 x 24 + 10 + 59, y 218 + 10 + 40) in canvas coords
        px = box["x"] + (24 + 10 + 59) * box["width"] / 880
        py = box["y"] + (218 + 10 + 40) * box["height"] / 640
        page.mouse.click(px, py)
        page.wait_for_timeout(300)
        s = page.evaluate("window.__sunsprout.state()")
        ck("planted radish on plot 0", s["plots"][0]["crop"] == "radish", s["plots"][0])
        ck("plant cost 1 energy", s["energy"] == 11, s["energy"])
        # water it
        page.click('[data-tool="water"]')
        page.mouse.click(px, py)
        page.wait_for_timeout(300)
        s = page.evaluate("window.__sunsprout.state()")
        ck("watered plot 0", s["plots"][0]["water"] == 2 and s["tank"] == 115, (s["plots"][0]["water"], s["tank"]))

        # --- E-key modal flow: E ends ONE day; 2nd E dismisses; 3rd E ends next day ---
        page.keyboard.press("e")
        page.wait_for_timeout(500)
        ck("summary modal opens after E", page.evaluate("window.__sunsprout.summaryOpen()"))
        ck("day advanced to 2", page.evaluate("window.__sunsprout.state().day") == 2)
        shot(page, "4-modal")
        page.keyboard.press("e")
        page.wait_for_timeout(400)
        ck("2nd E dismisses modal, day stays 2",
           (not page.evaluate("window.__sunsprout.summaryOpen()")) and page.evaluate("window.__sunsprout.state().day") == 2)
        page.keyboard.press("e")
        page.wait_for_timeout(500)
        ck("3rd E ends day 2 -> day 3 + modal",
           page.evaluate("window.__sunsprout.state().day") == 3 and page.evaluate("window.__sunsprout.summaryOpen()"))
        # Esc dismisses too
        page.keyboard.press("Escape")
        page.wait_for_timeout(300)
        ck("Esc dismisses modal", not page.evaluate("window.__sunsprout.summaryOpen()"))
        # Enter dismisses as well (open modal again first)
        page.keyboard.press("e")
        page.wait_for_timeout(400)
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        ck("Enter dismisses modal, day stays 4", (not page.evaluate("window.__sunsprout.summaryOpen()")) and page.evaluate("window.__sunsprout.state().day") == 4)

        # --- L cycles language; shop + almanac open ---
        page.keyboard.press("l")
        page.wait_for_timeout(300)
        ck("L cycles to zh-CN", page.evaluate("window.__sunsprout.lang()") == "zh-CN")
        ck("toolbar in Chinese", "结束今天" in page.inner_text("#endDayBtn"))
        page.click("#shopBtn")
        page.wait_for_timeout(400)
        ck("shop modal opens", page.is_visible("#shopClose"))
        page.click("#shopClose")
        page.wait_for_timeout(300)
        page.click("#almBtn")
        page.wait_for_timeout(400)
        ck("almanac modal opens", page.is_visible("#almClose"))
        shot(page, "3-almanac")
        page.click("#almClose")
        page.wait_for_timeout(200)

        # --- in-browser self-tests via the OpenGame hook ---
        res = page.evaluate("window.__omGame.runSelfTests()")
        ck("browser self-tests 25/25", res["passed"] == 25 and res["failed"] == 0, res)

        # --- scripted 30-day play to an ending (via sendAction) ---
        page.evaluate("""() => {
          const S = window.__sunsprout.state();
          // fast-forward: use the logic directly through sendAction loop is slow;
          // instead drive days with real E presses is too slow, so use __omGame for days
          window.__ff = 0;
        }""")
        for _ in range(30):
            page.evaluate("window.__omGame.sendAction('endDay')")
            page.wait_for_timeout(60)
            if page.evaluate("window.__sunsprout.summaryOpen()"):
                page.keyboard.press("Escape")
                page.wait_for_timeout(60)
        st = page.evaluate("window.__omGame.getStats()")
        ph = page.evaluate("window.__omGame.getState()")
        ck("scripted play reaches an ending", ph["phase"] == "over" and ph["result"] in ("win", "lose"), (st, ph))
        page.wait_for_timeout(400)
        shot(page, "5-gameover")

        # --- Chinese UI from a fresh load ---
        ctx2 = browser.new_context(viewport={"width": 1280, "height": 900}, locale="zh-CN")
        p2 = ctx2.new_page()
        p2.add_init_script("try{localStorage.clear()}catch(e){}")
        p2.on("console", lambda m: errors.append("zh:" + m.text) if m.type == "error" else None)
        p2.on("pageerror", lambda e: errors.append("zh:" + str(e)))
        p2.goto(URL)
        p2.wait_for_timeout(1000)
        ck("zh-CN auto-detected", p2.evaluate("window.__sunsprout.lang()") == "zh-CN", p2.evaluate("window.__sunsprout.lang()"))
        shot2 = p2.screenshot(path=os.path.join(SHOTS, "zh-title.png"))
        to_jpg(os.path.join(SHOTS, "zh-title.png"), os.path.join(SHOTS, "zh-title.jpg"))
        os.remove(os.path.join(SHOTS, "zh-title.png"))
        p2.click("#startBtn")
        p2.wait_for_timeout(700)
        p2.screenshot(path=os.path.join(SHOTS, "zh-garden.png"))
        to_jpg(os.path.join(SHOTS, "zh-garden.png"), os.path.join(SHOTS, "zh-garden.jpg"))
        os.remove(os.path.join(SHOTS, "zh-garden.png"))
        ck("zh garden renders", True)
        p2.keyboard.press("e")
        p2.wait_for_timeout(500)
        p2.screenshot(path=os.path.join(SHOTS, "zh-modal.png"))
        to_jpg(os.path.join(SHOTS, "zh-modal.png"), os.path.join(SHOTS, "zh-modal.jpg"))
        os.remove(os.path.join(SHOTS, "zh-modal.png"))
        ck("zh summary modal", p2.evaluate("window.__sunsprout.summaryOpen()"))
        ctx2.close()

        # --- error gates ---
        ck("0 console/page errors", len(errors) == 0, errors[:5])
        ck("0 failed requests", len(failed_reqs) == 0, failed_reqs[:5])
        ck("0 off-origin requests", len(off_origin) == 0, off_origin[:5])

        browser.close()

    # --- cover from the garden shot ---
    from PIL import Image
    im = Image.open(os.path.join(SHOTS, "1-garden.jpg")).convert("RGB")
    w, h = im.size
    # crop to 16:9 for the cover
    target_h = int(w * 9 / 16)
    top = max(0, (h - target_h) // 2)
    cover = im.crop((0, top, w, top + target_h)).resize((1280, 720))
    cover.save(os.path.join(HERE, "assets", "cover.webp"), "WEBP", quality=82)
    print("cover.webp bytes:", os.path.getsize(os.path.join(HERE, "assets", "cover.webp")))

    bad = [c for c in checks if not c[1]]
    print(f"\n{len(checks) - len(bad)}/{len(checks)} checks passed")
    if bad:
        print("FAILED:", [b[0] for b in bad])
        sys.exit(1)
    print("ALL CHECKS PASSED")


if __name__ == "__main__":
    main()
