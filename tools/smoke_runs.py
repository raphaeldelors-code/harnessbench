"""Exhaustive, data-derived smoke checks for the Runs archive and every detail."""

from __future__ import annotations

from smoke_charts import NOT_RECORDED
from smoke_helpers import check_empty, text_of
from smoke_run_common import (
    check_evidence,
    check_local_links,
    encoded,
    entries,
    harness_counts,
    harness_system,
    model_counts,
    model_system,
    receipt_evidence_url,
    run_legs,
)
from smoke_run_details import check_harness_detail, check_model_detail


def check_archive(page, label: str, errors: list[str], site: dict) -> None:
    """Check one receipt per source record, including order, lane, counts and links."""
    where = f"{label}/runs/archive"
    expected_entries = entries(site)
    cards = page.query_selector_all("#runlist .card")
    if len(cards) != len(expected_entries):
        errors.append(f"{where}: expected {len(expected_entries)} receipts, found {len(cards)}")
        return
    actual = [
        card.evaluate(
            """c => ({id: c.querySelector('.rcard')?.dataset.runId || '',
                lane: c.querySelector('.rcard')?.dataset.lane || '',
                text: c.textContent || '',
                links: [...c.querySelectorAll('a')].map(a => a.getAttribute('href') || '')})"""
        )
        for card in cards
    ]
    expected_order = [(entry["run"].get("id"), entry["lane"]) for entry in expected_entries]
    if [(item["id"], item["lane"]) for item in actual] != expected_order:
        errors.append(f"{where}: receipt order/lane mismatch; expected {expected_order!r}")
    for entry, item in zip(expected_entries, actual, strict=False):
        run = entry["run"]
        run_id = str(run.get("id") or "")
        legs = run_legs(run) if entry["lane"] == "harness" else []
        system = harness_system(run, legs) if entry["lane"] == "harness" else model_system(run)
        counts = harness_counts(run, legs) if entry["lane"] == "harness" else model_counts(run)
        required = [run_id, system, counts, f"{entry['lane']} lane", run.get("date") or NOT_RECORDED]
        if any(value not in item["text"] for value in required):
            errors.append(
                f"{where}/{run_id}: receipt lacks id, system, date, lane, or exact counts {counts!r}"
            )
        detail = f"#/runs/{encoded(run_id)}"
        if detail not in item["links"]:
            errors.append(f"{where}/{run_id}: missing detail link {detail}")
        evidence = (
            receipt_evidence_url(run)
            if entry["lane"] == "model"
            else (
                f"https://github.com/raphaeldelors-code/harnessbench/blob/main/runs/{encoded(run_id)}/run.json"
            )
        )
        if evidence is None:
            if "Evidence: Not recorded" not in item["text"]:
                errors.append(f"{where}/{run_id}: unsupported receipt lacks explicit missing evidence")
        elif evidence not in item["links"]:
            errors.append(f"{where}/{run_id}: missing receipt evidence link {evidence}")
        check_local_links(item["links"], f"{where}/{run_id}", errors)


def check_runs_data(page, label: str, errors: list[str], picks: dict, route) -> None:
    """Walk every published receipt and every detail/leg, deriving expectations from JSON."""
    site = picks["site"]
    where = f"{label}/runs"
    route(page, "#/runs", label, errors, where)
    if page.query_selector("#runlist") is None:
        errors.append(f"{where}: #runlist container missing")
        return
    archive = entries(site)
    if not archive:
        check_empty(page, label, errors, "#runlist")
        return
    check_archive(page, label, errors, site)
    for entry in archive:
        run = entry["run"]
        run_id = str(run.get("id") or "")
        detail_where = f"{where}/{run_id}"
        if entry["lane"] == "model":
            route(page, f"#/runs/{encoded(run_id)}", label, errors, detail_where)
            if "No such run" in text_of(page, "#view"):
                errors.append(f"{detail_where}: published model id became not-found")
            check_model_detail(page, run, detail_where, errors)
            check_evidence(page, entry, detail_where, errors)
            continue
        legs = run_legs(run) or [""]
        for leg in legs:
            suffix = f"?leg={encoded(leg)}" if len(legs) > 1 and leg else ""
            route(page, f"#/runs/{encoded(run_id)}{suffix}", label, errors, f"{detail_where}/{leg}")
            leg_where = f"{detail_where}/{leg}"
            if "No such run" in text_of(page, "#view"):
                errors.append(f"{leg_where}: published harness id became not-found")
            check_harness_detail(page, label, errors, run, leg)
            check_evidence(page, entry, leg_where, errors, leg=leg)
    route(page, "#/runs/definitely-not-a-run", label, errors, where)
    if "No such run" not in text_of(page, "#view"):
        errors.append(f"{where}: unknown run id does not render the honest not-found card")
