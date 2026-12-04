"""Grading and reporting: official swebench F2P/P2P grading, the only source of a reward,
the legacy mini-swe-agent lane, and leaderboard aggregation."""

from __future__ import annotations

import glob
import os
import subprocess
import threading
import time

from bench import config as C
from bench import registry as H
from bench import runner as R
from bench import telemetry as T
from bench.records import InstanceRecord, Verdict
from bench.util import read_json, write_json


def cmd_eval(a):
    # `tag` is the leg's key on disk and in the report id; a profile run needs it because two
    # legs can share a harness and differ only in the model that served them
    tag = getattr(a, "tag", None) or a.harness
    od = str(C.OUT / tag)
    cmd = [
        C.EVAL_PYTHON,
        "-m",
        "swebench.harness.run_evaluation",
        "-d",
        C.DATASET,
        "-s",
        "test",
        "-p",
        os.path.join(od, "preds.json"),
        "-id",
        f"hb_{tag}",
        "--max_workers",
        "2",
        "-t",
        "900",
    ]
    print(" ".join(cmd))
    subprocess.run(cmd)


def eval_reports(tag: str) -> list[dict]:
    """The official swebench eval report JSONs this leg produced (one per eval run).

    A report file is named `…​.hb_<tag>….json`, so the glob is tolerant of whatever swebench
    appends after the id. It is also greedy: `claude-code` matches the reports of a model
    round's `claude-code-strata_iq3s` leg, so reports whose id is exactly the tag win
    whenever there are any.
    """
    paths = sorted(glob.glob(str(C.RESULTS_DIR / f"openai__*.hb_{tag}*.json")))
    exact = [p for p in paths if _report_id(p) == tag]
    reports = []
    for path in exact or paths:
        try:
            reports.append(read_json(path))
        except (OSError, ValueError):
            continue
    return reports


def _report_id(path: str) -> str:
    """The run id an eval report was written under (`openai__x.hb_codex.json` -> `codex`)."""
    name = os.path.basename(path)
    if ".hb_" not in name:
        return ""
    return name.split(".hb_", 1)[1].rsplit(".json", 1)[0]


def collect_leg(tag: str, instances: list[str], leg: str = "") -> list[InstanceRecord]:
    """Turn one graded leg into instance records.

    `tag` is where the leg lives on disk and under which id it was graded; `leg` is the label
    the results grid publishes it under (the harness, or the model in a model round). The
    verdict comes only from the official eval report — harness stdout and the patch itself are
    never read for success — and the wall time only from the recorded windows. An instance no
    report mentions never reached grading, so it is recorded as unresolved with that stated.
    """
    reports = eval_reports(tag)
    resolved = {i for r in reports for i in r.get("resolved_ids") or ()}
    empty = {i for r in reports for i in r.get("empty_patch_ids") or ()}
    graded = resolved | empty | {i for r in reports for i in r.get("unresolved_ids") or ()}
    walls = T.wall_by_instance(str(C.OUT / tag))
    records = []
    for iid in instances:
        if iid in resolved:
            verdict = Verdict(Verdict.RESOLVED, credit=1.0)
        elif iid in empty:
            verdict = Verdict(Verdict.EMPTY)
        elif iid in graded:
            verdict = Verdict(Verdict.UNRESOLVED)
        else:
            verdict = Verdict(Verdict.UNRESOLVED, source="no-eval-report")
        records.append(
            InstanceRecord(instance_id=iid, leg=leg or tag, verdict=verdict, wall_s=walls.get(iid))
        )
    return records


def leg_cost(tag: str) -> dict:
    """A leg's token/call totals, counted from the backend activity feed (per request, not per task)."""
    calls, tin, tout, tcache = T.totals(str(C.OUT / tag))
    return {"calls": calls, "input_tokens": tin, "output_tokens": tout, "cache_tokens": tcache}


def cmd_run_mini(a):
    """Legacy lane: mini-swe-agent drives its own swebench integration from the host."""
    tag = "mini"
    od = str(C.OUT / tag)
    os.makedirs(od, exist_ok=True)
    sel = R.load_instances(a.inst or None)
    filt = "^(" + "|".join(sorted(sel)) + ")$"
    cmd = [
        C.EVAL_PYTHON,
        "-m",
        H.MINI_PKG,
        "-o",
        str(C.MINI_DIR / "out_mini"),
        "-m",
        "openai/" + C.MODEL,
        "-c",
        "swebench.yaml",
        "-c",
        "bench_local.yaml",
        "--subset",
        "verified",
        "--split",
        "test",
        "--filter",
        filt,
        "-w",
        str(max(1, getattr(a, "workers", 1))),
    ]
    stop = threading.Event()
    threading.Thread(target=lambda: T.poll(od, stop), daemon=True).start()
    t0 = int(time.time())
    subprocess.run(cmd, cwd=str(C.MINI_DIR))
    t1 = int(time.time())
    T.append_window(od, tag, "ALL", t0, t1)
    src = str(C.MINI_DIR / "out_mini" / "preds.json")
    if os.path.exists(src):
        dstp = os.path.join(od, "preds.json")
        merged = read_json(dstp) if os.path.exists(dstp) else {}
        merged.update(read_json(src))
        write_json(dstp, merged)
    stop.set()


def cmd_report(_a=None):
    try:
        n_inst = len(read_json(C.DATASET))
    except Exception:
        n_inst = 0
    rows = []
    for h in list(H.HARNESSES) + ["mini"]:
        od = str(C.OUT / h)
        if not os.path.isdir(od):
            continue
        resolved = empty = "?"
        for f in glob.glob(str(C.RESULTS_DIR / f"openai__*.hb_{h}*.json")):
            try:
                r = read_json(f)
                resolved = f"{len(r.get('resolved_ids', []))}/{n_inst}"
                empty = str(len(r.get("empty_patch_ids", [])))
            except Exception:
                pass
        wall = T.wall_seconds(od)
        calls, tin, tout, tcache = T.totals(od)
        rows.append((h, resolved, empty, round(wall / 3600, 2), calls, tin, tout, tcache))
    print("| harness | resolved | empty patches | wall h | api calls | input tok | output tok | cached tok |")
    print("|---|---|---|---|---|---|---|---|")
    for r in rows:
        gh = r[3]
        rr = r[1]
        rgh = f"{int(rr.split('/')[0]) / gh:.2f}/GPUh" if gh and rr != "?" else "?"
        print("|", " | ".join(map(str, r[:8])), "| resolved_per_GPUh:", rgh)
