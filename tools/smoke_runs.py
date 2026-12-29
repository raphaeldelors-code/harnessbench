"""Exhaustive, data-derived smoke checks for the Runs archive and every detail."""

from __future__ import annotations

from smoke_charts import NOT_RECORDED
from smoke_helpers import check_empty, text_of
from smoke_lanes import check_runs_lanes
from smoke_run_common import (
    check_evidence,
    check_local_links,
    encoded,
    entries,
    harness_counts,
    harness_statuses,
    harness_system,
    model_counts,
    model_system,
    receipt_evidence_url,
    run_legs,
)
from smoke_run_details import check_harness_detail, check_model_detail

STALE_DEEPSEEK_ID = "m-2026-12-28-harbor-tb21-strata_deepseek41_iq1_s"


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
                status: c.querySelector('.rcard__status')?.textContent || '',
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
        if entry["lane"] == "harness":
            expected_status = "; ".join(harness_statuses(run, legs))
            if item["status"] != expected_status:
                errors.append(
                    f"{where}/{run_id}: visible per-leg status mismatch; "
                    f"expected {expected_status!r}, found {item['status']!r}"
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
    archive = entries(site)
    if page.query_selector("#runlist") is None:
        errors.append(f"{where}: #runlist container missing")
    elif not archive:
        check_empty(page, label, errors, "#runlist")
    else:
        check_archive(page, label, errors, site)
    # Lane and not-found checks are independent of archive receipt enumeration.
    check_runs_lanes(page, label, errors, site)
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
        if len(legs) > 1:
            base_where = f"{detail_where}/default"
            route(page, f"#/runs/{encoded(run_id)}", label, errors, base_where)
            if "No such run" in text_of(page, "#view"):
                errors.append(f"{base_where}: published harness id became not-found")
            check_harness_detail(page, label, errors, run, legs[0])
            check_evidence(page, entry, base_where, errors, leg=legs[0])
        for leg in legs:
            suffix = f"?leg={encoded(leg)}" if len(legs) > 1 and leg else ""
            route(page, f"#/runs/{encoded(run_id)}{suffix}", label, errors, f"{detail_where}/{leg}")
            leg_where = f"{detail_where}/{leg}"
            if "No such run" in text_of(page, "#view"):
                errors.append(f"{leg_where}: published harness id became not-found")
            check_harness_detail(page, label, errors, run, leg)
            check_evidence(page, entry, leg_where, errors, leg=leg)
        if len(legs) > 1:
            fallback_where = f"{detail_where}/invalid-leg"
            route(page, f"#/runs/{encoded(run_id)}?leg=not-a-leg", label, errors, fallback_where)
            check_harness_detail(page, label, errors, run, legs[0])
            check_evidence(page, entry, fallback_where, errors, leg=legs[0])
    published_ids = {entry["run"].get("id") for entry in archive}
    if STALE_DEEPSEEK_ID not in published_ids:
        stale_where = f"{where}/{STALE_DEEPSEEK_ID}/stale"
        route(page, f"#/runs/{encoded(STALE_DEEPSEEK_ID)}", label, errors, stale_where)
        stale_text = text_of(page, "#view")
        if "No such run" not in stale_text or STALE_DEEPSEEK_ID not in stale_text:
            errors.append(f"{stale_where}: omitted stale id does not render an honest not-found card")
    unknown_where = f"{where}/definitely-not-a-run"
    route(page, "#/runs/definitely-not-a-run", label, errors, unknown_where)
    unknown_text = text_of(page, "#view")
    if "No such run" not in unknown_text or "definitely-not-a-run" not in unknown_text:
        errors.append(f"{unknown_where}: unknown run id does not render the exact honest not-found card")
