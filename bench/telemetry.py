"""Wall-time windows and llama-swap activity counters — the cost side of a run."""

from __future__ import annotations

import json
import os
import subprocess
import threading
import time

from bench import config as C

ACTIVITY_URL = "/api/metrics/activity?limit=100"
POLL_SECONDS = 30


def append_window(out_dir: str, harness: str, instance_id: str, t0: float, t1: float) -> None:
    """Record one attempt's wall-time window.

    Windows are recorded raw (t0/t1) rather than as a pre-summed wall time: a crashed or
    retried start produces extra rows, and summing them per instance is what the reader
    wants — averaging the rows instead let ~0 s crashed starts drag the median to nothing.
    """
    with open(os.path.join(out_dir, "windows.jsonl"), "a", encoding="utf-8") as fh:
        fh.write(json.dumps({"harness": harness, "instance_id": instance_id, "t0": t0, "t1": t1}) + "\n")


def wall_by_instance(out_dir: str) -> dict[str, float]:
    """Per instance, the total wall time over every window recorded for it."""
    totals: dict[str, float] = {}
    for row in _rows(os.path.join(out_dir, "windows.jsonl")):
        inst, t0, t1 = row.get("instance_id"), row.get("t0"), row.get("t1")
        if inst is None or t0 is None or t1 is None:
            continue
        totals[inst] = totals.get(inst, 0.0) + (t1 - t0)
    return totals


def windows(out_dir: str) -> list[dict]:
    """The raw window rows a leg recorded, for publishing into the run directory."""
    return _rows(os.path.join(out_dir, "windows.jsonl"))


def wall_seconds(out_dir: str) -> float:
    """Total recorded wall time for a leg, malformed rows skipped."""
    return sum(wall_by_instance(out_dir).values())


def poll(out_dir: str, stop: threading.Event) -> None:
    """Snapshot the backend's activity feed every POLL_SECONDS until asked to stop.

    Snapshots overlap, so the reader dedupes them by request id — see `totals()`.
    """
    while not stop.is_set():
        r = subprocess.run(
            ["curl", "-s", "-m", "10", C.BACKEND_URL + ACTIVITY_URL],
            capture_output=True,
            text=True,
        )
        with open(os.path.join(out_dir, "activity.jsonl"), "a", encoding="utf-8") as fh:
            fh.write(r.stdout + "\n")
        time.sleep(POLL_SECONDS)


def totals(out_dir: str) -> tuple[int, int, int, int]:
    """(api calls, input tokens, output tokens, cached tokens) over the deduped snapshots."""
    calls = tin = tout = tcache = 0
    seen = set()
    for snap in _rows(os.path.join(out_dir, "activity.jsonl")):
        rows = snap.get("data") if isinstance(snap, dict) else (snap if isinstance(snap, list) else [])
        for row in rows or []:
            rid = row.get("id")
            if rid in seen:
                continue
            seen.add(rid)
            tok = row.get("tokens", {})
            tin += tok.get("input_tokens", 0) or 0
            tout += tok.get("output_tokens", 0) or 0
            tcache += tok.get("cache_tokens", 0) or 0
            calls += 1
    return calls, tin, tout, tcache


def _rows(path: str) -> list[dict]:
    """JSONL that tolerates a truncated last line and unreadable middle lines."""
    try:
        with open(path, encoding="utf-8") as fh:
            lines = fh.readlines()
    except FileNotFoundError:
        return []
    out = []
    for line in lines:
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out
