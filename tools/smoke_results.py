"""Data-derived DOM checks for harness Results and run wall-time charts."""

from __future__ import annotations

import math
from urllib.parse import quote

from smoke_charts import (
    NOT_RECORDED,
    chart_table,
    fmt_int,
    fmt_resolved,
    fmt_wall,
    js_number,
    small_sample_ci,
)
from smoke_helpers import legs_of


def _encoded(value) -> str:
    return quote(str(value), safe="-_.!~*'()")


def _label(run: dict, leg: str) -> str:
    dimensions = run.get("dimensions") or {}
    harness = dimensions.get("harness") or leg or "harness"
    return f"{harness} × {run.get('model') or NOT_RECORDED}"


def harness_rows(site: dict) -> list[dict]:
    """Mirror rowsOf(): one sorted record per published harness run and leg."""
    rows = []
    for run in site.get("runs") or []:
        legs = legs_of(run)
        use = legs if legs else [""]
        for leg in use:
            stats = (run.get("harnesses") or {}).get(leg) or {}
            multi = len(use) > 1
            href = f"#/runs/{_encoded(run.get('id', ''))}"
            if multi and leg:
                href += f"?leg={_encoded(leg)}"
            rows.append(
                {
                    "run": run,
                    "leg": leg,
                    "stats": stats,
                    "x": stats.get("resolved"),
                    "n": run.get("n_instances"),
                    "label": _label(run, leg),
                    "href": href,
                    "multi": multi,
                }
            )
    # Array.prototype.sort is stable; these two passes mirror date DESC, label ASC.
    rows.sort(key=lambda row: row["label"])
    rows.sort(key=lambda row: str(row["run"].get("date") or ""), reverse=True)
    return rows


def _resolved_cell(row: dict) -> str:
    result = fmt_resolved(row["x"], row["n"])
    interval = small_sample_ci(row["x"], row["n"])
    return f"{result} · {interval}" if interval else result


def _present(value) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _windows(row: dict) -> list[dict]:
    return (row["run"].get("windows") or {}).get(row["leg"]) or []


def _wall_of(row: dict, task: str):
    for window in _windows(row):
        if window.get("inst") == task:
            return window.get("wall_s")
    return None


def _unique_caps(rows: list[dict]) -> list:
    caps = []
    for row in rows:
        cap = (row["run"].get("versions") or {}).get("per_instance_timeout_s")
        if cap is not None and cap not in caps:
            caps.append(cap)
    return caps


def _comparability_key(row: dict) -> tuple:
    """Mirror resultrows.js comparabilityGroups() without reading the DOM as truth."""
    run = row["run"]
    dimensions = run.get("dimensions") or {}
    versions = run.get("versions") or {}
    dataset = dimensions.get("dataset") or (run.get("dataset") or {}).get("name") or NOT_RECORDED
    model = run.get("model")
    quant = model.get("quant") if isinstance(model, dict) else None
    quant = quant or versions.get("model_args") or (model if isinstance(model, str) else None)
    return (
        run.get("model") or dimensions.get("model"),
        dimensions.get("config_fingerprint"),
        dataset,
        dimensions.get("instance_set"),
        dimensions.get("rig") or run.get("rig_id") or run.get("hardware"),
        versions.get("engine") or run.get("engine"),
        quant,
        dimensions.get("harness") or row["leg"],
        versions.get("per_instance_timeout_s"),
        (versions.get("harness_versions") or {}).get(row["leg"]),
        run.get("standard"),
    )


def _comparability_groups(rows: list[dict]) -> list[list[dict]]:
    groups = {}
    for row in rows:
        groups.setdefault(_comparability_key(row), []).append(row)
    return list(groups.values())


def _wall_spec(rows: list[dict]) -> dict | None:
    """Derive the exact Results wallChart inputs without reading the DOM as truth."""
    timed = [
        row
        for row in rows
        if any(w.get("inst") != "ALL" and w.get("wall_s") is not None for w in _windows(row))
    ]
    if not timed:
        return None
    tasks = []
    for row in timed:
        for window in _windows(row):
            task = window.get("inst")
            if task != "ALL" and task not in tasks:
                tasks.append(task)
    caps = _unique_caps(timed)
    cap = caps[0] if len(caps) == 1 else None
    series = [(row["label"], [_wall_of(row, task) for task in tasks]) for row in timed]
    labels = [label for label, _ in series]
    aria = f"Wall time per task — {' and '.join(labels)}, wall seconds per task"
    if cap is not None:
        aria += f", dashed line marks the {fmt_int(cap)} s per-instance cap"
    expected_rows = []
    hits = 0
    bars = 0
    for index, task in enumerate(tasks):
        cells = [[task, task]]
        for _, values in series:
            value = values[index]
            if _present(value):
                cells.append([js_number(value), f"{fmt_int(value)} s"])
            else:
                cells.append([NOT_RECORDED, NOT_RECORDED])
            if cap is not None and _present(value):
                bars += 1
                if value >= cap:
                    hits += 1
        expected_rows.append(cells)
    return {
        "aria": aria,
        "head": ["Task", *labels],
        "rows": expected_rows,
        "cap": cap,
        "hits": hits,
        "bars": bars,
    }


def _check_table(table, head: list, rows: list, where: str, errors: list[str]) -> None:
    if table is None:
        errors.append(f"{where}: wall chart has no adjacent value table")
        return
    actual_rows = [[[cell["value"], cell["text"]] for cell in row] for row in table["rows"]]
    if table["head"] != head or actual_rows != rows:
        errors.append(
            f"{where}: wall chart value table mismatch; expected {head!r} {rows!r}, "
            f"found {table['head']!r} {actual_rows!r}"
        )


def _cap_stats(row: dict, cap) -> tuple[int, int]:
    recorded = 0
    hits = 0
    for window in _windows(row):
        value = window.get("wall_s")
        if window.get("inst") == "ALL" or value is None:
            continue
        recorded += 1
        if _present(value) and value >= cap:
            hits += 1
    return recorded, hits


def _check_scorecards(page, rows: list[dict], cards: list, where: str, errors: list[str]) -> None:
    if len(cards) != len(rows):
        errors.append(f"{where}: expected {len(rows)} .scard articles, found {len(cards)}")
    caps = _unique_caps(rows)
    for index, (row, card) in enumerate(zip(rows, cards, strict=False)):
        resolved = fmt_resolved(row["x"], row["n"])
        suffix = resolved if resolved == NOT_RECORDED else f"{resolved} resolved"
        expected = {
            "run": str(row["run"].get("id") or ""),
            "leg": row["leg"],
            "x": NOT_RECORDED if row["x"] is None else js_number(row["x"]),
            "n": NOT_RECORDED if row["n"] is None else js_number(row["n"]),
            "system": row["label"],
        }
        actual = card.evaluate(
            """c => ({
                run: c.getAttribute('data-run-id') || '', leg: c.getAttribute('data-leg') || '',
                x: c.getAttribute('data-resolved') || '', n: c.getAttribute('data-n-instances') || '',
                system: c.querySelector('.scard__sys')?.textContent || '',
                result: c.querySelector('.scard__result')?.textContent || '',
                caveat: c.querySelector('.scard__caveat')?.textContent || '',
            })"""
        )
        if any(actual[key] != value for key, value in expected.items()) or not actual["result"].endswith(
            suffix
        ):
            errors.append(
                f"{where}: scorecard {index} mismatch; expected {expected!r} and {suffix!r}, found {actual!r}"
            )
        if len(caps) == 1:
            recorded, hits = _cap_stats(row, caps[0])
            phrase = f"{hits} of {recorded} task walls hit the {fmt_int(caps[0])} s cap"
            if recorded and phrase not in actual["caveat"]:
                errors.append(f"{where}: scorecard {index} missing cap caveat {phrase!r}")
    if len(caps) == 1:
        recorded = sum(_cap_stats(row, caps[0])[0] for row in rows)
        hits = sum(_cap_stats(row, caps[0])[1] for row in rows)
        if hits:
            chips = page.eval_on_selector_all(
                "#view .caveats .hchip",
                "els => els.map(e => ({text: e.textContent, title: e.getAttribute('title') || ''}))",
            )
            phrase = f"{hits} of {recorded} hit the {fmt_int(caps[0])} s cap"
            if not any(
                phrase in chip["text"] and "a timeout is not a proven failure" in chip["title"]
                for chip in chips
            ):
                errors.append(f"{where}: missing global cap caveat {phrase!r}")


def _check_forbidden(page, site: dict, where: str, errors: list[str]) -> None:
    text = page.evaluate("() => document.querySelector('#view')?.textContent || ''")
    hrefs = page.eval_on_selector_all("#view a", "els => els.map(a => a.getAttribute('href') || '')")
    for model in site.get("model_runs") or []:
        leaks = [key for key in ("id", "title", "notes") if model.get(key) and str(model[key]) in text]
        if any(str(model.get("id", "")) in href for href in hrefs) and "id" not in leaks:
            leaks.append("href")
        if leaks:
            errors.append(f"{where}: model-only content leaked from {model.get('id')!r}: {leaks}")
    titles = page.eval_on_selector_all("#view .card__title", "els => els.map(e => e.textContent)")
    for title in titles:
        if title in {"Manifest", "Tokens & limits", "Throughput by depth", "Notes"}:
            errors.append(f"{where}: model-only section title {title!r} is present")
    for phrase in ("model lane", "fast-perf", "ctx-sweep", "agentic", "model-task"):
        if phrase in text:
            errors.append(f"{where}: model-only phrase {phrase!r} is present")
    if page.query_selector("#view input[type='checkbox']") is not None:
        errors.append(f"{where}: Results contains a compare checkbox")
    if page.query_selector(
        "#view #compare, #view .compare-panel, #view [data-compare], #view [data-compare-panel]"
    ):
        errors.append(f"{where}: Results contains a comparison panel")
    if "Clear selection" in text or page.evaluate("location.hash") != "#/results":
        errors.append(f"{where}: Results retains comparison/hash state")
    if page.query_selector("#view .coverage-matrix, #view #coverage-matrix, #view [data-coverage-matrix]"):
        errors.append(f"{where}: Results contains a coverage matrix")
    if page.query_selector(
        "#view select, #view [data-cohort-picker], #view [data-axis-picker], "
        "#view [data-picker='cohort'], #view [data-picker='axis']"
    ):
        errors.append(f"{where}: Results contains a cohort/axis picker")


def _check_results_wall(page, rows: list[dict], where: str, errors: list[str]) -> None:
    specs = [_wall_spec(group) for group in _comparability_groups(rows)]
    specs = [spec for spec in specs if spec is not None]
    canvases = [
        canvas
        for canvas in page.query_selector_all("#view canvas")
        if (canvas.get_attribute("aria-label") or "").startswith("Wall time per task")
    ]
    if not specs:
        if canvases:
            errors.append(f"{where}: wall chart exists without per-instance wall data")
        return
    if len(canvases) != len(specs):
        errors.append(
            f"{where}: expected {len(specs)} comparability-group wall charts, found {len(canvases)}"
        )
        return
    for index, (canvas, spec) in enumerate(zip(canvases, specs, strict=False)):
        group_where = f"{where}/wall-group-{index + 1}"
        if canvas.get_attribute("aria-label") != spec["aria"]:
            errors.append(
                f"{group_where}: wall chart aria label {canvas.get_attribute('aria-label')!r}, "
                f"expected {spec['aria']!r}"
            )
        _check_table(chart_table(canvas), spec["head"], spec["rows"], group_where, errors)
        if spec["cap"] is not None and spec["hits"]:
            expected = (
                f"⚠️ {spec['hits']} of {spec['bars']} task bars hit the {fmt_int(spec['cap'])} s cap — "
                "a timeout is not a proven failure."
            )
            notes = page.eval_on_selector_all("#view .capnote", "els => els.map(e => e.textContent)")
            if expected not in [" ".join(note.split()) for note in notes]:
                errors.append(f"{group_where}: missing exact cap-hit note {expected!r}")


def check_results_data(page, label: str, errors: list[str], site: dict) -> None:
    """Check all Results rows, scorecards, exclusions, and wall values from site.json."""
    where = f"{label}/results"
    rows = harness_rows(site)
    grouped_rows = [row for group in _comparability_groups(rows) for row in group]
    expected = [
        [row["label"], row["href"], str(row["run"].get("id") or ""), _resolved_cell(row)]
        for row in grouped_rows
    ]
    actual = page.eval_on_selector_all(
        "#leaderboard table.tbl tbody tr",
        """rows => rows.map(tr => {
            const cells = [...tr.cells], a = cells[0]?.querySelector('a');
            return [cells[0]?.textContent || '', a?.getAttribute('href') || '',
                a?.getAttribute('title') || '', cells[2]?.textContent || ''];
        })""",
    )
    if actual != expected:
        errors.append(f"{where}: leaderboard rows mismatch; expected {expected!r}, found {actual!r}")
    _check_scorecards(page, rows, page.query_selector_all("#view article.scard"), where, errors)
    _check_forbidden(page, site, where, errors)
    _check_results_wall(page, rows, where, errors)


def check_run_wall_data(page, label: str, errors: list[str], run: dict, leg: str) -> None:
    """Check a run-detail bar chart only when that leg actually has wall values."""
    where = f"{label}/runs/{run.get('id')}/{leg}"
    walls = {}
    for window in (run.get("windows") or {}).get(leg) or []:
        walls[window.get("inst")] = window.get("wall_s")
    known = [(task, value) for task, value in walls.items() if task != "ALL"]
    known.sort(key=lambda item: item[1] if _present(item[1]) else 0, reverse=True)
    top = known[:15]
    prefix = f"Wall time per instance for {leg}"
    canvases = [
        canvas
        for canvas in page.query_selector_all("#view canvas")
        if (canvas.get_attribute("aria-label") or "").startswith(prefix)
    ]
    if not any(_present(value) for _, value in top):
        if canvases:
            errors.append(f"{where}: wall chart exists without numeric per-instance values")
        return
    if len(canvases) != 1:
        errors.append(f"{where}: expected one run wall chart, found {len(canvases)}")
        return
    canvas = canvases[0]
    aria = f"{prefix}, longest first"
    if canvas.get_attribute("aria-label") != aria:
        errors.append(
            f"{where}: wall chart aria label {canvas.get_attribute('aria-label')!r}, expected {aria!r}"
        )
    rows = []
    for task, value in top:
        if _present(value):
            rows.append([[task, task], [js_number(value), fmt_wall(value)]])
        else:
            rows.append([[task, task], [NOT_RECORDED, NOT_RECORDED]])
    _check_table(chart_table(canvas), ["Task", "Value"], rows, where, errors)
