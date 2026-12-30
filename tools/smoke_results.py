"""Data-derived Results explorer checks and the retained run-detail wall chart contract."""

from __future__ import annotations

import math
import re

from smoke_charts import (
    NOT_RECORDED,
    chart_table,
    fmt_int,
    fmt_resolved,
    fmt_wall,
    js_number,
    wilson_interval,
)
from smoke_run_common import encoded, present
from smoke_v5_speed import check_speed_section

TYPES = (
    ("all", "🗂️", "All benchmarks", None),
    ("harness-comparison", "🧪", "Harness comparison", "harness"),
    ("task-success", "🧠", "Task success", "model"),
    ("context-depth", "⚡", "Context depth", None),
)


def _dimensions(run: dict) -> dict:
    value = run.get("dimensions")
    return value if isinstance(value, dict) else {}


def _finite(value) -> bool:
    if value is None or value == "":
        return False
    try:
        return math.isfinite(float(value))
    except (TypeError, ValueError):
        return False


def _number(value) -> float | int | None:
    return value if _finite(value) else None


def _valid(x, n) -> bool:
    return _finite(x) and _finite(n) and float(n) > 0 and float(x) >= 0 and float(x) <= float(n)


def _contaminated(run: dict | None) -> bool:
    if not run:
        return False
    notes = run.get("notes")
    caveats = run.get("caveats")
    text = "\n".join(
        str(value) for value in [notes, *(caveats if isinstance(caveats, list) else [])] if value
    )
    return "LEG CONTAMINATED" in text or re.search(r"infrastructure failure", text, re.I) is not None


def _dataset(cohort: dict):
    held = cohort.get("held") if isinstance(cohort.get("held"), dict) else {}
    dataset = cohort.get("dataset") if isinstance(cohort.get("dataset"), dict) else {}
    return held.get("dataset") or dataset.get("name") or None


def derive_cohorts(site: dict) -> list[dict]:
    """Mirror benchmark.js deriveCohorts, including aliases and invalid-measure handling."""
    harnesses = {run.get("id"): run for run in site.get("runs") or [] if isinstance(run, dict)}
    models = {run.get("id"): run for run in site.get("model_runs") or [] if isinstance(run, dict)}
    result = []
    for published in site.get("cohorts") or []:
        if not isinstance(published, dict):
            continue
        cohort = dict(published)
        cohort["id"] = str(cohort.get("id") or "")
        cohort["alias"] = _dataset(cohort)
        rows = []
        members = cohort.get("members") if isinstance(cohort.get("members"), list) else []
        for member in members:
            if not isinstance(member, dict):
                member = {"run": member}
            run_id = str(member.get("run") or "")
            kind = cohort.get("kind")
            run = (harnesses if kind == "harness" else models if kind == "model" else {}).get(run_id)
            stats = (
                ((run.get("harnesses") or {}).get(member.get("label")) or {})
                if kind == "harness" and isinstance(run, dict)
                else (run.get("agentic") or {})
                if isinstance(run, dict)
                else {}
            )
            x, n = (
                stats.get("resolved"),
                run.get("n_instances") if kind == "harness" and run else stats.get("n_instances"),
            )
            measured = _valid(x, n)
            efficiency = _number(stats.get("resolved_per_gpu_h"))
            legs = (
                run.get("legs")
                if isinstance(run, dict) and isinstance(run.get("legs"), list) and run["legs"]
                else list((run.get("harnesses") or {}).keys())
                if isinstance(run, dict) and isinstance(run.get("harnesses"), dict)
                else []
            )
            rows.append(
                {
                    "run": run,
                    "runId": run_id,
                    "label": NOT_RECORDED if member.get("label") is None else str(member.get("label")),
                    "leg": member.get("label"),
                    "multi": len(legs) > 1,
                    "x": float(x) if measured else None,
                    "n": float(n) if measured else None,
                    "efficiency": efficiency,
                    "pct": float(x) / float(n) if measured else None,
                    "ci": wilson_interval(float(x), float(n), 1.96) if measured else None,
                    "date": run.get("date") if isinstance(run, dict) else None,
                    "contaminated": _contaminated(run),
                }
            )
        cohort["rows"] = rows
        result.append(cohort)
    counts = {}
    for cohort in result:
        if cohort["alias"]:
            counts[cohort["alias"]] = counts.get(cohort["alias"], 0) + 1
    for cohort in result:
        unique = cohort["alias"] and counts.get(cohort["alias"]) == 1
        cohort["indexValue"] = cohort["alias"] if unique else cohort["id"]
        cohort["indexLabel"] = cohort["alias"] if unique else cohort["id"] or cohort["alias"] or NOT_RECORDED
    return result


def _type(bench):
    if bench is None or bench in ("", "all"):
        return TYPES[0]
    return next((item for item in TYPES if item[0] == str(bench)), None)


def resolve_cohorts(cohorts: list[dict], bench):
    type_ = _type(bench)
    if type_ and type_[0] != "all":
        if type_[0] == "context-depth":
            return {"status": "context-depth", "cohorts": [], "type": type_}
        return {
            "status": "selected",
            "cohorts": [c for c in cohorts if c.get("kind") == type_[3]],
            "type": type_,
        }
    if bench is None or bench in ("", "all"):
        return {"status": "all", "cohorts": cohorts, "type": type_}
    value = str(bench)
    exact = [c for c in cohorts if c["id"] == value]
    if len(exact) == 1:
        return {"status": "selected", "cohorts": exact, "type": None}
    if len(exact) > 1:
        return {"status": "ambiguous", "cohorts": [], "value": value, "type": None}
    aliases = [c for c in cohorts if c["alias"] == value]
    if len(aliases) == 1:
        return {"status": "selected", "cohorts": aliases, "type": None}
    if len(aliases) > 1:
        return {"status": "ambiguous", "cohorts": [], "value": value, "type": None}
    return {"status": "unknown", "cohorts": [], "value": value, "type": None}


def ordered_rows(rows: list[dict]) -> tuple[list[dict], list[dict]]:
    chart = [row for row in rows if not row["contaminated"] and row["pct"] is not None and row["ci"]]
    chart.sort(key=lambda row: (-row["pct"], row["label"], row["runId"]))
    chart_ids = {id(row) for row in chart}
    return chart, chart + [row for row in rows if id(row) not in chart_ids]


def _overlap(rows: list[dict]) -> bool:
    return any(
        a["ci"][0] <= b["ci"][1] and b["ci"][0] <= a["ci"][1]
        for i, a in enumerate(rows)
        for b in rows[i + 1 :]
    )


def _pct(value) -> str:
    from smoke_charts import js_fixed

    return f"{js_fixed(100 * value, 1)}%"


def _interval(row: dict) -> str:
    return f"95% CI {_pct(row['ci'][0])}–{_pct(row['ci'][1])}" if row["ci"] else NOT_RECORDED


def _efficiency(row: dict) -> str:
    if row["efficiency"] is None:
        return NOT_RECORDED
    from smoke_run_common import num

    return f"{num(row['efficiency'], 2)} resolved/GPU-h"


def _evidence(row: dict) -> str | None:
    if not row["runId"]:
        return None
    leg = f"?leg={encoded(row['leg'])}" if row["multi"] and row["leg"] else ""
    return f"#/runs/{encoded(row['runId'])}{leg}"


def _model_name(value):
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return value.get("slug") or value.get("name")
    return None


def global_summary(site: dict) -> dict:
    models = site.get("models") if isinstance(site.get("models"), list) else []
    model_runs = site.get("model_runs") if isinstance(site.get("model_runs"), list) else []
    runs = (site.get("runs") if isinstance(site.get("runs"), list) else []) + model_runs
    keys = set()

    def add(value):
        key = _model_name(value)
        if key not in (None, ""):
            keys.add(str(key))

    for model in models:
        add(model)
    for run in runs:
        if isinstance(run, dict):
            add(_model_name(run.get("model")) or _model_name(_dimensions(run).get("model")))
    count = len(keys) or len(models)
    groups = len(site.get("cohorts") or [])
    speed = sum(
        isinstance(run, dict) and _dimensions(run).get("dataset") == "ctx-sweep" for run in model_runs
    )
    text = f"Global: {fmt_int(count)} {'model' if count == 1 else 'models'} · {fmt_int(groups)} {'comparable group' if groups == 1 else 'comparable groups'} · {fmt_int(speed)} {'context-depth run' if speed == 1 else 'context-depth runs'}"
    return {"modelCount": count, "comparableGroupCount": groups, "contextDepthRunCount": speed, "text": text}


def _check_indexes(page, cohorts: list[dict], resolution: dict, bench, where: str, errors: list[str]) -> None:
    type_ = _type(bench)
    expected = [
        [
            f"#/results?bench={encoded(item[0])}",
            item[1] + item[2],
            "page" if type_ and type_[0] == item[0] else None,
        ]
        for item in TYPES
    ]
    actual = page.eval_on_selector_all(
        ".benchmark-type-index a.benchmark-index__link",
        "els => els.map(a => [a.getAttribute('href') || '', a.textContent || '', a.getAttribute('aria-current')])",
    )
    if actual != expected:
        errors.append(f"{where}: benchmark type index mismatch; expected {expected!r}, found {actual!r}")
    expected = [["#/results?bench=all", "🗂️All benchmarks", "page" if resolution["status"] == "all" else None]]
    for cohort in cohorts:
        emoji = "🧪" if cohort.get("kind") == "harness" else "🤖" if cohort.get("kind") == "model" else "📊"
        active = (
            resolution["status"] == "selected"
            and not resolution.get("type")
            and resolution["cohorts"]
            and resolution["cohorts"][0]["id"] == cohort["id"]
        )
        expected.append(
            [
                f"#/results?bench={encoded(cohort['indexValue'])}",
                emoji + cohort["indexLabel"],
                "page" if active else None,
            ]
        )
    actual = page.eval_on_selector_all(
        ".benchmark-cohort-index a.benchmark-index__link",
        "els => els.map(a => [a.getAttribute('href') || '', a.textContent || '', a.getAttribute('aria-current')])",
    )
    if actual != expected:
        errors.append(f"{where}: cohort index mismatch; expected {expected!r}, found {actual!r}")


def _check_summary(page, visible: list[dict], resolution: dict, where: str, errors: list[str]) -> None:
    rows = [row for cohort in visible for row in cohort["rows"]]
    run_count = len({row["runId"] for row in rows if row["runId"]})
    scope = (
        "All"
        if resolution["status"] == "all"
        else "Speed"
        if resolution["status"] == "context-depth"
        else "Filter"
    )
    nb = "\xa0"
    text = f"{scope}: {fmt_int(len(visible))}{nb}{'cohort' if len(visible) == 1 else 'cohorts'}{nb}displayed · {fmt_int(len(rows))}{nb}system{nb}{'row' if len(rows) == 1 else 'rows'} · {fmt_int(run_count)}{nb}referenced{nb}{'run' if run_count == 1 else 'runs'}"
    actual = page.eval_on_selector(".benchmark-summary", "el => el.textContent || ''")
    if actual != text:
        errors.append(f"{where}: summary mismatch; expected {text!r}, found {actual!r}")


def _check_cohort(page, cohort: dict, where: str, errors: list[str]) -> None:
    cid = cohort["id"]
    where = f"{where}/{cid}"
    section = page.query_selector(f'.benchmark-cohort[data-cohort-id="{cid}"]')
    if section is None:
        errors.append(f"{where}: missing cohort section")
        return
    rows = cohort["rows"]
    title = f"{('🧪' if cohort.get('kind') == 'harness' else '🤖' if cohort.get('kind') == 'model' else '📊')} {cohort['indexLabel']}"
    if section.eval_on_selector(".card__title", "el => el.textContent || ''") != title:
        errors.append(f"{where}: cohort title mismatch")
    note = f"{fmt_int(len(rows))} system {'row' if len(rows) == 1 else 'rows'}"
    if section.eval_on_selector(".card__note", "el => el.textContent || ''") != note:
        errors.append(f"{where}: cohort row count mismatch")
    if not rows:
        if (
            "No benchmark rows are recorded for this cohort."
            not in (section.query_selector(".empty") or section).text_content()
        ):
            errors.append(f"{where}: missing honest empty cohort state")
        return
    chart, ordered = ordered_rows(rows)
    expected_order = (
        "Indicative order — intervals overlap"
        if _overlap(chart)
        else "Descriptive order — intervals do not overlap"
        if len(chart) > 1
        else "No cross-system ordering is implied"
    )
    order = section.query_selector(".benchmark-order")
    if order is None or (order.text_content() or "") != expected_order:
        errors.append(f"{where}: ordering disclosure mismatch; expected {expected_order!r}")
    if (
        any(row["contaminated"] for row in rows)
        and "LEG CONTAMINATED" not in (section.query_selector(".benchmark-caveat") or section).text_content()
    ):
        errors.append(f"{where}: missing contamination caveat")
    if not chart:
        empty = section.query_selector(".benchmark-chart .chart-empty")
        if empty is None or "No clean, recorded rows to chart" not in (empty.text_content() or ""):
            errors.append(f"{where}: missing empty chart explanation")
    else:
        for svg in section.query_selector_all(".benchmark-chart svg.benchmark-chart__svg"):
            expected_aria = f"{cohort['indexLabel']}: resolved rates with Wilson 95% intervals"
            if svg.get_attribute("aria-label") != expected_aria:
                errors.append(f"{where}: SVG accessible label mismatch")
            bars = svg.query_selector_all(".benchmark-bar")
            if len(bars) != len(chart):
                errors.append(f"{where}: SVG bar count {len(bars)} != {len(chart)}")
            for bar, row in zip(bars, chart, strict=False):
                expected = f"{row['label']}: {fmt_resolved(row['x'], row['n'])}; {_interval(row)}"
                if bar.get_attribute("aria-label") != expected:
                    errors.append(f"{where}: SVG bar label mismatch; expected {expected!r}")
    wrap = section.query_selector(".benchmark-values")
    table = wrap.query_selector("table.tbl") if wrap is not None else None
    if table is None:
        errors.append(f"{where}: missing native benchmark values table")
        return
    head = table.eval_on_selector_all("thead th", "els => els.map(el => el.textContent || '')")
    expected_head = ["System", "Resolved", "Wilson 95% CI (z=1.96)", "Efficiency", "Date", "Evidence"]
    if head != expected_head or wrap.get_attribute("data-cohort-id") != cid:
        errors.append(f"{where}: values table headers/cohort identity mismatch")
    actual = table.eval_on_selector_all(
        "tbody tr",
        "rows => rows.map(row => ({run: row.dataset.runId || '', cells: [...row.cells].map(cell => ({text: cell.textContent || '', label: cell.dataset.label || '', link: cell.querySelector('a')?.getAttribute('href') || null}))}))",
    )
    if len(actual) != len(ordered):
        errors.append(f"{where}: values row count mismatch")
    for got, row in zip(actual, ordered, strict=False):
        href = _evidence(row)
        system = row["label"] + (
            " ⚠️ LEG CONTAMINATED — not a capability verdict; excluded from ranking and chart ordering"
            if row["contaminated"]
            else ""
        )
        expected = [
            system,
            fmt_resolved(row["x"], row["n"]),
            _interval(row),
            _efficiency(row),
            row["date"] or NOT_RECORDED,
            "Open run evidence" if href else NOT_RECORDED,
        ]
        if (
            got["run"] != row["runId"]
            or [cell["text"] for cell in got["cells"]] != expected
            or [cell["label"] for cell in got["cells"]] != expected_head
            or got["cells"][-1]["link"] != href
        ):
            errors.append(
                f"{where}/{row['runId']}: values row mismatch; expected {expected!r}, found {got!r}"
            )


def _check_forbidden_v4(page, where: str, errors: list[str]) -> None:
    if page.query_selector(
        "#leaderboard, #statband, #view .scard, #view .compare-panel, #view #compare, #view input[type='checkbox']"
    ):
        errors.append(f"{where}: obsolete v4 leaderboard/statband/scorecard/compare DOM remains")
    if page.query_selector("#view canvas[aria-label^='Wall time per task']"):
        errors.append(f"{where}: obsolete Results wall chart remains")


def check_results_data(page, label: str, errors: list[str], site: dict, bench=None) -> None:
    """Check type/cohort navigation, exact values, ordering, and speed visibility from site.json."""
    if bench is None:
        hash_ = page.evaluate("location.hash") or ""
        bench = hash_.split("bench=", 1)[1].split("&", 1)[0] if "bench=" in hash_ else None
        if bench is not None:
            from urllib.parse import unquote as decode

            bench = decode(bench)
    where = f"{label}/results"
    cohorts = derive_cohorts(site)
    resolution = resolve_cohorts(cohorts, bench)
    _check_indexes(page, cohorts, resolution, bench, where, errors)
    summary = global_summary(site)
    actual_summary = page.eval_on_selector(
        ".benchmark-global-summary",
        "el => ({text: el.textContent || '', model: el.dataset.modelCount, groups: el.dataset.comparableGroupCount, speed: el.dataset.contextDepthRunCount})",
    )
    expected_summary = {
        "text": summary["text"],
        "model": str(summary["modelCount"]),
        "groups": str(summary["comparableGroupCount"]),
        "speed": str(summary["contextDepthRunCount"]),
    }
    if actual_summary != expected_summary:
        errors.append(
            f"{where}: global summary mismatch; expected {expected_summary!r}, found {actual_summary!r}"
        )
    _check_forbidden_v4(page, where, errors)
    status = resolution["status"]
    if status in ("unknown", "ambiguous"):
        empty = page.query_selector(".empty")
        value = resolution["value"]
        sentence = (
            f"Ambiguous benchmark “{value}”: the dataset alias matches more than one cohort. Use a full cohort id from the index."
            if status == "ambiguous"
            else f"Unknown benchmark “{value}”. Choose a benchmark from the index."
        )
        if empty is None or sentence not in (empty.text_content() or ""):
            errors.append(f"{where}: missing honest {status} state")
        check_speed_section(
            page,
            label,
            errors,
            site,
            where,
            _type(bench) is None or _type(bench)[0] in ("all", "context-depth"),
        )
        return
    visible = resolution["cohorts"]
    if status != "context-depth" and not visible:
        type_ = resolution.get("type")
        sentence = (
            f"No {type_[2].lower()} cohorts are recorded in the loaded data."
            if type_ and type_[0] != "all"
            else "No benchmark cohorts are available in the loaded data."
        )
        empty = page.query_selector(".empty")
        if empty is None or sentence not in (empty.text_content() or ""):
            errors.append(f"{where}: missing honest empty cohort state")
        check_speed_section(
            page,
            label,
            errors,
            site,
            where,
            _type(bench) is None or _type(bench)[0] in ("all", "context-depth"),
        )
        return
    _check_summary(page, visible, resolution, where, errors)
    sections = page.query_selector_all(".benchmark-cohort")
    if [section.get_attribute("data-cohort-id") for section in sections] != [
        cohort["id"] for cohort in visible
    ]:
        errors.append(f"{where}: visible cohort order mismatch")
    else:
        for _section, cohort in zip(sections, visible, strict=False):
            _check_cohort(page, cohort, where, errors)
    show_speed = _type(bench) is None or _type(bench)[0] in ("all", "context-depth")
    check_speed_section(page, label, errors, site, where, show_speed)


def check_run_wall_data(page, label: str, errors: list[str], run: dict, leg: str) -> None:
    """Check a run-detail bar chart only when that leg actually has wall values."""
    where = f"{label}/runs/{run.get('id')}/{leg}"
    walls = {window.get("inst"): window.get("wall_s") for window in (run.get("windows") or {}).get(leg) or []}
    known = [(task, value) for task, value in walls.items() if task != "ALL"]
    known.sort(key=lambda item: item[1] if present(item[1]) else 0, reverse=True)
    top = known[:15]
    prefix = f"Wall time per instance for {leg}"
    canvases = [
        canvas
        for canvas in page.query_selector_all("#view canvas")
        if (canvas.get_attribute("aria-label") or "").startswith(prefix)
    ]
    if not any(present(value) for _, value in top):
        if canvases:
            errors.append(f"{where}: wall chart exists without numeric per-instance values")
        return
    if len(canvases) != 1:
        errors.append(f"{where}: expected one run wall chart, found {len(canvases)}")
        return
    canvas = canvases[0]
    aria = f"{prefix}, longest first"
    if canvas.get_attribute("aria-label") != aria:
        errors.append(f"{where}: wall chart aria label mismatch")
    rows = []
    for task, value in top:
        rows.append(
            [
                [task, task],
                [js_number(value), fmt_wall(value)] if present(value) else [NOT_RECORDED, NOT_RECORDED],
            ]
        )
    table = chart_table(canvas)
    actual = (
        None
        if table is None
        else (table["head"], [[[cell["value"], cell["text"]] for cell in row] for row in table["rows"]])
    )
    expected = (["Task", "Value"], rows)
    if actual != expected:
        errors.append(f"{where}: wall chart value table mismatch; expected {expected!r}, found {actual!r}")
