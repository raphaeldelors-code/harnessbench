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
        .filter(c => !inScroller(c) && c.getBoundingClientRect().width > vw)
        .map(c => c.id || (c.getAttribute('aria-label') || '').slice(0, 40));
    const sw = document.documentElement.scrollWidth;
    return {canv, pageOverflow: sw > vw, scrollWidth: sw, vw};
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


def phone_evidence_errors(page, label: str, where: str) -> list[str]:
    """On phones, task evidence must wrap rather than hide behind a scroller."""
    if page.evaluate("window.innerWidth >= 600"):
        return []
    issues = page.evaluate(
        """() => {
            const issues = [];
            const evidence = [...document.querySelectorAll('.table-wrap, .evidence, .walls, .qseven')]
                .filter(el => !el.closest('details:not([open])'));
            for (const el of evidence) {
                const contents = [...el.querySelectorAll('table, .wname, .wcell, a')];
                if (!contents.length) continue;
                if (!el.getClientRects().length)
                    issues.push(`${el.className || el.tagName}: evidence is hidden`);
                const rect = el.getBoundingClientRect();
                if (rect.right > innerWidth + 1 || rect.left < -1)
                    issues.push(`${el.className || el.tagName}: evidence extends outside the phone viewport`);
                for (const content of contents) {
                    for (let n = content; n; n = n.parentElement) {
                        const style = getComputedStyle(n);
                        if ((style.overflowX === 'auto' || style.overflowX === 'scroll') &&
                            n.scrollWidth > n.clientWidth + 1) {
                            issues.push(`${el.className || el.tagName}: ${n.scrollWidth}px content in ${n.clientWidth}px scroller`);
                            break;
                        }
                    }
                    if (!content.getClientRects().length) {
                        issues.push(`${content.className || content.tagName}: evidence content is hidden`);
                        continue;
                    }
                    const contentRect = content.getBoundingClientRect();
                    if (contentRect.right > innerWidth + 1 || contentRect.left < -1)
                        issues.push(`${content.className || content.tagName}: evidence content extends outside the phone viewport`);
                }
            }
            return issues;
        }"""
    )
    return [f"{label}/{where}: phone task evidence {issue}" for issue in issues]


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
    wall_leg = None
    for run in runs:
        for leg in legs_of(run):
            windows = (run.get("windows") or {}).get(leg) or []
            if any(w.get("inst") != "ALL" and w.get("wall_s") is not None for w in windows):
                wall_run = run
                wall_leg = leg
                break
        if wall_run is not None:
            break
    multi = next((r for r in runs if len(legs_of(r)) > 1), None)
    model_runs = site.get("model_runs") or []
    return {
        "site": site,
        "runs": runs,
        "model_runs": model_runs,
        "generations": site.get("generations") or [],
        "detail_run": runs[0] if runs else None,
        "model_detail": model_runs[0] if model_runs else None,
        "wall_run": wall_run,
        "wall_leg": wall_leg,
        "multi_leg_run": multi,
    }


def check_empty(page, label: str, errors: list[str], sel: str) -> None:
    """Require an honest empty panel and a link to the method instructions."""
    where = f"{label}/empty"
    if page.query_selector(f"{sel} .empty") is None:
        errors.append(f"{where}: no .empty state under {sel}")
    elif page.query_selector(f'{sel} .empty a[href="#/method"]') is None:
        errors.append(f"{where}: empty state does not link to #/method")


def error_errors(page, label: str, where: str) -> list[str]:
    """The shell's public error contract: no route may leave an error behind."""
    recorded = page.evaluate("window.__errs === undefined ? null : window.__errs")
    if recorded != []:
        return [f"{label}/{where}: window.__errs is {recorded!r}, expected []"]
    return []


def disclosure_errors(page, label: str, where: str) -> list[str]:
    """Recheck revealed disclosure content, then restore each native open state."""
    states = page.eval_on_selector_all("details", "els => els.map(el => el.open)")
    if not states:
        return []
    page.eval_on_selector_all("details", "els => els.forEach(el => { el.open = true; })")
    errors = error_errors(page, label, f"{where}/disclosures")
    errors += overflow_errors(page, label, f"{where}/disclosures")
    errors += phone_evidence_errors(page, label, f"{where}/disclosures")
    errors += accessibility_errors(page, label, f"{where}/disclosures")
    page.eval_on_selector_all(
        "details", "(els, open) => els.forEach((el, i) => { el.open = open[i]; })", states
    )
    return errors


A11Y_JS = """() => {
    const issues = [];
    const root = getComputedStyle(document.documentElement);
    const expected = {
        '--paper': '#f7f5ef', '--ink': '#172027', '--resolved': '#237a57',
        '--caveat': '#a15c00', '--unresolved': '#a13d3d', '--timeout': '#6b4f9b',
    };
    for (const [name, value] of Object.entries(expected)) {
        if (root.getPropertyValue(name).trim().toLowerCase() !== value) {
            issues.push(`token ${name} is ${root.getPropertyValue(name).trim()}, expected ${value}`);
        }
    }
    const body = getComputedStyle(document.body);
    if (parseFloat(body.fontSize) !== 16 || !body.fontFamily.includes('sans-serif')) {
        issues.push('body typography is not 16px system sans');
    }
    const h1 = document.querySelector('h1');
    if (h1 && !getComputedStyle(h1).fontFamily.includes('serif')) {
        issues.push('headline is not using the serif display stack');
    }
    const mono = document.querySelector('code, .fineprint');
    if (mono && !getComputedStyle(mono).fontFamily.includes('monospace')) {
        issues.push('identifier typography is not monospace');
    }
    const parse = value => {
        const match = value.match(/rgba?\\(([^)]+)\\)/);
        if (!match) return [0, 0, 0, 1];
        const parts = match[1].split(/[, /]+/).filter(Boolean).map(Number);
        return [parts[0], parts[1], parts[2], parts.length > 3 ? parts[3] : 1];
    };
    const blend = (fg, bg) => fg.slice(0, 3).map((v, i) => v * fg[3] + bg[i] * (1 - fg[3]));
    const luminance = color => {
        const values = color.map(v => {
            const x = v / 255;
            return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * values[0] + 0.7152 * values[1] + 0.0722 * values[2];
    };
    const ratio = (fg, bg) => {
        const a = luminance(blend(fg, bg));
        const b = luminance(bg);
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    };
    const paper = [247, 245, 239, 1];
    const ink = [23, 32, 39, 1];
    const pairs = [
        ['ink on paper', ink, paper], ['paper on ink', paper, ink],
        ['muted on paper', parse(root.getPropertyValue('--muted')), paper],
        ['resolved on paper', [35, 122, 87, 1], paper],
        ['caveat on paper', [161, 92, 0, 1], paper],
        ['unresolved on paper', [161, 61, 61, 1], paper],
        ['timeout on paper', [107, 79, 155, 1], paper],
    ];
    for (const [name, fg, bg] of pairs) {
        if (ratio(fg, bg) < 4.5) issues.push(`${name} contrast is below 4.5:1`);
    }
    for (const selector of ['.view-sub', 'header.top nav a', '.btn']) {
        const el = document.querySelector(selector);
        if (!el) continue;
        const bg = selector === '.btn' ? ink : paper;
        if (ratio(parse(getComputedStyle(el).color), bg) < 4.5) {
            issues.push(`${selector} text contrast is below 4.5:1`);
        }
    }
    const primary = 'a.brand, header.top nav a, footer#foot a, .btn, summary, nav.legs a, .target-link, .benchmark-index__link, .run-filters__type, .skip';
    for (const el of document.querySelectorAll('a, button, summary')) {
        const rect = el.getBoundingClientRect();
        if (!rect.width || !rect.height) continue;
        const isPrimary = el.matches(primary);
        const isInline = el.matches('.inline-link[data-inline-link="true"]');
        if (!isPrimary && !isInline) {
            issues.push(`${el.tagName} ${el.textContent.trim().slice(0, 40)} is neither a primary target nor a marked inline link`);
        }
        if (isPrimary && (rect.width < 39.5 || rect.height < 39.5)) {
            issues.push(`${el.tagName} ${el.className} primary target is ${Math.round(rect.width)}x${Math.round(rect.height)}px`);
        }
        if (isInline) {
            if (getComputedStyle(el).display !== 'inline' || !el.closest('p, li, dd')) {
                issues.push('inline-link exception is not an in-sentence inline link');
            }
        }
    }
    return issues;
}"""


def accessibility_errors(page, label: str, where: str) -> list[str]:
    """Check Field ledger tokens, AA contrast, typography, and primary hit areas."""
    return [f"{label}/{where}: {issue}" for issue in page.evaluate(A11Y_JS)]


def route_focus_errors(page, label: str, where: str) -> list[str]:
    """A changed hash route focuses its heading (or main) with a visible outline."""
    state = page.evaluate(
        """() => { const el = document.activeElement, s = getComputedStyle(el), r = el.getBoundingClientRect();
            return {routeFocus: el.dataset.routeFocus === 'true', tag: el.tagName,
                outline: s.outlineStyle, width: parseFloat(s.outlineWidth),
                top: r.top, left: r.left, bottom: r.bottom, right: r.right,
                vw: innerWidth, vh: innerHeight}; }"""
    )
    visible = (
        state["top"] >= 0
        and state["left"] >= 0
        and state["bottom"] <= state["vh"]
        and state["right"] <= state["vw"]
    )
    if (
        not state["routeFocus"]
        or state["tag"] not in ("H1", "MAIN")
        or state["outline"] == "none"
        or state["width"] < 2
        or not visible
    ):
        return [f"{label}/{where}: route focus is not visible: {state!r}"]
    return []


def focus_errors(page, label: str, where: str) -> list[str]:
    """Tab from a neutral focus state and require a visible, high-contrast outline."""
    page.evaluate("document.activeElement && document.activeElement.blur()")
    page.keyboard.press("Tab")
    state = page.evaluate(
        """() => { const el = document.activeElement; const s = getComputedStyle(el);
            const r = el.getBoundingClientRect(); return {
            tag: el.tagName, cls: el.className, outline: s.outlineStyle,
            width: parseFloat(s.outlineWidth), top: r.top, bottom: r.bottom,
            left: r.left, right: r.right, vw: innerWidth, vh: innerHeight }; }"""
    )
    visible = (
        state["top"] >= 0
        and state["left"] >= 0
        and state["bottom"] <= state["vh"]
        and state["right"] <= state["vw"]
    )
    if state["outline"] == "none" or state["width"] < 2 or not visible:
        return [f"{label}/{where}: keyboard focus is not visibly outlined: {state!r}"]
    return []


def reduced_motion_errors(page, label: str, where: str) -> list[str]:
    """Verify the reduced-motion media query actually disables motion."""
    page.emulate_media(reduced_motion="reduce")
    state = page.evaluate(
        """() => { const s = getComputedStyle(document.querySelector('.skip'));
            return {animation: s.animationName, transition: s.transitionDuration}; }"""
    )
    page.emulate_media(reduced_motion="no-preference")
    if state["animation"] != "none" or any(v.strip() != "0s" for v in state["transition"].split(",")):
        return [f"{label}/{where}: reduced motion is not disabled: {state!r}"]
    return []
