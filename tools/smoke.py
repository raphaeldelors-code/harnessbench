#!/usr/bin/env python3
"""Headless smoke/DOM contract for the three hash-routed site views.

The walk preserves the shell, accessibility, empty-state, and navigation checks while
verifying commit-3 harness Results rows and exact chart value tables at desktop and phone
widths. Data-dependent expectations come from site.json; screenshots land in smoke/.
"""

from __future__ import annotations

import functools
import http.server
import math
import sys
import threading

from playwright.sync_api import TimeoutError as PWTimeout
from playwright.sync_api import sync_playwright
from smoke_charts import NOT_RECORDED, chart_table, format_chart_value, js_number
from smoke_helpers import (
    ROOT,
    SITE,
    accessibility_errors,
    check_empty,
    error_errors,
    focus_errors,
    go,
    legs_of,
    overflow_errors,
    reduced_motion_errors,
    site_picks,
    text_of,
)
from smoke_results import check_results_data, check_run_wall_data

URL = None  # set at boot (http://127.0.0.1:<port>/index.html)
VIEWS = ["results", "runs", "method"]

# Dynamic canvases are registered by the aria-label prefixes their callers must use.
# The two context-depth line charts are retained for a later commit, but are allowed here.
CANVASES = {
    "results": ["Wall time per task"],
    "runs": [
        "Wall time per instance",
        "Prefill speed vs. context depth",
        "Decode speed vs. context depth",
    ],
    "method": [],
}


def route(page, hash_: str, label: str, errors: list[str], where: str, wait: int = 600) -> None:
    """Navigate and check the shell and every visible canvas on the destination."""
    go(page, hash_, wait)
    errors += error_errors(page, label, where)
    errors += overflow_errors(page, label, where)
    destination = "#/runs" if hash_.startswith("#/throughput") else hash_
    view = destination.removeprefix("#/").split("/")[0].split("?")[0]
    if view in VIEWS:
        actual = page.evaluate(
            "() => [...document.querySelectorAll('nav a[data-view]')] "
            ".map(a => [a.dataset.view, a.getAttribute('aria-current')])"
        )
        expected = [[v, "page" if v == view else None] for v in VIEWS]
        if actual != expected:
            errors.append(f"{label}/{where}: aria-current state {actual!r}, expected {expected!r}")
        errors += check_canvases(page, label, view, CANVASES[view])


CANVAS_METRICS_JS = """(c) => {
    const host = c.parentElement, style = getComputedStyle(c);
    const dpr = window.devicePixelRatio || 1, g = c.getContext('2d');
    let opaque = false, bounds = null;
    if (g && c.width > 0 && c.height > 0) {
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let minX = c.width, minY = c.height, maxX = -1, maxY = -1;
        for (let i = 0; i < d.length; i += 4) {
            const a = d[i + 3];
            if (!a) continue;
            if (a === 255) opaque = true;
            const p = i / 4, x = p % c.width, y = Math.floor(p / c.width);
            minX = Math.min(minX, x); minY = Math.min(minY, y);
            maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
        }
        if (maxX >= 0) bounds = [minX, minY, maxX, maxY];
    }
    return {opaque, bounds, width: c.width, height: c.height,
        cssWidth: parseFloat(style.width), cssHeight: parseFloat(style.height),
        hostWidth: host ? host.clientWidth : 0, dpr};
}"""


def canvas_metrics(canvas) -> dict:
    return canvas.evaluate(CANVAS_METRICS_JS)


def check_value_table(table, aria: str, where: str) -> list[str]:
    """Validate table shape and the raw/visible value contract of every cell."""
    if table is None:
        return [f"{where}: canvas has no adjacent div.table-wrap.chart-values[data-chart-values=true]"]
    errors = []
    head, rows = table["head"], table["rows"]
    if not head or not rows:
        return [f"{where}: chart value table has no header or rows"]
    for row_index, row in enumerate(rows):
        if len(row) != len(head):
            errors.append(
                f"{where}: value table row {row_index} has {len(row)} columns, expected {len(head)}"
            )
            continue
        for column, cell in enumerate(row):
            prefix = f"{where}: value table row {row_index} column {column}"
            if cell["label"] != head[column]:
                errors.append(f"{prefix}: data-label {cell['label']!r}, expected {head[column]!r}")
            value, text = cell["value"], cell["text"]
            if column == 0:
                if value != text:
                    errors.append(f"{prefix}: row label data-value {value!r} != text {text!r}")
                continue
            if value == NOT_RECORDED:
                if text != NOT_RECORDED:
                    errors.append(f"{prefix}: missing value text {text!r}, expected {NOT_RECORDED!r}")
                continue
            try:
                raw = float(value)
            except (TypeError, ValueError):
                errors.append(f"{prefix}: data-value {value!r} is not a raw number")
                continue
            if not math.isfinite(raw) or value != js_number(raw):
                errors.append(f"{prefix}: data-value {value!r} is not the canonical raw number")
                continue
            expected = format_chart_value(aria, raw)
            if text == NOT_RECORDED or not text:
                errors.append(f"{prefix}: numeric value has missing visible text {text!r}")
            elif expected is not None and text != expected:
                errors.append(f"{prefix}: visible value {text!r}, expected {expected!r} for raw {value!r}")
    return errors


def check_canvases(page, label: str, view: str, prefixes: list[str]) -> list[str]:
    """Check visible canvas registration, opaque ink, bitmap bounds, sizing, and values."""
    errors = []
    for canvas in page.query_selector_all("canvas"):
        if not canvas.is_visible():
            continue
        where = f"{label}/{view}"
        aria = (canvas.get_attribute("aria-label") or "").strip()
        if not aria:
            errors.append(f"{where}: canvas without an aria-label")
        elif not any(aria.startswith(prefix) for prefix in prefixes):
            errors.append(f"{where}: unregistered canvas {aria[:60]!r}")
        metrics = canvas_metrics(canvas)
        if not metrics["opaque"]:
            errors.append(f"{where}: {aria[:48]!r} has no nonzero opaque ink pixel")
        bounds = metrics["bounds"]
        if bounds is None:
            errors.append(f"{where}: {aria[:48]!r} has no drawing bounds")
        elif (
            bounds[0] < 0
            or bounds[1] < 0
            or bounds[2] >= metrics["width"]
            or bounds[3] >= metrics["height"]
            or bounds[2] <= bounds[0]
            or bounds[3] <= bounds[1]
        ):
            errors.append(f"{where}: {aria[:48]!r} drawing bounds {bounds!r} are not inside its bitmap")
        if abs(metrics["cssWidth"] - metrics["hostWidth"]) > 1:
            errors.append(
                f"{where}: {aria[:48]!r} CSS width {metrics['cssWidth']} != host width {metrics['hostWidth']}"
            )
        for dimension in ("width", "height"):
            css = metrics[f"css{dimension.capitalize()}"]
            bitmap = metrics[dimension]
            if abs(bitmap - css * metrics["dpr"]) > 0.51:
                errors.append(
                    f"{where}: {aria[:48]!r} bitmap {dimension} {bitmap} != CSS {css} * dpr {metrics['dpr']}"
                )
        errors += check_value_table(chart_table(canvas), aria, where)
    return errors


def check_results(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/results"
    route(page, "#/results", label, errors, where)
    if page.query_selector("#leaderboard") is None:
        errors.append(f"{where}: #leaderboard container missing")
    if page.query_selector("#statband") is None:
        errors.append(f"{where}: #statband container missing")
    check_results_data(page, label, errors, picks["site"])
    if not picks["runs"]:
        check_empty(page, label, errors, "#statband")
        check_empty(page, label, errors, "#leaderboard")


def check_runs(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/runs"
    route(page, "#/runs", label, errors, where)
    if page.query_selector("#runlist") is None:
        errors.append(f"{where}: #runlist container missing")
    if not picks["runs"] and not picks["model_runs"]:
        check_empty(page, label, errors, "#runlist")
        return
    cards = page.query_selector_all("#runlist .card")
    expected_cards = len(picks["runs"]) + len(picks["model_runs"])
    if len(cards) != expected_cards:
        errors.append(f"{where}: expected one card per run, found {len(cards)} of {expected_cards}")
    model_detail = picks["model_detail"]
    if model_detail is not None:
        route(page, f"#/runs/{model_detail['id']}", label, errors, where)
        model_text = text_of(page, "#view")
        model_title = model_detail.get("title") or model_detail["id"]
        if model_title not in model_text:
            errors.append(f"{where}/{model_detail['id']}: model detail does not show the round title")
        if page.query_selector("#view .rband") is None or "Manifest" not in model_text:
            errors.append(f"{where}/{model_detail['id']}: model detail lacks its stat band or Manifest")
        href_part = f"tree/main/runs/{model_detail['id']}"
        if page.query_selector(f'#view a[href*="{href_part}"]') is None:
            errors.append(f"{where}/{model_detail['id']}: model detail does not link its evidence")
    run = picks["detail_run"]
    if run is not None:
        route(page, f"#/runs/{run['id']}", label, errors, where)
        detail_text = text_of(page, "#view")
        for phrase in ("seven questions", "Per-instance results"):
            if phrase not in detail_text:
                errors.append(f"{where}/{run['id']}: run detail has no {phrase!r}")
        if page.query_selector(f'#view a[href*="runs/{run["id"]}/run.json"]') is None:
            errors.append(f"{where}/{run['id']}: run detail does not link its evidence")
        check_run_wall_data(page, label, errors, run, legs_of(run)[0])
    wall = picks["wall_run"]
    if wall is not None:
        wall_leg = picks.get("wall_leg") or legs_of(wall)[0]
        suffix = f"?leg={wall_leg}" if len(legs_of(wall)) > 1 else ""
        route(page, f"#/runs/{wall['id']}{suffix}", label, errors, where)
        check_run_wall_data(page, label, errors, wall, wall_leg)
    multi = picks["multi_leg_run"]
    if multi is not None:
        route(page, f"#/runs/{multi['id']}", label, errors, where)
        legs = legs_of(multi)
        links = page.query_selector_all("#view nav.legs a")
        if len(links) != len(legs):
            errors.append(f"{where}/{multi['id']}: leg switcher lists {len(links)} of {len(legs)} legs")
        elif page.query_selector('#view nav.legs a[aria-current="page"]') is None:
            errors.append(f"{where}/{multi['id']}: no active leg in the switcher")
        elif len(links) > 1:
            links[1].click()
            page.wait_for_timeout(500)
            errors += error_errors(page, label, f"{where}/{multi['id']}/leg")
            if "leg=" not in page.evaluate("location.hash"):
                errors.append(f"{where}/{multi['id']}: leg click did not write leg= into the hash")
            check_run_wall_data(page, label, errors, multi, legs[1])
    route(page, "#/runs/definitely-not-a-run", label, errors, where)
    if "No such run" not in text_of(page, "#view"):
        errors.append(f"{where}: unknown run id does not render the honest not-found card")


def check_method(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/method"
    route(page, "#/method", label, errors, where)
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
    generations = picks["generations"]
    if generations and generations[0].get("id") and generations[0]["id"] not in text:
        errors.append(f"{where}: rig section does not render {generations[0]['id']!r}")


def check_page(page, label: str) -> list[str]:
    errors: list[str] = []
    console: list[str] = []
    page.on("console", lambda message: console.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: console.append(str(error)))
    page.goto(URL, wait_until="networkidle")
    try:
        page.wait_for_function(
            "() => { const f = document.getElementById('foot'); return f && f.childElementCount > 0; }",
            timeout=15000,
        )
    except PWTimeout:
        errors.append(f"{label}: page did not hydrate (site.json fetch never resolved)")
        return errors
    page.wait_for_timeout(400)
    errors += error_errors(page, label, "boot")
    nav = page.evaluate("() => [...document.querySelectorAll('nav a[data-view]')].map(a => a.dataset.view)")
    if nav != VIEWS:
        errors.append(f"{label}: nav views {nav!r}, expected {VIEWS!r}")
    if page.evaluate("location.hash") != "#/results":
        errors.append(f"{label}: boot did not land on #/results")
    errors += focus_errors(page, label, "keyboard")
    errors += reduced_motion_errors(page, label, "motion")
    route(page, "#/throughput", label, errors, "legacy-redirect")
    if page.evaluate("location.hash") != "#/runs":
        errors.append(f"{label}/legacy-redirect: expected #/runs")
    if "Runs" not in text_of(page, "#view"):
        errors.append(f"{label}/legacy-redirect: destination is not the Runs archive")
    picks = site_picks()
    checks = {
        "results": lambda: check_results(page, label, errors, picks),
        "runs": lambda: check_runs(page, label, errors, picks),
        "method": lambda: check_method(page, label, errors, picks),
    }
    shots = ROOT / "smoke"
    shots.mkdir(exist_ok=True)
    for view in VIEWS:
        route(page, f"#/{view}", label, errors, view, wait=500)
        errors += accessibility_errors(page, label, view)
        checks[view]()
        route(page, f"#/{view}", label, errors, view, wait=400)
        page.screenshot(path=str(shots / f"{label}-{view}.png"), full_page=False)
    console = [message for message in console if "favicon" not in message]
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
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(args=["--no-sandbox"])
        for label, viewport in [
            ("desktop", {"width": 1280, "height": 900}),
            ("phone", {"width": 390, "height": 844}),
        ]:
            page = browser.new_page(viewport=viewport)
            all_errors += check_page(page, label)
            page.close()
        browser.close()
    if all_errors:
        print("SMOKE FAIL")
        for error in all_errors:
            print(" -", error)
        return 1
    print(
        f"SMOKE OK (desktop 1280px + phone 390px, {len(VIEWS)} views, "
        f"{sum(len(value) for value in CANVASES.values())} registered canvas prefixes, 0 console errors)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
