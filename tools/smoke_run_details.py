"""Exact DOM expectations for each harness and model Runs detail branch."""

from __future__ import annotations

from functools import cmp_to_key

from smoke_charts import NOT_RECORDED, fmt_int, fmt_rate, fmt_resolved, fmt_wall, js_number
from smoke_helpers import text_of
from smoke_results import check_run_wall_data
from smoke_run_common import (
    branch,
    card_with_title,
    check_table,
    hours,
    int_text,
    num,
    percent,
    present,
    rate,
    sorted_depth_rows,
    table_cell,
    table_rows,
    token_total,
    tokens,
    value_table,
)


def check_speed_chart(page, run: dict, title: str, key: str, where: str, errors: list[str]) -> None:
    card = card_with_title(page, title)
    if card is None:
        errors.append(f"{where}: missing {title!r} chart card")
        return
    rows = sorted_depth_rows(run.get("rows"))
    if not rows:
        if NOT_RECORDED not in card.inner_text():
            errors.append(f"{where}: empty {title!r} chart lacks an explicit Not recorded state")
        return
    model = run.get("model") if isinstance(run.get("model"), dict) else {}
    label = model.get("slug") or run.get("id") or "model"
    expected_rows = []
    for row in rows:
        value = row.get(key)
        expected_rows.append(
            [
                [depth_label(row.get("leg")), depth_label(row.get("leg"))],
                [js_number(value), fmt_rate(value)] if present(value) else [NOT_RECORDED, NOT_RECORDED],
            ]
        )
    check_table(value_table(card), ["Depth", label], expected_rows, where, errors)


def depth_label(leg) -> str:
    if leg is None or leg == "":
        return NOT_RECORDED
    return "empty" if leg == "empty" else str(leg).replace("pct", "%", 1)


def kv_values(card) -> dict:
    """Read the visible key/value pairs without relying on screen position."""
    return card.evaluate(
        """c => Object.fromEntries([...c.querySelectorAll('dl.kv')].flatMap(dl => {
            const pairs = [], cells = [...dl.children];
            for (let i = 0; i < cells.length; i += 2)
                pairs.push([cells[i].textContent, cells[i + 1]?.textContent]);
            return pairs;
        }))"""
    )


def check_manifest(page, run: dict, where: str, errors: list[str]) -> None:
    card = card_with_title(page, "Manifest")
    if card is None:
        errors.append(f"{where}: missing Manifest card")
        return
    model = run.get("model") if isinstance(run.get("model"), dict) else {}
    dims = run.get("dimensions") if isinstance(run.get("dimensions"), dict) else {}
    kind = branch(run)
    if kind == "unsupported measurement":
        bench_kind = None
    else:
        bench_kind = run.get("bench_kind") or (
            "fast-perf" if dims.get("dataset") == "ctx-sweep" else "intelligence"
        )
    expected = {
        "date": run.get("date") or NOT_RECORDED,
        "model": model.get("slug") or dims.get("model"),
        "family": model.get("family"),
        "quant": model.get("quant"),
        "engine": run.get("engine"),
        "bench kind": bench_kind,
        "harness": dims.get("harness"),
        "dataset": dims.get("dataset"),
        "rig": dims.get("rig") or run.get("hardware"),
        "config fingerprint": dims.get("config_fingerprint"),
        "instance set": dims.get("instance_set"),
        "standard": run.get("standard"),
        "baseline": run.get("baseline"),
        "profile": run.get("profile"),
        "verdict": run.get("verdict"),
    }
    expected = {key: table_cell(value) for key, value in expected.items()}
    actual = kv_values(card)
    if actual != expected:
        errors.append(f"{where}: Manifest mismatch; expected {expected!r}, found {actual!r}")


def check_raw_rows(page, run: dict, where: str, errors: list[str]) -> None:
    card = card_with_title(page, "Raw rows")
    if card is None:
        errors.append(f"{where}: missing Raw rows card")
        return
    rows = run.get("rows") if isinstance(run.get("rows"), list) else []
    expected_rows = [
        [
            table_cell(row.get("leg")),
            table_cell(row.get("tag")),
            int_text(row.get("in_tok")),
            int_text(row.get("out_tok")),
            num(row.get("pp"), 1),
            num(row.get("tps"), 1),
            f"{row.get('draft_acc')}/{row.get('draft')}"
            if row.get("draft_acc") is not None and row.get("draft") is not None
            else NOT_RECORDED,
        ]
        for row in rows
    ]
    if table_rows(card) != expected_rows:
        errors.append(f"{where}: raw rows mismatch; expected {expected_rows!r}")
    if not rows and NOT_RECORDED not in card.inner_text():
        errors.append(f"{where}: empty raw rows lacks Not recorded")


def check_harness_detail(page, label: str, errors: list[str], run: dict, leg: str) -> None:
    where = f"{label}/runs/{run.get('id')}/{leg}"
    harnesses = run.get("harnesses") if isinstance(run.get("harnesses"), dict) else {}
    stats = harnesses.get(leg) or {}
    actual_stats = page.eval_on_selector_all("#view .rband .rstat__num", "els => els.map(e => e.textContent)")
    expected_stats = [
        fmt_resolved(stats.get("resolved"), run.get("n_instances")),
        fmt_wall(stats.get("wall_s")),
        num(stats.get("resolved_per_gpu_h")),
        tokens(token_total(stats)),
    ]
    if actual_stats != expected_stats:
        errors.append(
            f"{where}: headline telemetry mismatch; expected {expected_stats!r}, found {actual_stats!r}"
        )
    card = card_with_title(page, f"Per-instance results — {leg}")
    if card is None:
        errors.append(f"{where}: missing per-instance results card")
        return
    per = stats.get("per_instance") if isinstance(stats.get("per_instance"), dict) else {}
    ids = run.get("instances") or list(per)
    windows = (run.get("windows") or {}).get(leg) or []
    walls = {window.get("inst"): window.get("wall_s") for window in windows}

    def compare(left, right) -> int:
        a, b = walls.get(left), walls.get(right)
        if a is None and b is None:
            return (str(left) > str(right)) - (str(left) < str(right))
        if a is None:
            return 1
        if b is None:
            return -1
        return (b > a) - (b < a)

    ordered = sorted(ids, key=cmp_to_key(compare))
    expected_rows = [
        [inst, NOT_RECORDED if walls.get(inst) is None else f"{fmt_int(walls[inst])} s"] for inst in ordered
    ]
    actual_rows = [[row[0], row[2]] for row in table_rows(card) if len(row) >= 3]
    if actual_rows != expected_rows:
        errors.append(
            f"{where}: per-instance instance/wall rows mismatch; expected {expected_rows!r}, found {actual_rows!r}"
        )
    check_run_wall_data(page, label, errors, run, leg)


def check_agentic_detail(page, run: dict, where: str, errors: list[str]) -> None:
    ag = run.get("agentic") if isinstance(run.get("agentic"), dict) else {}
    perf = ag.get("perf") if isinstance(ag.get("perf"), dict) else {}
    actual_stats = page.eval_on_selector_all("#view .rband .rstat__num", "els => els.map(e => e.textContent)")
    expected_stats = [
        fmt_resolved(ag.get("resolved"), ag.get("n_instances")),
        int_text(ag.get("unresolved")),
        int_text(ag.get("empty")),
        hours(ag.get("gpu_hours")),
        num(ag.get("resolved_per_gpu_h")),
        percent(perf.get("cache_pct")),
    ]
    if actual_stats != expected_stats:
        errors.append(
            f"{where}: agentic headline telemetry mismatch; expected {expected_stats!r}, found {actual_stats!r}"
        )
    check_raw_rows(page, run, where, errors)
    card = card_with_title(page, "Tokens & limits")
    if card is None:
        errors.append(f"{where}: missing Tokens & limits card")
    else:
        values = kv_values(card)
        expected = {
            "performance block": "recorded" if perf else NOT_RECORDED,
            "requests": int_text(perf.get("requests")),
            "input tokens": int_text(perf.get("in_tokens")),
            "output tokens": int_text(perf.get("out_tokens")),
            "encode average": num(perf.get("encode_avg")),
            "encode median": num(perf.get("encode_med")),
            "decode average": num(perf.get("decode_avg")),
            "decode median": num(perf.get("decode_med")),
            "cache hit": percent(perf.get("cache_pct")),
            "MTP accuracy": percent(perf.get("mtp_acc_pct")),
            "max output": int_text(perf.get("max_out")),
            "errored trials": int_text(perf.get("errors")),
            "phase wall": fmt_wall(perf.get("phase_wall_s")),
            "cap tokens": int_text(perf.get("cap_tokens")),
            "VRAM": num(perf.get("vram_gib")),
            "step cap": int_text(ag.get("steps_cap")),
            "temperature": num(ag.get("temperature")),
            "partial credit": num(ag.get("partial_credit")),
        }
        for key, value in expected.items():
            if values.get(key) != value:
                errors.append(f"{where}: {key} expected {value!r}, found {values.get(key)!r}")
    pi = ag.get("per_instance") if isinstance(ag.get("per_instance"), list) else []
    card = card_with_title(page, f"Per-instance ({len(pi)})" if pi else "Per-instance evidence")
    if card is None:
        errors.append(f"{where}: missing agentic per-instance card")
        return
    expected_rows = [
        [
            table_cell(p.get("instance")),
            table_cell(p.get("result")),
            int_text(p.get("steps")),
            NOT_RECORDED if p.get("patch") is None else ("yes" if p.get("patch") else "no"),
            num(p.get("credit")),
        ]
        for p in pi
    ]
    if table_rows(card) != expected_rows:
        errors.append(
            f"{where}: agentic instance/steps/patch/credit rows mismatch; expected {expected_rows!r}"
        )
    if not pi and "No agentic per-instance evidence was recorded." not in card.inner_text():
        errors.append(f"{where}: empty agentic evidence lacks its honest empty message")


def check_model_detail(page, run: dict, where: str, errors: list[str]) -> None:
    kind = branch(run)
    if f"measurement: {kind}" not in text_of(page, "#view"):
        errors.append(f"{where}: missing explicit {kind} branch header")
    check_manifest(page, run, where, errors)
    if kind == "agentic":
        check_agentic_detail(page, run, where, errors)
    elif kind == "ctx-sweep":
        rows = sorted_depth_rows(run.get("rows"))
        actual_stats = page.eval_on_selector_all(
            "#view .rband .rstat__num", "els => els.map(e => e.textContent)"
        )
        peak_tps = max((row.get("tps") for row in rows if present(row.get("tps"))), default=None)
        peak_pp = max((row.get("pp") for row in rows if present(row.get("pp"))), default=None)
        depths = len({row.get("leg") for row in rows if row.get("leg") not in (None, "")})
        expected_stats = [
            rate(peak_tps),
            rate(peak_pp),
            str(depths) if isinstance(run.get("rows"), list) else NOT_RECORDED,
        ]
        if actual_stats != expected_stats:
            errors.append(
                f"{where}: ctx-sweep headline mismatch; expected {expected_stats!r}, found {actual_stats!r}"
            )
        card = card_with_title(page, "Throughput by depth")
        if card is None:
            errors.append(f"{where}: missing Throughput by depth table")
        else:
            expected_rows = [
                [
                    depth_label(row.get("leg")),
                    int_text(row.get("in_tok")),
                    num(row.get("pp"), 1),
                    num(row.get("tps"), 1),
                    f"{row.get('draft_acc')}/{row.get('draft')}"
                    if row.get("draft_acc") is not None and row.get("draft") is not None
                    else NOT_RECORDED,
                ]
                for row in rows
            ]
            if table_rows(card) != expected_rows:
                errors.append(f"{where}: ctx-sweep depth rows mismatch; expected {expected_rows!r}")
        check_speed_chart(page, run, "Prefill speed vs. context depth", "pp", where, errors)
        check_speed_chart(page, run, "Decode speed vs. context depth", "tps", where, errors)
    else:
        if "Unsupported measurement" not in text_of(page, "#view"):
            errors.append(f"{where}: missing unsupported-measurement explanation")
        check_raw_rows(page, run, where, errors)
