#!/usr/bin/env python3
"""Headless smoke test for the site: the three hash-routed views (results, runs, method)
hydrate, the honest empty states render when site.json holds no runs, the leaderboard
container is always present, every canvas carries a registered aria-label and paints
pixels, drill-down links navigate by hash, there are no console errors, and nothing
scrolls horizontally — at desktop (1280 px) and phone (390 px) widths.

The site ships empty by design, so every data-dependent check is conditional: with zero
runs the empty states and the static method page are the contract; with runs, the script
reads site.json from disk to pick a run to drill into. The canvas registry below is the
single source of truth for chart aria-labels and must stay in sync with the labels the
views pass to charts.js (results.js wall-time chart, runsview.js wall-time bars).

Exits non-zero on failure; screenshots land in smoke/ for CI to upload.
"""

from __future__ import annotations

import functools
import http.server
import json
import sys
import threading
from pathlib import Path

from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site" / "public"
DATA = SITE / "data" / "site.json"
URL = None  # set at boot (http://127.0.0.1:<port>/index.html)

VIEWS = ["results", "throughput", "runs", "method"]

# Canvases are built dynamically (no ids), so each view registers the canvases it can render
# by the aria-label prefix they must carry. Keep in sync with charts.js callers:
# results.js → "Wall time per task…" grouped wall-time bars; runsview.js → "Wall time
# per instance for <leg>…" bars. The walk asserts every visible canvas matches one of
# these prefixes, carries an aria-label, and contains pixels.
CANVASES = {
    "results": ["Wall time per task"],
    "throughput": ["Prefill speed", "Decode speed"],
    "runs": ["Wall time per instance"],
    "method": [],
}
# a canvas is registered if any view registers its aria-label prefix: drill-down walks open
# run details from the runs view, so the gate must not depend on which screen the walk left on
REGISTERED = sorted({prefix for prefixes in CANVASES.values() for prefix in prefixes})

OVERFLOW_JS = """(() => {
    const vw = window.innerWidth;
    const inScroller = el => {
        for (let n = el; n; n = n.parentElement) {
            const ox = getComputedStyle(n).overflowX;
            if (ox === 'auto' || ox === 'scroll') return true;
        }
        return false;
    };
    const canv = [...document.querySelectorAll('canvas')]
        .filter(c => !inScroller(c) && c.getBoundingClientRect().width > vw + 1)
        .map(c => c.id || (c.getAttribute('aria-label') || '').slice(0, 40));
    const sw = document.documentElement.scrollWidth;
    return {canv, pageOverflow: sw > vw + 1, scrollWidth: sw, vw};
})()"""


def overflow_errors(page, label: str, where: str) -> list[str]:
    """Gate the phone rule where the reader actually is: wide content is allowed to scroll
    inside its own box (.table-wrap, pre), so only an un-scrolled canvas or a page-level
    horizontal overflow is a failure."""
    wide = page.evaluate(OVERFLOW_JS)
    errors = []
    if wide["canv"]:
        errors.append(f"{label}/{where}: canvases wider than viewport: {wide['canv']}")
    if wide["pageOverflow"]:
        errors.append(
            f"{label}/{where}: page scrolls horizontally "
            f"(scrollWidth {wide['scrollWidth']} > viewport {wide['vw']})"
        )
    return errors


def drawn(canvas) -> bool:
    return canvas.evaluate(
        """c => { const g = c.getContext('2d');
            const d = g.getImageData(0, 0, c.width, c.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
            return false; }"""
    )


def text_of(page, sel: str) -> str:
    """Text of a selector, "" when it is absent: the views' own content is the thing under
    test here, so a missing piece has to be reported as a failure instead of crashing."""
    el = page.query_selector(sel)
    return el.inner_text() if el is not None else ""


def go(page, hash_: str, wait: int = 600) -> None:
    """Navigate by hash — the only way the site moves — and let the view render."""
    page.evaluate(f"location.hash = '{hash_}'")
    page.wait_for_timeout(wait)


def legs_of(run: dict) -> list:
    # mirrors rowsOf() in results.js: legs[], else harness keys, else one unnamed leg
    legs = run.get("legs") or list((run.get("harnesses") or {}).keys())
    return legs if legs else [""]


def site_picks() -> dict:
    """The runs to drill into, chosen from the built data so the walk tests real records.
    Empty site.json is the shipped state: every pick is then None and the data-dependent
    checks simply do not run."""
    site = json.loads(DATA.read_text())
    runs = site.get("runs") or []
    wall_run = None
    for run in runs:
        windows = run.get("windows") or {}
        if any(
            [w for w in vals if w.get("inst") != "ALL" and w.get("wall_s") is not None]
            for vals in windows.values()
        ):
            wall_run = run
            break
    multi = next((r for r in runs if len(legs_of(r)) > 1), None)
    model_runs = site.get("model_runs") or []
    return {
        "runs": runs,
        "model_runs": model_runs,
        "generations": site.get("generations") or [],
        "detail_run": runs[0] if runs else None,
        "model_detail": model_runs[0] if model_runs else None,
        "wall_run": wall_run,
        "multi_leg_run": multi,
    }


def check_canvases(page, label: str, view: str) -> list[str]:
    """Every canvas on screen carries an aria-label, is registered in CANVASES, and has
    pixels."""
    errors = []
    for cv in page.query_selector_all("canvas"):
        if not cv.is_visible():
            continue
        aria = (cv.get_attribute("aria-label") or "").strip()
        if not aria:
            errors.append(f"{label}/{view}: canvas without an aria-label")
        elif not any(aria.startswith(p) for p in REGISTERED):
            errors.append(f"{label}/{view}: unregistered canvas {aria[:60]!r}")
        elif not drawn(cv):
            errors.append(f"{label}/{view}: {aria[:48]}… has no pixels (empty chart)")
    return errors


def check_empty(page, label: str, errors: list[str], sel: str) -> None:
    """The honest empty state: an .empty panel under sel, with the way-forward link."""
    where = f"{label}/empty"
    if page.query_selector(f"{sel} .empty") is None:
        errors.append(f"{where}: no .empty state under {sel}")
    elif page.query_selector(f'{sel} .empty a[href="#/method"]') is None:
        errors.append(f"{where}: empty state does not link to #/method")


def check_results(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/results"
    go(page, "#/results")
    # the leaderboard container is part of the IA even with zero runs
    if page.query_selector("#leaderboard") is None:
        errors.append(f"{where}: #leaderboard container missing")
    if page.query_selector("#statband") is None:
        errors.append(f"{where}: #statband container missing")
    if not picks["runs"]:
        check_empty(page, label, errors, "#statband")
        check_empty(page, label, errors, "#leaderboard")
        return
    rows = page.query_selector_all("#leaderboard table.tbl tbody tr")
    if len(rows) != sum(len(legs_of(r)) for r in picks["runs"]):
        errors.append(f"{where}: expected one row per run × leg, found {len(rows)}")
    # compare round-trip: tick a row → cmp= lands in the hash → the panel appears → Clear undoes it
    cb = page.query_selector('#leaderboard input[type="checkbox"]')
    if cb is None:
        errors.append(f"{where}: no compare checkbox in the leaderboard")
    else:
        cb.click()
        page.wait_for_timeout(500)
        if "cmp=" not in page.evaluate("location.hash"):
            errors.append(f"{where}: compare click did not write cmp= into the hash")
        elif page.query_selector("#view .card") is None or "Compare" not in text_of(page, "#view"):
            errors.append(f"{where}: compare panel did not render after ticking a row")
        clear = page.query_selector('#view button:text("Clear selection")')
        if clear is None:
            errors.append(f"{where}: compare panel has no Clear selection button")
        else:
            clear.click()
            page.wait_for_timeout(500)
            if "cmp=" in page.evaluate("location.hash"):
                errors.append(f"{where}: Clear selection left cmp= in the hash")


def check_runs(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/runs"
    go(page, "#/runs")
    if page.query_selector("#runlist") is None:
        errors.append(f"{where}: #runlist container missing")
    if not picks["runs"] and not picks["model_runs"]:
        check_empty(page, label, errors, "#runlist")
        return
    cards = page.query_selector_all("#runlist .card")
    expected_cards = len(picks["runs"]) + len(picks["model_runs"])
    if len(cards) != expected_cards:
        errors.append(
            f"{where}: expected one card per run (harness + model lanes), "
            f"found {len(cards)} of {expected_cards}"
        )
    # model-lane drill-down: the first model round's detail renders its story
    mdr = picks["model_detail"]
    if mdr is not None:
        go(page, f"#/runs/{mdr['id']}")
        mtext = text_of(page, "#view")
        mtitle = mdr.get("title") or mdr["id"]
        if mtitle not in mtext:
            errors.append(f"{where}/{mdr['id']}: model detail does not show the round title")
        if page.query_selector("#view .rband") is None:
            errors.append(f"{where}/{mdr['id']}: model detail has no headline stat band")
        if "Manifest" not in mtext:
            errors.append(f"{where}/{mdr['id']}: model detail has no Manifest card")
        href_part = f"tree/main/runs/{mdr['id']}"
        if page.query_selector(f'#view a[href*="{href_part}"]') is None:
            errors.append(f"{where}/{mdr['id']}: model detail does not link the run's evidence")
    # drill-down: the first run's detail answers the seven questions and links its evidence
    run = picks["detail_run"]
    go(page, f"#/runs/{run['id']}")
    text = text_of(page, "#view")
    for phrase in ("seven questions", "Per-instance results"):
        if phrase not in text:
            errors.append(f"{where}/{run['id']}: run detail has no {phrase!r}")
    if page.query_selector(f'#view a[href*="runs/{run["id"]}/run.json"]') is None:
        errors.append(f"{where}/{run['id']}: run detail does not link the run's evidence")
    # the wall-time chart only exists for runs with per-instance windows; when one is on
    # screen the generic canvas walk gates its aria-label and pixels, presence is expected here
    wall = picks["wall_run"]
    if wall is not None:
        if wall["id"] != run["id"]:
            go(page, f"#/runs/{wall['id']}")
        if page.query_selector('#view canvas[aria-label^="Wall time per instance"]') is None:
            errors.append(f"{where}/{wall['id']}: wall-time canvas missing for a run with timed instances")
        else:
            # gate the chart's aria-label and pixels while it is still on screen
            errors += check_canvases(page, label, "runs-detail")
    # multi-leg runs get a leg switcher; picking a leg writes ?leg= into the hash
    multi = picks["multi_leg_run"]
    if multi is not None:
        go(page, f"#/runs/{multi['id']}")
        links = page.query_selector_all("#view nav.legs a")
        if len(links) != len(legs_of(multi)):
            errors.append(
                f"{where}/{multi['id']}: leg switcher lists {len(links)} of {len(legs_of(multi))} legs"
            )
        elif page.query_selector('#view nav.legs a[aria-current="page"]') is None:
            errors.append(f"{where}/{multi['id']}: no active leg in the switcher")
        elif len(links) > 1:
            links[1].click()
            page.wait_for_timeout(500)
            if "leg=" not in page.evaluate("location.hash"):
                errors.append(f"{where}/{multi['id']}: leg click did not write leg= into the hash")
    # a stale id must degrade honestly, not crash
    go(page, "#/runs/definitely-not-a-run")
    if "No such run" not in text_of(page, "#view"):
        errors.append(f"{where}: unknown run id does not render the honest not-found card")


def check_throughput(page, label: str, errors: list[str], picks: dict) -> None:
    """The fast-perf landing: prefill/decode curves with a DOM legend naming every measured
    model, or an honest empty state. This is the view that makes the ctx-depth data visible,
    so the assertion is that the legend actually names the models (DESIGN_RULES #9: the exact
    numbers live in each round's detail table, never read off a pixel)."""
    where = f"{label}/throughput"
    model_runs = picks.get("model_runs") or []
    speed_runs = [
        mr for mr in model_runs if (mr.get("dimensions") or {}).get("dataset") == "ctx-sweep"
    ]
    if not speed_runs:
        return  # no fast-perf data; the empty landing is handled by check_canvases
    legend = page.query_selector(".chart-legend")
    if legend is None:
        errors.append(f"{where}: speed data present but no .chart-legend rendered")
        return
    text = legend.inner_text()
    slug = (speed_runs[0].get("model") or {}).get("slug")
    if slug and slug not in text:
        errors.append(f"{where}: legend does not name the measured model {slug!r}")


def check_method(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/method"
    go(page, "#/method")
    text = text_of(page, "#view")
    if page.query_selector("#view section#add-a-run") is None:
        errors.append(f"{where}: no section#add-a-run")
    elif "hb prep" not in text_of(page, "#add-a-run"):
        errors.append(f"{where}: add-a-run section does not carry the exact commands")
    if len(page.query_selector_all("#view .card")) != 7:
        errors.append(
            f"{where}: expected 7 method sections, found {len(page.query_selector_all('#view .card'))}"
        )
    for phrase in ("METHODOLOGY.md", "DATA_FORMAT.md", "Wilson", "resolved/GPU-h"):
        if phrase not in text:
            errors.append(f"{where}: method page does not mention {phrase!r}")
    gens = picks["generations"]
    if gens and gens[0].get("id") and gens[0]["id"] not in text:
        errors.append(f"{where}: rig section does not render {gens[0]['id']!r} from generations[]")


def check_page(page, label: str) -> list[str]:
    errors: list[str] = []
    console: list[str] = []
    page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
    page.on("pageerror", lambda e: console.append(str(e)))
    page.goto(URL, wait_until="networkidle")
    try:
        # hydration is a DOM fact, not a global: the footer is painted once site.json resolves
        page.wait_for_function(
            "() => { const f = document.getElementById('foot'); return f && f.childElementCount > 0; }",
            timeout=15000,
        )
    except PWTimeout:
        errors.append(f"{label}: page did not hydrate (site.json fetch never resolved)")
        return errors
    page.wait_for_timeout(400)
    # the shell: three nav links, and the default route is the results landing
    nav = page.evaluate("() => [...document.querySelectorAll('nav a[data-view]')].map(a => a.dataset.view)")
    if nav != VIEWS:
        errors.append(f"{label}: nav views {nav!r}, expected {VIEWS!r}")
    if page.evaluate("location.hash") != "#/results":
        errors.append(f"{label}: boot did not land on #/results (hash is {page.evaluate('location.hash')!r})")
    picks = site_picks()
    checks = {
        "results": lambda: check_results(page, label, errors, picks),
        "throughput": lambda: check_throughput(page, label, errors, picks),
        "runs": lambda: check_runs(page, label, errors, picks),
        "method": lambda: check_method(page, label, errors, picks),
    }
    shots = ROOT / "smoke"
    shots.mkdir(exist_ok=True)
    for view in VIEWS:
        go(page, f"#/{view}", wait=500)
        if (
            page.evaluate(
                f"""() => document.querySelector('nav a[data-view="{view}"]').getAttribute("aria-current")"""
            )
            != "page"
        ):
            errors.append(f"{label}/{view}: nav link is not marked aria-current")
        checks[view]()
        # drill-downs navigate elsewhere; the canvas walk, overflow gate and screenshot
        # belong to the view's own landing screen, so go back before them
        go(page, f"#/{view}", wait=400)
        errors += check_canvases(page, label, view)
        errors += overflow_errors(page, label, view)
        page.screenshot(path=str(shots / f"{label}-{view}.png"), full_page=False)
    console = [c for c in console if "favicon" not in c]
    if console:
        errors.append(f"{label}: console errors: {console[:4]}")
    return errors


def main() -> int:
    global URL
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=str(SITE))
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    URL = f"http://127.0.0.1:{server.server_address[1]}/index.html"
    all_errors: list[str] = []
    with sync_playwright() as p:
        browser = p.chromium.launch(args=["--no-sandbox"])
        for label, vp in [
            ("desktop", {"width": 1280, "height": 900}),
            ("phone", {"width": 390, "height": 844}),
        ]:
            pg = browser.new_page(viewport=vp)
            all_errors += check_page(pg, label)
            pg.close()
        browser.close()
    if all_errors:
        print("SMOKE FAIL")
        for e in all_errors:
            print(" -", e)
        return 1
    n_canvas = sum(len(v) for v in CANVASES.values())
    print(
        f"SMOKE OK (desktop 1280px + phone 390px, {len(VIEWS)} views, "
        f"{n_canvas} registered canvas prefixes, 0 console errors)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
