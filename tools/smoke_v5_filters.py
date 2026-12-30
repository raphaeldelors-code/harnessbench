"""Runs type/search hash-filter contracts, derived entirely from published entries."""

from __future__ import annotations

from smoke_charts import js_number
from smoke_run_common import encoded, entries, is_agentic

FILTER_TYPES = ("all", "task-success", "harness-comparison", "context-depth")
FILTER_LABELS = {
    "all": ("📚", "All runs"),
    "task-success": ("✅", "Task success"),
    "harness-comparison": ("🤖", "Harness comparison"),
    "context-depth": ("⚡", "Context depth"),
}


def is_speed_run(run: dict) -> bool:
    dimensions = run.get("dimensions")
    return isinstance(dimensions, dict) and dimensions.get("dataset") == "ctx-sweep"


def run_types(run: dict, lane: str) -> list[str]:
    if lane == "harness":
        return ["harness-comparison"]
    if lane != "model":
        return []
    result = []
    if is_speed_run(run):
        result.append("context-depth")
    if is_agentic(run):
        result.append("task-success")
    return result


def _js_string(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, (int, float)):
        return js_number(value)
    return str(value)


def run_search_text(run: dict) -> str:
    values = []

    def add(value):
        if value is None:
            return
        if isinstance(value, list):
            for item in value:
                add(item)
            return
        if isinstance(value, dict):
            for key in ("slug", "name", "family", "quant"):
                add(value.get(key))
            return
        values.append(_js_string(value))

    dimensions = run.get("dimensions") if isinstance(run.get("dimensions"), dict) else {}
    dataset = run.get("dataset") if isinstance(run.get("dataset"), dict) else {}
    harnesses = run.get("harnesses") if isinstance(run.get("harnesses"), dict) else {}
    for value in (
        run.get("id"),
        run.get("model"),
        dimensions.get("model"),
        dimensions.get("dataset"),
        dataset.get("name"),
        dimensions.get("harness"),
        run.get("harness"),
        run.get("legs"),
    ):
        add(value)
    values.extend(harnesses.keys())
    return " ".join(values).lower()


def filter_entries(archive: list[dict], type_: str = "all", q: str = "") -> list[dict]:
    selected = type_ if type_ in FILTER_TYPES else "all"
    query = str(q or "").strip().lower()
    return [
        entry
        for entry in archive
        if (selected == "all" or selected in run_types(entry["run"], entry["lane"]))
        and (not query or query in run_search_text(entry["run"]))
    ]


def filter_hash(type_: str, q: str = "") -> str:
    selected = type_ if type_ in FILTER_TYPES else "all"
    value = f"#/runs?type={encoded(selected)}"
    if q:
        value += f"&q={encoded(q)}"
    return value


def check_filter_dom(
    page, label: str, errors: list[str], site: dict, type_: str = "all", q: str = ""
) -> None:
    """Check links, search state, exact counts, receipts, and both empty branches."""
    where = f"{label}/runs/filters/{type_}/{q or 'empty'}"
    archive = entries(site)
    selected = type_ if type_ in FILTER_TYPES else "all"
    query = str(q or "")
    visible = filter_entries(archive, selected, query)
    expected_links = []
    for value in FILTER_TYPES:
        emoji, text = FILTER_LABELS[value]
        active = value == selected
        expected_links.append(
            {
                "href": filter_hash(value, query),
                "text": f"{emoji} {text}",
                "current": "true" if active else None,
                "active": active,
            }
        )
    actual_links = page.eval_on_selector_all(
        ".run-filters__type",
        "els => els.map(a => ({href: a.getAttribute('href') || '', text: a.textContent || '', current: a.getAttribute('aria-current'), active: a.classList.contains('is-active')}))",
    )
    if actual_links != expected_links:
        errors.append(f"{where}: type links mismatch; expected {expected_links!r}, found {actual_links!r}")
    form = page.eval_on_selector(
        ".run-filters__search",
        "form => ({value: form.querySelector('input[name=q]').value, placeholder: form.querySelector('input[name=q]').placeholder, label: form.querySelector('label').textContent || '', action: form.getAttribute('role')})",
    )
    if form["value"] != query or form["placeholder"] != "Model or run ID" or form["action"] != "search":
        errors.append(f"{where}: search form state mismatch: {form!r}")
    if "Search model, run ID, dataset or harness" not in form["label"]:
        errors.append(f"{where}: search label is incomplete")
    count = page.eval_on_selector(".run-filters__count", "el => el.textContent || ''")
    expected_count = f"Showing {len(visible)} of {len(archive)} runs"
    if count != expected_count:
        errors.append(f"{where}: count mismatch; expected {expected_count!r}, found {count!r}")
    ids = page.eval_on_selector_all("#runlist .rcard", "els => els.map(el => el.dataset.runId || '')")
    expected_ids = [entry["run"].get("id") or "" for entry in visible]
    if ids != expected_ids:
        errors.append(
            f"{where}: filtered receipt ids/order mismatch; expected {expected_ids!r}, found {ids!r}"
        )
    empty = page.query_selector("#runlist .empty")
    if not archive:
        if empty is None or "No runs yet — the site fills itself after the first bench." not in (
            empty.text_content() or ""
        ):
            errors.append(f"{where}: missing empty archive state")
        elif empty.query_selector('a[href="#/method"]') is None:
            errors.append(f"{where}: empty archive lacks the Method link")
    elif not visible:
        if empty is None or "No runs match these filters. Try another search or clear the filters." not in (
            empty.text_content() or ""
        ):
            errors.append(f"{where}: missing honest filtered-empty state")
        elif empty.query_selector('a[href="#/runs"]') is None:
            errors.append(f"{where}: filtered-empty state lacks Clear filters")
    if selected != "all" or query.strip():
        expected_index_links = {
            f"#/runs/{encoded(entry['run'].get('id') or '')}" for entry in visible if entry["run"].get("id")
        }
        actual_index_links = set(
            page.eval_on_selector_all(
                "#lane-indexes a[href^='#/runs/']",
                "els => els.map(a => a.getAttribute('href') || '')",
            )
        )
        unexpected_index_links = actual_index_links - expected_index_links
        if unexpected_index_links:
            errors.append(
                f"{where}: generated indexes contain nonmatching detail links; "
                f"unexpected {sorted(unexpected_index_links)!r}"
            )
    clear = page.query_selector(".run-filters__clear")
    if clear is None or clear.get_attribute("href") != "#/runs":
        errors.append(f"{where}: Clear filters link mismatch")


def check_run_filters(page, label: str, errors: list[str], site: dict, route) -> None:
    """Walk every type, a real search, a no-match search, and a combined filter."""
    archive = entries(site)
    route(page, "#/runs", label, errors, f"{label}/runs/filter-base")
    check_filter_dom(page, label, errors, site)
    cases = [(value, "") for value in FILTER_TYPES]
    if archive:
        cases.append(("all", str(archive[0]["run"].get("id") or "")))
    cases.append(("all", "definitely-no-such-run-filter-query"))
    if archive:
        cases.append(("context-depth", str(archive[0]["run"].get("id") or "")))
    for index, (type_, query) in enumerate(cases):
        hash_ = filter_hash(type_, query)
        where = f"{label}/runs/filter-{index}"
        route(page, hash_, label, errors, where)
        check_filter_dom(page, label, errors, site, type_, query)
