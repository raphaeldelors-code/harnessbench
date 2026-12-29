"""Shared data-derived expectations for the Runs archive and detail smoke checks."""

from __future__ import annotations

import math
from urllib.parse import quote, unquote

from smoke_charts import NOT_RECORDED, fmt_int, fmt_resolved, js_fixed, small_sample_ci
from smoke_helpers import ROOT, text_of

GH_BLOB = "https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/"
GH_TREE = "https://github.com/raphaeldelors-code/harnessbench/tree/main/runs/"
DEPTH_ORDER = ["empty", "30pct", "55pct", "80pct"]


def encoded(value) -> str:
    return quote(str(value), safe="-_.!~*'()")


def present(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def dimensions(run: dict) -> dict:
    value = run.get("dimensions")
    return value if isinstance(value, dict) else {}


def int_text(value) -> str:
    return NOT_RECORDED if value is None else fmt_int(value)


def num(value, digits: int = 2) -> str:
    if value is None:
        return NOT_RECORDED
    try:
        number = float(value)
    except (TypeError, ValueError):
        return NOT_RECORDED
    if not math.isfinite(number):
        return NOT_RECORDED
    text = js_fixed(number, digits)
    return text.rstrip("0").rstrip(".") if "." in text else text


def rate(value) -> str:
    return NOT_RECORDED if value is None else f"{num(value, 1)} t/s"


def hours(value) -> str:
    return NOT_RECORDED if value is None else f"{num(value, 2)} h"


def percent(value) -> str:
    return NOT_RECORDED if value is None else f"{num(value, 2)}%"


def tokens(value) -> str:
    if value is None:
        return NOT_RECORDED
    if value >= 1e6:
        return f"{js_fixed(value / 1e6)}M"
    if value >= 1e3:
        return f"{js_fixed(value / 1e3)}k"
    return str(math.floor(value + 0.5))


def token_total(stats: dict):
    values = [stats.get(key) for key in ("input_tokens", "output_tokens", "cache_tokens")]
    return sum(values) if all(present(value) for value in values) else None


def table_cell(value) -> str:
    """Mirror ui.table's null/empty-string missing-cell rule."""
    if value is None or value == "":
        return NOT_RECORDED
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return str(int(value)) if float(value).is_integer() else str(value)
    return str(value)


def run_legs(run: dict) -> list:
    legs = run.get("legs")
    if isinstance(legs, list) and legs:
        return legs
    harnesses = run.get("harnesses")
    return list(harnesses.keys()) if isinstance(harnesses, dict) else []


def is_agentic(run: dict) -> bool:
    ag = run.get("agentic")
    if not isinstance(ag, dict):
        return False
    tally = any(present(ag.get(key)) for key in ("resolved", "unresolved", "empty"))
    instances = isinstance(ag.get("per_instance"), list) and bool(ag["per_instance"])
    return tally or instances


def branch(run: dict) -> str:
    if dimensions(run).get("dataset") == "ctx-sweep":
        return "ctx-sweep"
    return "agentic" if is_agentic(run) else "unsupported measurement"


def published_payload(run: dict) -> bool:
    rows = run.get("rows")
    return isinstance(rows, list) and bool(rows) and isinstance(run.get("cells"), list)


def entries(site: dict) -> list[dict]:
    result = [
        {"run": run, "lane": lane, "index": index}
        for lane, key in (("harness", "runs"), ("model", "model_runs"))
        for index, run in enumerate(site.get(key) or [])
    ]
    # Stable passes mirror date DESC, id ASC, lane/index ASC in runsview.js.
    result.sort(key=lambda entry: (entry["lane"], entry["index"]))
    result.sort(key=lambda entry: str(entry["run"].get("id") or ""))
    result.sort(key=lambda entry: str(entry["run"].get("date") or ""), reverse=True)
    return result


def model_system(run: dict) -> str:
    model = run.get("model") if isinstance(run.get("model"), dict) else {}
    dims = dimensions(run)
    slug = model.get("slug") or dims.get("model") or NOT_RECORDED
    harness = dims.get("harness")
    return f"{slug} × {harness}" if harness and harness != "none" else slug


def harness_system(run: dict, legs: list) -> str:
    dims = dimensions(run)
    leg = legs[0] if len(legs) == 1 else None
    system = f"{dims.get('harness') or leg or 'harness'} × {run.get('model') or NOT_RECORDED}"
    return system + (f" ({', '.join(legs)})" if len(legs) > 1 else "")


def _resolved_text(x, n, separator: str = " · ") -> str:
    result = fmt_resolved(x, n)
    interval = small_sample_ci(x, n)
    return f"{result}{separator}{interval}" if interval else result


def harness_counts(run: dict, legs: list) -> str:
    if not legs:
        return f"resolved {_resolved_text(None, run.get('n_instances'))}"
    harnesses = run.get("harnesses") if isinstance(run.get("harnesses"), dict) else {}
    return "; ".join(
        f"{leg}: {_resolved_text((harnesses.get(leg) or {}).get('resolved'), run.get('n_instances'))}"
        for leg in legs
    )


def outcome_emoji(x, n, stats: dict) -> str:
    if x is None or n is None or not n:
        return "📭"
    unresolved = stats.get("unresolved") or 0
    empty = stats.get("empty") or 0
    partial = stats.get("partial") or 0
    if empty == n and not unresolved and not partial:
        return "⚠️"
    if x == 0 and unresolved == n and not empty and not partial:
        return "❌"
    if partial > 0 or empty > 0 or unresolved > 0 or x != n:
        return "⚠️"
    return "✅"


def harness_statuses(run: dict, legs: list) -> list[str]:
    n = run.get("n_instances")
    if not legs:
        return [f"📭 not recorded — {_resolved_text(None, n)}"]
    raw_harnesses = run.get("harnesses")
    harnesses = raw_harnesses if isinstance(raw_harnesses, dict) else {}
    labels = {"✅": "resolved", "❌": "unresolved", "📭": "not recorded"}
    result = []
    for leg in legs:
        stats = harnesses.get(leg) or {}
        x = stats.get("resolved")
        emoji = outcome_emoji(x, n, stats)
        label = labels.get(emoji, "partial / empty / caveat")
        result.append(f"{emoji} {leg}: {label} — {_resolved_text(x, n)}")
    return result


def model_counts(run: dict) -> str:
    kind = branch(run)
    rows = run.get("rows") if isinstance(run.get("rows"), list) else None
    if kind == "agentic":
        ag = run.get("agentic") if isinstance(run.get("agentic"), dict) else {}
        return (
            f"resolved {_resolved_text(ag.get('resolved'), ag.get('n_instances'))}; "
            f"unresolved {int_text(ag.get('unresolved'))}; empty {int_text(ag.get('empty'))}"
        )
    if kind == "ctx-sweep":
        peak = max((row.get("pp") for row in rows or [] if present(row.get("pp"))), default=None)
        count = str(len(rows)) if rows is not None else NOT_RECORDED
        return f"per-depth rows: {count}; peak prefill: {rate(peak)}"
    count = str(len(rows)) if rows is not None else NOT_RECORDED
    return f"Unsupported measurement; resolved {NOT_RECORDED}; raw rows {count}"


def card_with_title(page, title: str):
    for card in page.query_selector_all("#view .card"):
        heading = card.query_selector(".card__title")
        if heading is not None and heading.text_content() == title:
            return card
    return None


def table_rows(card) -> list[list[str]]:
    return card.evaluate(
        """c => [...c.querySelectorAll('table.tbl tbody tr')].map(tr =>
            [...tr.cells].map(td => td.textContent))"""
    )


def value_table(card):
    return card.evaluate(
        """c => { const t = c.querySelector('div.table-wrap.chart-values[data-chart-values="true"]');
            if (!t) return null;
            return {head: [...t.querySelectorAll('thead th')].map(th => th.textContent),
                rows: [...t.querySelectorAll('tbody tr')].map(tr =>
                    [...tr.cells].map(td => [td.getAttribute('data-value'), td.textContent]))}; }"""
    )


def check_table(actual, head: list, rows: list, where: str, errors: list[str]) -> None:
    if actual is None or actual["head"] != head or actual["rows"] != rows:
        errors.append(f"{where}: table mismatch; expected {head!r} {rows!r}, found {actual!r}")


def evidence_path(path: str) -> str:
    return "/".join(encoded(part) for part in path.split("/"))


def explicit_evidence_urls(run: dict) -> list[str]:
    supplied = run.get("evidence")
    if supplied is None:
        supplied = []
    elif not isinstance(supplied, list):
        supplied = [supplied]
    run_id = str(run.get("id") or "")
    result = []
    for entry in supplied:
        if isinstance(entry, str):
            raw = entry
        elif isinstance(entry, dict):
            raw = entry.get("href") or entry.get("url") or entry.get("path")
        else:
            continue
        if not raw:
            continue
        value = str(raw)
        if value.startswith(("http://", "https://", "#", "/")):
            href = value
        elif value.startswith("runs/"):
            href = f"{GH_BLOB}{evidence_path(value)}"
        else:
            href = f"{GH_BLOB}{encoded(run_id)}/{evidence_path(value)}"
        if href not in result:
            result.append(href)
    return result


def evidence_urls(run: dict) -> list[str]:
    result = explicit_evidence_urls(run)
    run_id = str(run.get("id") or "")
    if published_payload(run) and run_id:
        standard = [
            f"{GH_TREE}{encoded(run_id)}",
            f"{GH_BLOB}{encoded(run_id)}/run.json",
            f"{GH_BLOB}{encoded(run_id)}/data/model_results.json",
        ]
        result.extend(href for href in standard if href not in result)
    return result


def receipt_evidence_url(run: dict) -> str | None:
    links = evidence_urls(run)
    if not links:
        return None
    run_id = str(run.get("id") or "")
    standard = f"{GH_BLOB}{encoded(run_id)}/run.json" if published_payload(run) and run_id else None
    return standard if standard in links else links[0]


def check_local_links(hrefs: list[str], where: str, errors: list[str]) -> None:
    for href in hrefs:
        for marker in ("/blob/main/", "/tree/main/"):
            if "github.com/raphaeldelors-code/harnessbench" in href and marker in href:
                relative = unquote(href.split(marker, 1)[1])
                if not (ROOT / relative).exists():
                    errors.append(f"{where}: raw evidence link does not resolve locally: {href}")
                break


def check_evidence(page, entry: dict, where: str, errors: list[str], leg: str | None = None) -> None:
    run = entry["run"]
    run_id = str(run.get("id") or "")
    # Evidence must be in its own region, not satisfied by a link elsewhere.
    evidence_selector = "#view .qseven a" if entry["lane"] == "harness" else "#view .evidence a"
    hrefs = page.eval_on_selector_all(evidence_selector, "els => els.map(a => a.getAttribute('href') || '')")
    check_local_links(hrefs, where, errors)
    if entry["lane"] == "harness":
        expected = [f"{GH_BLOB}{encoded(run_id)}/run.json", f"{GH_BLOB}{encoded(run_id)}/data/results.json"]
        if run.get("versions"):
            expected.append(f"{GH_BLOB}{encoded(run_id)}/data/versions.json")
        windows = (run.get("windows") or {}).get(leg) if leg is not None else None
        if leg is None:
            windows = [window for values in (run.get("windows") or {}).values() for window in values]
        if windows:
            expected.append(f"{GH_BLOB}{encoded(run_id)}/data/windows_{leg}.jsonl")
    else:
        expected = evidence_urls(run)
        if not expected and "Evidence: Not recorded" not in text_of(page, "#view .evidence"):
            errors.append(f"{where}: record without evidence must say Evidence: Not recorded")
    for href in expected:
        if href not in hrefs:
            errors.append(f"{where}: missing raw evidence link {href}")


def depth_label(leg) -> str:
    if leg is None or leg == "":
        return NOT_RECORDED
    return "empty" if leg == "empty" else str(leg).replace("pct", "%", 1)


def depth_rank(leg) -> int:
    return DEPTH_ORDER.index(leg) if leg in DEPTH_ORDER else len(DEPTH_ORDER)


def sorted_depth_rows(rows) -> list:
    if not isinstance(rows, list):
        return []
    return [
        row
        for _, row in sorted(
            enumerate(rows),
            key=lambda pair: (depth_rank(pair[1].get("leg")), str(pair[1].get("leg") or ""), pair[0]),
        )
    ]
