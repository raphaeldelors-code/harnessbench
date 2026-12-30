"""Navigate the semantic Results index links and their empty/ambiguous branches."""

from __future__ import annotations

from smoke_results import check_results_data, derive_cohorts
from smoke_run_common import encoded


def check_results_routes(page, label: str, errors: list[str], site: dict, route) -> None:
    """Exercise every type link, every published cohort link, and failure states."""
    for bench in ("all", "harness-comparison", "task-success", "context-depth"):
        hash_ = f"#/results?bench={encoded(bench)}"
        where = f"{label}/results/type-{bench}"
        route(page, hash_, label, errors, where)
        check_results_data(page, label, errors, site, bench=bench)
    seen = set()
    cohorts = derive_cohorts(site)
    for cohort in cohorts:
        value = str(cohort["indexValue"] or cohort["id"])
        if value in seen:
            continue
        seen.add(value)
        hash_ = f"#/results?bench={encoded(value)}"
        where = f"{label}/results/cohort-{value}"
        route(page, hash_, label, errors, where)
        check_results_data(page, label, errors, site, bench=value)
    aliases = {}
    for cohort in cohorts:
        alias = cohort.get("alias")
        if alias:
            aliases.setdefault(alias, []).append(cohort)
    for alias, matches in aliases.items():
        if len(matches) < 2:
            continue
        hash_ = f"#/results?bench={encoded(alias)}"
        where = f"{label}/results/ambiguous-{alias}"
        route(page, hash_, label, errors, where)
        check_results_data(page, label, errors, site, bench=alias)
    route(page, "#/results?bench=definitely-not-a-benchmark", label, errors, f"{label}/results/unknown")
    check_results_data(page, label, errors, site, bench="definitely-not-a-benchmark")
