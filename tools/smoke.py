#!/usr/bin/env python3
"""Headless smoke test for the dashboard: every view of the hash router hydrates, every canvas
carries an aria-label and paints pixels, drill-down links (matrix cell, run, instance) navigate
by hash and render, the lane filter and filter chips rewrite the hash, no console errors — at
desktop (1280 px) and phone (390 px) widths. Exits non-zero on failure.

The site keeps no page globals: view state lives in the URL hash and the data in one fetch of
site.json, so this script reads site.json from disk to pick the runs it drills into, and waits
for hydration on the DOM (the footer is painted once the fetch resolves).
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

VIEWS = ["overview", "compare", "runs", "rig", "methodology"]

# Canvases are built dynamically (no ids), so each view registers the canvases it can render by
# the aria-label prefix they must carry. The walk below asserts every visible canvas matches one
# of these prefixes, carries an aria-label, and contains pixels. The matrix and the rig timeline
# are inline SVG, not canvas: they are gated by their aria-labels in the per-view checks.
CANVASES = {
    "overview": [],
    "compare": ["McNemar heat map"],
    "runs": ["Wall time per instance"],
    "rig": [],
    "methodology": [],
}
# a canvas is registered if any view registers its aria-label prefix: the drill-down walks open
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
    """Gate the phone rule where the reader actually is: a view can only overflow once its own
    panels are visible, and wide diagrams (the matrix, the timeline) are allowed to scroll inside
    their own box, so only an un-scrolled canvas or a page-level overflow is a failure."""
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
    """Text of a selector, "" when it is absent: the views' own content is the thing under test
    here, so a missing piece has to be reported as a failure instead of crashing the run."""
    el = page.query_selector(sel)
    return el.inner_text() if el is not None else ""


def go(page, hash_: str, wait: int = 800) -> None:
    """Navigate by hash — the only way the site moves — and let the view render."""
    page.evaluate(f"location.hash = '{hash_}'")
    page.wait_for_timeout(wait)


def site_picks() -> dict:
    """The runs and instances to drill into, chosen from the built data so the walk tests real
    records: a harness run with at least one leg of ≥5 timed instances (the wall-time chart's
    own bar), and one model-lane round (agentic or serving)."""
    site = json.loads(DATA.read_text())
    wall_run = None
    for run in site.get("runs") or []:
        windows = run.get("windows") or {}
        if any(len([w for w in vals if w.get("wall_s") is not None]) >= 5 for vals in windows.values()):
            wall_run = run
            break
    model_runs = site.get("model_runs") or []
    model_run = next((r for r in model_runs if not r.get("agentic")), None) or next(iter(model_runs), None)
    return {
        "cohorts": site.get("cohorts") or [],
        "generations": site.get("generations") or [],
        "legacy_runs": len([r for r in (site.get("runs") or []) + model_runs if r.get("standard") != "v2"]),
        "v2_runs": len([r for r in (site.get("runs") or []) + model_runs if r.get("standard") == "v2"]),
        "wall_run": wall_run,
        "wall_instance": ((wall_run or {}).get("instances") or [None])[0],
        "model_run": model_run,
        "model_instance": (((model_run or {}).get("agentic") or {}).get("per_instance") or [{}])[0].get(
            "instance"
        ),
        "mcnemar_cohort": any(
            c.get("kind") == "harness" and len(c.get("members") or []) >= 2 for c in site.get("cohorts") or []
        ),
    }


def check_canvases(page, label: str, view: str) -> list[str]:
    """Every canvas on screen carries an aria-label, is registered in CANVASES, and has pixels."""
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


def check_overview(page, label: str, errors: list[str]) -> None:
    where = f"{label}/overview"
    if len(page.query_selector_all("#overviewMount .stat")) != 4:
        errors.append(
            f"{where}: expected 4 headline stats, found {len(page.query_selector_all('#overviewMount .stat'))}"
        )
    for prefix in ("Coverage matrix", "Rig timeline"):
        if page.query_selector(f'#overviewMount svg[aria-label^="{prefix}"]') is None:
            errors.append(f"{where}: no {prefix.lower()} diagram (svg aria-label missing)")
    cells = page.query_selector_all("#overviewMount g.cell")
    if not cells:
        errors.append(f"{where}: no measured cells in the coverage matrix")
    else:
        # a measured cell is a link: clicking it must land on the runs that asked the question
        cells[0].click()
        page.wait_for_timeout(600)
        hash_ = page.evaluate("location.hash")
        if not (hash_.startswith("#/runs?harness=") and "model=" in hash_):
            errors.append(f"{where}: matrix cell click went to {hash_!r}, expected #/runs?harness=…&model=…")
        elif not page.query_selector_all("#runsMount article.card"):
            errors.append(f"{where}: matrix cell drill-down listed no runs")


def check_compare(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/compare"
    go(page, "#/compare")
    axes = page.query_selector_all('#submenu button[aria-label^="Compare runs varying the"]')
    if len(axes) != 4:
        errors.append(f"{where}: expected 4 axis buttons in the submenu, found {len(axes)}")
    if picks["cohorts"]:
        if not page.query_selector_all("#compareMount .card"):
            errors.append(f"{where}: cohorts exist but no cohort card rendered")
        # the heat map only exists for a harness cohort with ≥2 members; when one is on screen the
        # canvas walk below gates its aria-label and pixels, and its presence is expected here
        if (
            picks["mcnemar_cohort"]
            and page.query_selector('#compareMount canvas[aria-label^="McNemar heat map"]') is None
        ):
            errors.append(f"{where}: a harness cohort is charted but no McNemar heat map canvas")
    else:
        empty = page.query_selector("#compareEmpty")
        if empty is None or not empty.is_visible():
            errors.append(f"{where}: no cohorts in site.json but #compareEmpty is not visible")
        if "greyed" not in text_of(page, "#compareMount"):
            errors.append(f"{where}: with no cohorts, every run must be listed as greyed with its reason")
    # the axis picker is a hash link: clicking it re-renders in place and presses the button
    if len(axes) > 1:
        axes[1].click()
        page.wait_for_timeout(500)
    hash_ = page.evaluate("location.hash")
    if "axis=" not in hash_:
        errors.append(f"{where}: axis click went to {hash_!r}, expected ?axis=…")
    elif page.evaluate(
        """() => [...document.querySelectorAll('#submenu button[aria-pressed="true"]')].length !== 1"""
    ):
        errors.append(f"{where}: axis buttons do not show exactly one pressed state")


def check_runs(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/runs"
    go(page, "#/runs")
    if picks["legacy_runs"] and page.query_selector("#runsMount section.legacy") is None:
        errors.append(f"{where}: {picks['legacy_runs']} pre-standard runs but no Legacy section")
    if picks["v2_runs"] and "Current standard" not in text_of(page, "#runsMount"):
        errors.append(f"{where}: v2 runs exist but no Current standard section")
    if not page.query_selector_all("#runsMount article.card"):
        errors.append(f"{where}: the run list rendered no run cards")
    # a filter chip is a link: clicking one writes the hash, and "clear all" undoes it
    chip = page.query_selector("#runsMount .chips button")
    if chip is None:
        errors.append(f"{where}: no filter chips in the filter card")
    else:
        chip.click()
        page.wait_for_timeout(500)
        if "harness=" not in page.evaluate("location.hash"):
            errors.append(f"{where}: filter chip click did not write harness= into the hash")
        clear = page.query_selector('#submenu button:text("clear all")')
        if clear is None:
            errors.append(f"{where}: an active filter shows no clear-all chip in the submenu")
        else:
            clear.click()
            page.wait_for_timeout(500)
            if page.evaluate("location.hash") != "#/runs":
                errors.append(f"{where}: clear all left the hash at {page.evaluate('location.hash')!r}")
    # the lane filter is shell chrome: it writes kind= into the hash and presses itself
    page.click('#laneFilter button[data-kind="model"]')
    page.wait_for_timeout(500)
    if "kind=model" not in page.evaluate("location.hash"):
        errors.append(f"{where}: lane filter click did not write kind=model into the hash")
    if page.evaluate(
        """() => {
            const q = k => document.querySelector(`#laneFilter button[data-kind="${k}"]`);
            return q("model").getAttribute("aria-pressed") !== "true"
                || q("all").getAttribute("aria-pressed") !== "false";
        }"""
    ):
        errors.append(f"{where}: lane filter buttons do not reflect the pressed state")
    page.click('#laneFilter button[data-kind="all"]')
    page.wait_for_timeout(400)

    # drill-down: a harness run with timed legs gets its wall-time chart, pre-standard runs say so
    run = picks["wall_run"]
    if run is None:
        errors.append(f"{where}: no harness run in site.json with a leg of ≥5 timed instances")
    else:
        go(page, f"#/runs/{run['id']}")
        if "Summary" not in text_of(page, "#runsMount"):
            errors.append(f"{where}/{run['id']}: run detail has no summary card")
        if run.get("standard") != "v2" and "Pre-standard run" not in text_of(page, "#runsMount"):
            errors.append(f"{where}/{run['id']}: pre-standard run detail does not say read-only")
        cv = page.query_selector('#runsMount canvas[aria-label^="Wall time per instance"]')
        if cv is None or not cv.is_visible():
            errors.append(f"{where}/{run['id']}: wall-time canvas missing for a run with timed legs")
        elif not drawn(cv):
            errors.append(f"{where}/{run['id']}: wall-time canvas has no pixels")
        if picks["wall_instance"]:
            go(page, f"#/runs/{run['id']}/{picks['wall_instance']}")
            if "wall time" not in text_of(page, "#runsMount").lower():  # CSS uppercases table headers
                errors.append(f"{where}/{run['id']}: instance detail has no verdict table")
            if page.query_selector(f'#runsMount a[href="#/runs/{run["id"]}"]') is None:
                errors.append(f"{where}/{run['id']}: instance detail has no back link to the run")

    # drill-down: one model-lane round, agentic or serving
    mrun = picks["model_run"]
    if mrun is None:
        errors.append(f"{where}: no model-lane round in site.json")
    else:
        go(page, f"#/runs/{mrun['id']}")
        if "Summary" not in text_of(page, "#runsMount"):
            errors.append(f"{where}/{mrun['id']}: model round detail has no summary card")
        expected = "Agentic scorecard" if mrun.get("agentic") else "Serving rows"
        if expected not in text_of(page, "#runsMount"):
            errors.append(f"{where}/{mrun['id']}: model round detail has no {expected} card")
        if not mrun.get("agentic") and "Throughput by cell" not in text_of(page, "#runsMount"):
            errors.append(f"{where}/{mrun['id']}: serving round detail has no cells table")
        if mrun.get("agentic") and picks["model_instance"]:
            go(page, f"#/runs/{mrun['id']}/{picks['model_instance']}")
            if "result" not in text_of(page, "#runsMount"):
                errors.append(f"{where}/{mrun['id']}: agentic instance detail has no verdict")


def check_rig(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/rig"
    go(page, "#/rig")
    gens = len(picks["generations"])
    cards = len(page.query_selector_all("#rigMount .card"))
    if gens and cards != gens + 1:
        errors.append(f"{where}: {gens} generations but {cards} cards (expected generations + timeline)")
    if page.query_selector('#rigMount svg[aria-label^="Rig timeline"]') is None:
        errors.append(f"{where}: no rig timeline diagram")
    if "not comparable" not in text_of(page, "#rigMount"):
        errors.append(f"{where}: rig page does not state the cross-generation rule")


def check_methodology(page, label: str, errors: list[str]) -> None:
    where = f"{label}/methodology"
    go(page, "#/methodology")
    text = text_of(page, "#methodologyMount")
    for phrase in ("Two lanes", "DATA_FORMAT.md", "METHODOLOGY.md"):
        if phrase not in text:
            errors.append(f"{where}: methodology page does not mention {phrase!r}")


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
    picks = site_picks()
    checks = {
        "overview": lambda: check_overview(page, label, errors),
        "compare": lambda: check_compare(page, label, errors, picks),
        "runs": lambda: check_runs(page, label, errors, picks),
        "rig": lambda: check_rig(page, label, errors, picks),
        "methodology": lambda: check_methodology(page, label, errors),
    }
    shots = Path("smoke")
    shots.mkdir(exist_ok=True)
    for view in VIEWS:
        go(page, f"#/{view}", wait=600)
        checks[view]()
        page.wait_for_timeout(400)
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
        f"SMOKE OK (desktop 1280px + phone 390px, {len(VIEWS)} views, {n_canvas} registered canvases, 0 console errors)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
