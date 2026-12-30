"""Results explorer orchestration and retained run-detail wall chart checks."""

from __future__ import annotations

from smoke_charts import NOT_RECORDED, chart_table, fmt_wall, js_number
from smoke_results_cohorts import (
    _check_cohort,
    _check_indexes,
    _check_summary,
    _type,
    derive_cohorts,
    global_summary,
    resolve_cohorts,
)
from smoke_run_common import present
from smoke_v5_speed import check_speed_section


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
