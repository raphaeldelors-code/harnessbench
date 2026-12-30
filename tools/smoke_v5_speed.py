"""Exact Results speed-card, SVG, focus, and native-table contracts."""

from __future__ import annotations

from smoke_charts import NOT_RECORDED, js_number
from smoke_run_common import DEPTH_ORDER, depth_label, encoded, present, sorted_depth_rows

CHARTS = (("pp", "Prefill"), ("tps", "Decode"))


def speed_runs(site: dict) -> list[dict]:
    runs = site.get("model_runs")
    if not isinstance(runs, list):
        return []
    return [run for run in runs if isinstance(run, dict) and _dimensions(run).get("dataset") == "ctx-sweep"]


def _dimensions(run: dict) -> dict:
    value = run.get("dimensions")
    return value if isinstance(value, dict) else {}


def _depth_rows(run: dict) -> list[dict]:
    rows = run.get("rows")
    if not isinstance(rows, list):
        return []
    selected = [row for row in rows if isinstance(row, dict) and row.get("leg") in DEPTH_ORDER]
    return sorted_depth_rows(selected)


def _model(run: dict) -> str:
    model = run.get("model")
    if isinstance(model, dict) and model.get("slug"):
        return str(model["slug"])
    return str(_dimensions(run).get("model") or run.get("id") or "model")


def _fingerprint(run: dict) -> str:
    return str(_dimensions(run).get("config_fingerprint") or NOT_RECORDED)


def _rate(value) -> str:
    return f"{js_number(value)} tok/s" if present(value) else NOT_RECORDED


def _raw_value(value) -> str:
    return js_number(value) if present(value) else NOT_RECORDED


def _check_exact_values(card, run: dict, rows: list[dict], where: str, errors: list[str]) -> None:
    model = _model(run)
    details = card.query_selector("details.speed-card__details")
    if not rows:
        empty = card.query_selector(".speed-card__body > p.chart-empty")
        if empty is None or (empty.text_content() or "") != "No context-depth rows recorded.":
            errors.append(f"{where}: missing exact-values empty state")
        if details is not None:
            errors.append(f"{where}: empty exact-values state unexpectedly has a details table")
        return
    if details is None:
        errors.append(f"{where}: missing Exact values details disclosure")
        return
    summary = details.query_selector("summary")
    if summary is None or (summary.text_content() or "") != "Exact values · tok/s":
        errors.append(f"{where}: wrong exact-values summary")
    wrap = details.query_selector(".speed-card__values")
    table = wrap.query_selector("table") if wrap is not None else None
    if table is None:
        errors.append(f"{where}: missing native exact-values table")
        return
    expected_label = f"{model} exact context-depth speeds in tok/s"
    if table.get_attribute("aria-label") != expected_label:
        errors.append(f"{where}: exact-values table aria-label mismatch")
    head = table.eval_on_selector_all("thead th", "els => els.map(el => el.textContent || '')")
    if head != ["Context depth", "Prefill", "Decode"]:
        errors.append(f"{where}: exact-values headers {head!r}")
    actual = table.eval_on_selector_all(
        "tbody tr",
        """rows => rows.map(row => ({depth: row.dataset.depth || '',
            cells: [...row.cells].map(cell => ({text: cell.textContent || '',
                value: cell.getAttribute('data-value'), label: cell.dataset.label || ''}))}))""",
    )
    if len(actual) != len(rows):
        errors.append(f"{where}: exact-values row count {len(actual)} != {len(rows)}")
    for index, (got, row) in enumerate(zip(actual, rows, strict=False)):
        depth = depth_label(row.get("leg"))
        expected = [
            {"text": depth, "value": None, "label": "Context depth"},
            {"text": _rate(row.get("pp")), "value": _raw_value(row.get("pp")), "label": "Prefill"},
            {"text": _rate(row.get("tps")), "value": _raw_value(row.get("tps")), "label": "Decode"},
        ]
        if got["depth"] != (row.get("leg") or "") or got["cells"] != expected:
            errors.append(f"{where}: exact-values row {index} mismatch; expected {expected!r}, found {got!r}")


def _check_chart(card, run: dict, rows: list[dict], index: int, where: str, errors: list[str]) -> None:
    key, label = CHARTS[index]
    charts = card.query_selector_all(".speed-card__charts .speed-chart")
    if len(charts) != 2:
        errors.append(f"{where}: expected separate Prefill and Decode charts, found {len(charts)}")
        return
    chart = charts[index]
    model = _model(run)
    title = f"{label} speed vs. context depth"
    if chart.eval_on_selector(".speed-chart__title", "el => el.textContent || ''") != title:
        errors.append(f"{where}: wrong {label} chart title")
    note = f"tok/s · {model} · one run/configuration"
    if chart.eval_on_selector(".speed-chart__note", "el => el.textContent || ''") != note:
        errors.append(f"{where}: wrong {label} chart note")
    numeric = any(present(row.get(key)) for row in rows)
    empty = chart.query_selector(".chart-empty")
    svg = chart.query_selector("svg.speed-chart__svg")
    if not rows or not numeric:
        if empty is None or (empty.text_content() or "") != NOT_RECORDED or svg is not None:
            errors.append(f"{where}: {label} chart lacks honest Not recorded state")
        return
    if empty is not None or svg is None:
        errors.append(f"{where}: numeric {label} chart has wrong empty/SVG state")
        return
    expected_aria = f"{model}: {title} in tok/s"
    if svg.get_attribute("aria-label") != expected_aria or svg.get_attribute("role") != "group":
        errors.append(f"{where}: {label} SVG accessible label/role mismatch")
    if svg.eval_on_selector("title", "el => el.textContent || ''") != title:
        errors.append(f"{where}: {label} SVG title mismatch")
    focuses = chart.query_selector_all(".speed-chart__focus")
    if len(focuses) != len(rows):
        errors.append(f"{where}: {label} focus count {len(focuses)} != {len(rows)}")
    for focus, row in zip(focuses, rows, strict=False):
        expected = f"{depth_label(row.get('leg'))}: {_rate(row.get(key))}"
        if focus.get_attribute("aria-label") != expected or focus.get_attribute("tabindex") != "0":
            errors.append(f"{where}: {label} focus label/keyboard target mismatch; expected {expected!r}")
    xlabels = chart.eval_on_selector_all(
        ".speed-chart__x-label", "els => els.map(el => el.textContent || '')"
    )
    if xlabels != [depth_label(row.get("leg")) for row in rows]:
        errors.append(f"{where}: {label} x-axis depth labels mismatch")


def _check_card(card, run: dict, where: str, errors: list[str]) -> None:
    run_id = str(run.get("id") or "")
    where = f"{where}/{run_id}"
    rows = _depth_rows(run)
    model = _model(run)
    fingerprint = _fingerprint(run)
    if (
        card.get_attribute("data-run-id") != run_id
        or card.get_attribute("data-config-fingerprint") != fingerprint
    ):
        errors.append(f"{where}: speed card identity/fingerprint mismatch")
    title = f"🤖 {model} · {fingerprint}"
    if card.eval_on_selector(".card__title", "el => el.textContent || ''") != title:
        errors.append(f"{where}: speed card title mismatch; expected {title!r}")
    note = f"Run {run.get('id') or ''} · {len(rows)} context-depth {'row' if len(rows) == 1 else 'rows'}"
    if card.eval_on_selector(".card__note", "el => el.textContent || ''") != note:
        errors.append(f"{where}: speed card count mismatch; expected {note!r}")
    evidence = card.query_selector("a.speed-card__evidence.target-link")
    href = f"#/runs/{encoded(run_id)}" if run_id else None
    if href:
        if (
            evidence is None
            or evidence.get_attribute("href") != href
            or (evidence.text_content() or "") != "Open run evidence"
        ):
            errors.append(f"{where}: missing detail/evidence link {href}")
    elif evidence is not None:
        errors.append(f"{where}: unidentifiable run has an evidence link")
    _check_exact_values(card, run, rows, where, errors)
    for index in range(2):
        _check_chart(card, run, rows, index, where, errors)


def check_speed_section(page, label: str, errors: list[str], site: dict, where: str, show: bool) -> None:
    """Check speed visibility and every published run/configuration, without cross-config aggregation."""
    where = f"{where}/speed"
    section = page.query_selector(".speed-section")
    if not show:
        if section is not None:
            errors.append(f"{where}: speed section must be suppressed for this benchmark type")
        return
    if section is None:
        errors.append(f"{where}: context-depth speed section missing")
        return
    runs = speed_runs(site)
    count = page.eval_on_selector(".speed-section__count", "el => el.textContent || ''")
    expected_count = f"{len(runs)} context-depth {'run' if len(runs) == 1 else 'runs'}"
    if count != expected_count:
        errors.append(f"{where}: speed count {count!r}, expected {expected_count!r}")
    note = "Curves are not cross-config rankings. Each card is one run/configuration; prefill and decode are separate charts. Units: tok/s."
    if page.eval_on_selector(".speed-section__note", "el => el.textContent || ''") != note:
        errors.append(f"{where}: speed comparability note mismatch")
    cards = page.query_selector_all(".speed-card")
    if not runs:
        empty = section.query_selector(".empty")
        expected = "No ctx-sweep model runs are recorded in the loaded data."
        if empty is None or expected not in (empty.text_content() or ""):
            errors.append(f"{where}: missing honest no-speed-runs empty state")
        if cards:
            errors.append(f"{where}: empty speed archive rendered cards")
        return
    if [card.get_attribute("data-run-id") for card in cards] != [str(run.get("id") or "") for run in runs]:
        errors.append(f"{where}: speed card order/ids do not match published speed runs")
        return
    for card, run in zip(cards, runs, strict=False):
        _check_card(card, run, where, errors)
