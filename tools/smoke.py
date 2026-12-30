#!/usr/bin/env python3
"""Headless smoke/DOM contract for the three hash-routed site views.

The walk preserves the shell, accessibility, empty-state, and navigation checks while
verifying the v5 Results explorer, complete Runs archive and filters, and exact chart value
tables at desktop and phone widths. Data-dependent expectations come from site.json; screenshots land
in smoke/.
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
from smoke_fixtures import check_empty_renderers
from smoke_helpers import (
    ROOT,
    SITE,
    accessibility_errors,
    disclosure_errors,
    error_errors,
    focus_errors,
    go,
    overflow_errors,
    phone_evidence_errors,
    reduced_motion_errors,
    route_focus_errors,
    site_picks,
    text_of,
)
from smoke_lanes import check_method_lanes
from smoke_results import check_results_data
from smoke_runs import check_runs_data
from smoke_status import check_status_fixtures
from smoke_v5_filters import check_run_filters
from smoke_v5_routes import check_results_routes
from smoke_v5_status import check_comparability_fixtures

URL = None  # set at boot (http://127.0.0.1:<port>/index.html)
VIEWS = ["results", "runs", "method"]

# Dynamic canvases are registered by aria-label prefix. Line-chart entries also
# register the Field ledger token palette, checked through their visible swatches.
LINE_PALETTE = ["--ink", "--resolved", "--caveat", "--unresolved", "--timeout"]
CANVASES = {
    "results": [],
    "runs": [
        {"prefix": "Wall time per instance"},
        {"prefix": "Prefill speed vs. context depth", "palette": LINE_PALETTE},
        {"prefix": "Decode speed vs. context depth", "palette": LINE_PALETTE},
    ],
    "method": [],
}


def route(page, hash_: str, label: str, errors: list[str], where: str, wait: int = 600) -> None:
    """Navigate and check the shell and every visible canvas on the destination."""
    previous_hash = page.evaluate("location.hash")
    go(page, hash_, wait)
    errors += error_errors(page, label, where)
    errors += overflow_errors(page, label, where)
    errors += phone_evidence_errors(page, label, where)
    errors += accessibility_errors(page, label, where)
    destination = "#/runs" if hash_.startswith("#/throughput") else hash_
    raw_view = destination.removeprefix("#/").split("/")[0].split("?")[0]
    # Unknown top-level routes deliberately fall back to Results; still audit that
    # destination rather than skipping its shell, canvas, and disclosure checks.
    view = raw_view if raw_view in VIEWS else "results"
    if view in VIEWS:
        if previous_hash != page.evaluate("location.hash"):
            errors += route_focus_errors(page, label, where)
        actual = page.evaluate(
            "() => [...document.querySelectorAll('nav a[data-view]')] "
            ".map(a => [a.dataset.view, a.getAttribute('aria-current')])"
        )
        expected = [[v, "page" if v == view else None] for v in VIEWS]
        if actual != expected:
            errors.append(f"{label}/{where}: aria-current state {actual!r}, expected {expected!r}")
        errors += check_canvases(page, label, view, CANVASES[view])
        errors += disclosure_errors(page, label, where)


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


def check_canvas_palette(canvas, palette: list[str], where: str) -> list[str]:
    """The legend and the canvas use the same registered Field ledger colors."""
    if not palette:
        return []
    issues = canvas.evaluate(
        """(c, tokens) => {
            const host = c.parentElement;
            const swatches = host ? [...host.querySelectorAll('.chart-leg .sw')] : [];
            if (!swatches.length) return ['registered palette has no visible legend swatches'];
            const root = getComputedStyle(document.documentElement);
            const normalize = value => {
                const probe = document.createElement('span');
                probe.style.color = value;
                document.body.append(probe);
                const color = getComputedStyle(probe).color;
                probe.remove();
                return color;
            };
            return swatches.map((sw, i) => {
                const expected = normalize(root.getPropertyValue(tokens[i % tokens.length]).trim());
                const actual = normalize(getComputedStyle(sw).backgroundColor);
                return actual === expected ? null :
                    `legend swatch ${i} is ${actual}, expected ${expected} from ${tokens[i % tokens.length]}`;
            }).filter(Boolean);
        }""",
        palette,
    )
    return [f"{where}: {issue}" for issue in issues]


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


def check_canvases(page, label: str, view: str, canvases: list[dict]) -> list[str]:
    """Check visible canvas registration, palette, ink, geometry, and values."""
    errors = []
    for canvas in page.query_selector_all("canvas"):
        where = f"{label}/{view}"
        aria = (canvas.get_attribute("aria-label") or "").strip()
        if not canvas.is_visible():
            errors.append(f"{where}: {aria[:48]!r} canvas is present but hidden")
            continue
        spec = next((item for item in canvases if aria.startswith(item["prefix"])), None)
        if not aria:
            errors.append(f"{where}: canvas without an aria-label")
        elif spec is None:
            errors.append(f"{where}: unregistered canvas {aria[:60]!r}")
        else:
            errors += check_canvas_palette(canvas, spec.get("palette", []), where)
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
        if metrics["cssWidth"] != metrics["hostWidth"]:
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
    check_results_data(page, label, errors, picks["site"])
    check_results_routes(page, label, errors, picks["site"], route)


def check_runs(page, label: str, errors: list[str], picks: dict) -> None:
    check_runs_data(page, label, errors, picks, route)
    check_run_filters(page, label, errors, picks["site"], route)


def check_method(page, label: str, errors: list[str], picks: dict) -> None:
    where = f"{label}/method"
    route(page, "#/method", label, errors, where)
    text = text_of(page, "#view")
    raw_text = page.eval_on_selector("#view", "el => el.textContent || ''")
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
    if "static comparability note" in raw_text:
        errors.append(f"{where}: method describes an obsolete static comparability note")
    if "groups comparable cohorts" not in raw_text:
        errors.append(f"{where}: method does not explain grouped cohort Results")
    check_method_lanes(page, label, errors, picks["site"])


def check_page(page, label: str) -> list[str]:
    errors: list[str] = []
    console: list[str] = []
    data_requests: list[str] = []
    page.on("console", lambda message: console.append(message.text) if message.type == "error" else None)
    page.on("pageerror", lambda error: console.append(str(error)))
    page.on(
        "request",
        lambda request: (
            data_requests.append(request.url) if request.url.endswith("/data/site.json") else None
        ),
    )
    page.goto(URL, wait_until="networkidle")
    try:
        page.wait_for_function(
            "() => { const f = document.getElementById('foot'); return f && f.childElementCount > 0; }",
            timeout=15000,
        )
    except PWTimeout:
        errors.append(f"{label}: page did not hydrate (site.json fetch never resolved)")
        errors += error_errors(page, label, "hydration-timeout")
        if console:
            errors.append(f"{label}: console/page errors during hydration timeout: {console[:4]}")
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
        checks[view]()
        route(page, f"#/{view}", label, errors, view, wait=400)
        page.screenshot(path=str(shots / f"{label}-{view}.png"), full_page=False)
    route(page, "#/not-a-registered-view", label, errors, "unknown-view")
    if "Results" not in text_of(page, "#view"):
        errors.append(f"{label}/unknown-view: unknown top-level route did not fall back to Results")
    route(page, "#/runs/not-a-registered-run", label, errors, "unknown-run")
    if "There is no run with id" not in text_of(page, "#view"):
        errors.append(f"{label}/unknown-run: unknown run id did not render the not-found state")
    check_empty_renderers(page, label, errors, LINE_PALETTE)
    check_status_fixtures(page, label, errors)
    check_comparability_fixtures(page, label, errors)
    if len(data_requests) != 1:
        errors.append(f"{label}: expected one site.json fetch, observed {len(data_requests)}")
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
