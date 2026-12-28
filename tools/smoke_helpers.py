"""Generic browser and data-selection helpers for the site smoke walk."""

from __future__ import annotations

import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SITE = ROOT / "site" / "public"
DATA = SITE / "data" / "site.json"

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
    """Gate page overflow and canvases outside their own scrolling containers."""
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
    """Return whether a canvas contains at least one non-transparent pixel."""
    return canvas.evaluate(
        """c => { const g = c.getContext('2d');
            const d = g.getImageData(0, 0, c.width, c.height).data;
            for (let i = 3; i < d.length; i += 4) if (d[i] > 0) return true;
            return false; }"""
    )


def text_of(page, sel: str) -> str:
    """Return rendered text, or an empty string when the selector is absent."""
    el = page.query_selector(sel)
    return el.inner_text() if el is not None else ""


def go(page, hash_: str, wait: int = 600) -> None:
    """Navigate by hash and allow the view to render."""
    page.evaluate(f"location.hash = '{hash_}'")
    page.wait_for_timeout(wait)


def legs_of(run: dict) -> list:
    """Mirror rowsOf(): legs[], else harness keys, else one unnamed leg."""
    legs = run.get("legs") or list((run.get("harnesses") or {}).keys())
    return legs if legs else [""]


def site_picks() -> dict:
    """Choose real records from the generated data for detail and canvas walks."""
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


def check_empty(page, label: str, errors: list[str], sel: str) -> None:
    """Require an honest empty panel and a link to the method instructions."""
    where = f"{label}/empty"
    if page.query_selector(f"{sel} .empty") is None:
        errors.append(f"{where}: no .empty state under {sel}")
    elif page.query_selector(f'{sel} .empty a[href="#/method"]') is None:
        errors.append(f"{where}: empty state does not link to #/method")
