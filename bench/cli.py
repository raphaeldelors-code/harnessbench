"""hb — the harnessbench CLI: one thing at a time, on one rig."""

from __future__ import annotations

import argparse
import subprocess
import sys

from bench import cohort, grading, profiles, records, runner
from bench import config as C

EPILOG = """\
how an experiment works here
  Every measurement varies exactly one dimension and pins the rest: a number only means
  something next to a number that differs from it in one way. Say which axis you are varying
  in a profile (profiles/*.json), run all of its legs in one rig session, and the legs are
  comparable by construction instead of by hope:

    hb profile list                       what this repo can already ask
    hb profile show sb40-6way-harness     what it holds, what it varies, over which tasks
    hb profile run sb40-6way-harness      every leg, one session, one run record
    hb compare <runA> <runB>              comparable? if not, which dimension says so
    hb validate && hb build               publish the cohorts the site renders

  One leg at a time, for when you are fixing something:
    hb smoke --harness X   hb run --harness X   hb eval --harness X   hb report

  The two lanes never mix: a harness-lane number (resolved %) and a model-lane number
  (tok/s) are answers to different questions and never appear in one comparison.
"""


def main(argv=None) -> int:
    """Run one command. A command that refuses is a line of output, not a traceback."""
    args = _parser().parse_args(argv)
    try:
        return _dispatch(args)
    except (profiles.ProfileError, records.ManifestError, FileNotFoundError) as exc:
        print(f"hb: {exc}", file=sys.stderr)
        return 1


def _dispatch(a) -> int:
    if getattr(a, "dataset", None):
        C.DATASET = a.dataset
    if a.cmd == "run":
        runner.RESUME["on"] = a.resume
    if a.cmd == "profile":
        return {"list": profiles.list_profiles, "show": profiles.show, "run": profiles.run}[a.action](a)
    if a.cmd == "compare":
        print(cohort.compare_report(cohort.load_run(a.a), cohort.load_run(a.b)))
        return 0
    if a.cmd in ("validate", "build"):
        return _gate("tools/validate_data.py" if a.cmd == "validate" else "site/build.py")
    actions = {
        "prep": runner.cmd_prep,
        "smoke": runner.cmd_smoke,
        "run": runner.cmd_run,
        "eval": grading.cmd_eval,
        "report": grading.cmd_report,
        "run-mini": grading.cmd_run_mini,
    }
    actions[a.cmd](a)
    return 0


def _gate(script: str) -> int:
    """Run a repo tool with this same interpreter, from the repo root."""
    return subprocess.run([sys.executable, script], cwd=records.REPO_ROOT).returncode


def _parser() -> argparse.ArgumentParser:
    ap = argparse.ArgumentParser(
        prog="hb",
        description=__doc__,
        epilog=EPILOG,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("prep", help="clone instance repos, fetch base commits")
    p = sub.add_parser("smoke", help="toy-repo fix test inside an eval container")
    p.add_argument("--harness", required=True)
    p = sub.add_parser("run", help="one harness over the instance set (one leg, not an experiment)")
    p.add_argument("--harness", required=True)
    p.add_argument(
        "--tag", help="out/<tag>/ for this leg, when it shares a harness with another (a model round)"
    )
    p.add_argument("--inst", action="append")
    p.add_argument("--resume", action="store_true")
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--dataset")
    p = sub.add_parser("eval", help="official grading of out/<leg>/preds.json")
    p.add_argument("--harness", required=True, help="leg tag on disk (out/<tag>/preds.json)")
    p.add_argument("--tag", help="leg tag, when it differs from --harness (a profile round's leg)")
    p.add_argument("--dataset")
    p = sub.add_parser("run-mini", help="legacy mini-swe-agent lane")
    p.add_argument("--inst", action="append")
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--dataset")
    sub.add_parser("report", help="leaderboard-style table")

    prof = sub.add_parser("profile", help="a whole comparable experiment, from profiles/*.json")
    psub = prof.add_subparsers(dest="action", required=True)
    psub.add_parser("list", help="the questions this repo can already ask")
    ps = psub.add_parser("show", help="print a profile: what it holds, varies, over which tasks")
    ps.add_argument("id")
    pr = psub.add_parser("run", help="execute every leg in one rig session, then write the record(s)")
    pr.add_argument("id")
    pr.add_argument(
        "--overwrite",
        action="store_true",
        help="replace the run dir this profile would write, if one already exists",
    )

    cmp = sub.add_parser("compare", help="are two runs comparable? if not, which dimension says so")
    cmp.add_argument("a", help="run id under runs/, or a path to a run.json")
    cmp.add_argument("b", help="run id under runs/, or a path to a run.json")
    sub.add_parser("validate", help="hold every published data file to its schema")
    sub.add_parser("build", help="regenerate site/public/data/site.json")
    return ap


if __name__ == "__main__":
    sys.exit(main())
