"""Data-derived DOM checks for every generated lane and honest empty branch."""

from __future__ import annotations

from smoke_charts import NOT_RECORDED, fmt_int
from smoke_run_common import branch, dimensions, encoded, is_agentic


def _integer(value):
    return NOT_RECORDED if value is None else fmt_int(value)


def _string(value):
    if isinstance(value, bool):
        return "true" if value else "false"
    return str(value)


def _dimensions_text(value):
    if not isinstance(value, dict) or not value:
        return NOT_RECORDED
    return ", ".join(
        f"{key}={NOT_RECORDED if item is None or item == '' else _string(item)}"
        for key, item in value.items()
    )


def _members(cohort):
    published = cohort.get("members") if isinstance(cohort.get("members"), list) else []
    if published:
        return published
    runs = cohort.get("runs") if isinstance(cohort.get("runs"), list) else []
    return [{"run": run, "label": NOT_RECORDED} for run in runs]


def _member_run(member):
    if isinstance(member, str):
        return member
    return member.get("run") or "" if isinstance(member, dict) else ""


def _check_round_index(page, label, errors, site):
    where = f"{label}/runs/models"
    models = site.get("models") if isinstance(site.get("models"), list) else []
    if page.query_selector("#round-index") is None:
        errors.append(f"{where}: missing static round index")
        return
    if not models:
        if page.query_selector("#round-index-empty.empty") is None:
            errors.append(f"{where}: empty model summaries lack an honest empty state")
        return
    actual = page.eval_on_selector_all(
        "#round-index [data-model-summary]",
        """els => els.map(el => ({
            slug: el.dataset.modelSummary, text: el.textContent || '',
            rounds: [...el.querySelectorAll('[data-round-id]')].map(r => ({
                id: r.dataset.roundId, text: r.textContent || '',
                hrefs: [...r.querySelectorAll('a')].map(a => a.getAttribute('href') || '')
            }))
        }))""",
    )
    if [item["slug"] for item in actual] != [model.get("slug") or "" for model in models]:
        errors.append(f"{where}: model summary order/ids do not match site.json")
    for model, item in zip(models, actual, strict=False):
        verdicts = model.get("verdicts") if isinstance(model.get("verdicts"), list) else []
        required = [
            model.get("slug") or NOT_RECORDED,
            _integer(model.get("n_runs")),
            fmt_int(len(verdicts)),
            _string(model.get("quant")) if model.get("quant") not in (None, "") else NOT_RECORDED,
            _string(model.get("family")) if model.get("family") not in (None, "") else NOT_RECORDED,
            _string(model.get("engine")) if model.get("engine") not in (None, "") else NOT_RECORDED,
            _integer(model.get("agentic_runs")),
        ]
        if any(value not in item["text"] for value in required):
            errors.append(f"{where}/{model.get('slug')}: missing published summary provenance")
        round_ids = [verdict.get("id") or "" for verdict in verdicts]
        if [round_["id"] for round_ in item["rounds"]] != round_ids:
            errors.append(f"{where}/{model.get('slug')}: round ids/order mismatch")
        for verdict, round_ in zip(verdicts, item["rounds"], strict=False):
            run_id = verdict.get("id") or ""
            legs = ", ".join(verdict.get("legs") or []) or NOT_RECORDED
            agentic = (
                NOT_RECORDED
                if verdict.get("agentic") is None
                else ("agentic" if verdict["agentic"] else "not agentic")
            )
            expected = [
                verdict.get("date") or NOT_RECORDED,
                verdict.get("verdict") or NOT_RECORDED,
                legs,
                agentic,
            ]
            if any(value not in round_["text"] for value in expected):
                errors.append(f"{where}/{run_id}: missing published round metadata")
            href = f"#/runs/{encoded(run_id)}" if run_id else None
            if href and href not in round_["hrefs"]:
                errors.append(f"{where}/{run_id}: missing round detail link")


def _check_comparability(page, label, errors, site):
    where = f"{label}/runs/comparability"
    if page.query_selector("#comparability-notes") is None:
        errors.append(f"{where}: missing comparability notes")
        return
    cohorts = site.get("cohorts") if isinstance(site.get("cohorts"), list) else []
    if not cohorts:
        empty = page.query_selector("#cohort-empty.empty")
        if empty is None or "No comparable set in this build" not in (empty.text_content() or ""):
            errors.append(f"{where}: empty cohorts lack the required honest wording")
    else:
        actual = page.eval_on_selector_all(
            "#comparability-notes [data-cohort-id]",
            """els => els.map(el => ({
                id: el.dataset.cohortId, text: el.textContent || '',
                members: [...el.querySelectorAll('[data-member-run]')].map(m => ({
                    run: m.dataset.memberRun, text: m.textContent || '',
                    hrefs: [...m.querySelectorAll('a')].map(a => a.getAttribute('href') || '')
                }))
            }))""",
        )
        if [item["id"] for item in actual] != [cohort.get("id") or "" for cohort in cohorts]:
            errors.append(f"{where}: cohort ids/order do not match site.json")
        for cohort, item in zip(cohorts, actual, strict=False):
            cohort_id = cohort.get("id") or ""
            required = [
                f"{cohort.get('kind') or 'run'} cohort — varied {cohort.get('axis') or NOT_RECORDED}",
                f"Held dimensions: {_dimensions_text(cohort.get('held'))}.",
            ]
            if any(value not in item["text"] for value in required):
                errors.append(f"{where}/{cohort_id}: missing held dimensions or axis")
            members = _members(cohort)
            if [member["run"] for member in item["members"]] != [_member_run(member) for member in members]:
                errors.append(f"{where}/{cohort_id}: cohort members/order mismatch")
            for member, actual_member in zip(members, item["members"], strict=False):
                run_id = _member_run(member)
                label_text = (
                    member.get("label")
                    if isinstance(member, dict) and member.get("label")
                    else run_id or NOT_RECORDED
                )
                if label_text not in actual_member["text"]:
                    errors.append(f"{where}/{cohort_id}/{run_id}: missing member label")
                href = f"#/runs/{encoded(run_id)}" if run_id else None
                if href and href not in actual_member["hrefs"]:
                    errors.append(f"{where}/{cohort_id}/{run_id}: missing member detail link")
    uncohorted = site.get("uncohorted") if isinstance(site.get("uncohorted"), list) else []
    if not uncohorted:
        empty = page.query_selector("#uncohorted-empty.empty")
        if empty is None or "No comparable set in this build" not in (empty.text_content() or ""):
            errors.append(f"{where}: empty uncohorted runs lack the required honest wording")
        return
    actual = page.eval_on_selector_all(
        "#comparability-notes [data-uncohorted-id]",
        """els => els.map(el => ({
            id: el.dataset.uncohortedId, text: el.textContent || '',
            hrefs: [...el.querySelectorAll('a')].map(a => a.getAttribute('href') || '')
        }))""",
    )
    if [item["id"] for item in actual] != [entry.get("id") or "" for entry in uncohorted]:
        errors.append(f"{where}: uncohorted ids/order do not match site.json")
    for entry, item in zip(uncohorted, actual, strict=False):
        run_id = entry.get("id") or ""
        if (
            "No comparable set" not in item["text"]
            or _dimensions_text(entry.get("dimensions")) not in item["text"]
        ):
            errors.append(f"{where}/{run_id}: missing uncohorted dimensions or note")
        href = f"#/runs/{encoded(run_id)}" if run_id else None
        if href and href not in item["hrefs"]:
            errors.append(f"{where}/{run_id}: missing uncohorted detail link")


def check_runs_lanes(page, label, errors, site):
    """Check models, cohorts, uncohorted, and measurement empty/branch states."""
    where = f"{label}/runs/lanes"
    if page.query_selector("#lane-indexes") is None:
        errors.append(f"{where}: missing generated lane indexes")
    _check_round_index(page, label, errors, site)
    _check_comparability(page, label, errors, site)
    runs = site.get("runs") if isinstance(site.get("runs"), list) else []
    model_runs = site.get("model_runs") if isinstance(site.get("model_runs"), list) else []
    if not runs and page.query_selector('[data-lane-empty="runs"]') is None:
        errors.append(f"{where}: empty harness lane lacks an honest state")
    if not model_runs and page.query_selector('[data-lane-empty="model_runs"]') is None:
        errors.append(f"{where}: empty model lane lacks an honest state")
    text = page.evaluate("() => document.querySelector('#view')?.textContent || ''")
    if (
        not any(is_agentic(run) for run in model_runs)
        and "No agentic outcome block was recorded in this build." not in text
    ):
        errors.append(f"{where}: missing agentic empty state")
    if (
        not any(dimensions(run).get("dataset") == "ctx-sweep" for run in model_runs)
        and "No fast-perf throughput rounds yet" not in text
    ):
        errors.append(f"{where}: missing ctx-sweep empty state")
    receipts = page.eval_on_selector_all(
        "#runlist .rcard", "els => els.map(el => ({id: el.dataset.runId || '', text: el.textContent || ''}))"
    )
    by_id = {item["id"]: item["text"] for item in receipts}
    for run in model_runs:
        run_id = run.get("id") or ""
        kind = branch(run)
        receipt = by_id.get(run_id, "")
        if kind == "agentic" and "resolved" not in receipt:
            errors.append(f"{where}/{run_id}: agentic row is not visible in Runs")
        elif kind == "ctx-sweep" and ("ctx-sweep" not in receipt or "per-depth rows" not in receipt):
            errors.append(f"{where}/{run_id}: ctx-sweep row is not visible in Runs")
        elif kind == "unsupported measurement" and "unsupported measurement" not in receipt:
            errors.append(f"{where}/{run_id}: unsupported row lacks its honest branch")


def check_method_lanes(page, label, errors, site):
    """Check every published rig generation, or the explicit empty history."""
    where = f"{label}/method/generations"
    section = page.query_selector("#rig-history")
    if section is None:
        errors.append(f"{where}: missing rig history section")
        return
    generations = site.get("generations") if isinstance(site.get("generations"), list) else []
    if not generations:
        if "Rig history was not recorded" not in (section.text_content() or ""):
            errors.append(f"{where}: empty rig history lacks the required wording")
        return
    actual = page.eval_on_selector_all(
        "#rig-history [data-generation-id]",
        "els => els.map(el => ({id: el.dataset.generationId || '', text: el.textContent || ''}))",
    )
    if [item["id"] for item in actual] != [generation.get("id") or "" for generation in generations]:
        errors.append(f"{where}: generation ids/order do not match site.json")
    for generation, item in zip(generations, actual, strict=False):
        generation_id = generation.get("id") or NOT_RECORDED
        required = [generation_id, f"generation {_string(generation.get('generation'))}"]
        for key in ("effective_from", "board", "os", "served_by", "updated_utc"):
            if generation.get(key) not in (None, ""):
                required.append(_string(generation[key]))
        required.append(_string(generation.get("description") or generation.get("notes") or NOT_RECORDED))
        for parent, key in (("gpu", "model"), ("cpu", "model")):
            value = (generation.get(parent) or {}).get(key)
            if value:
                required.append(_string(value))
        if (generation.get("memory") or {}).get("size_gib") is not None:
            required.append(f"{generation['memory']['size_gib']} GiB")
        if any(value not in item["text"] for value in required):
            errors.append(f"{where}/{generation_id}: missing published rig provenance")


def check_empty_renderers(page, label, errors):
    """Render empty and schema-legal shapes in detached DOM, never altering site.json."""
    states = page.evaluate(
        """async () => {
            const [{renderRuns}, {renderMethod}, {renderResults}, {modelDetail, modelRoundCard}] =
                await Promise.all([
                    import('./app/runsview.js'), import('./app/method.js'),
                    import('./app/results.js'), import('./app/runmodels.js')
                ]);
            const site = {runs: [], model_runs: [], models: [], cohorts: [], uncohorted: [], generations: []};
            const runs = document.createElement('div');
            const method = document.createElement('div');
            const results = document.createElement('div');
            renderRuns(runs, {site});
            renderMethod(method, {site});
            renderResults(results, {site});
            const fixtures = [
                {id: 'empty-agentic', agentic: {}, rows: []},
                {id: 'telemetry-agentic', agentic: {perf: {requests: 12}}, rows: []},
                {id: 'empty-instances-agentic', agentic: {per_instance: []}, rows: []},
                {id: 'zero-agentic', agentic: {resolved: 0, n_instances: 1}, rows: [
                    {leg: 'empty', tag: 'R', in_tok: 10, out_tok: 20, pp: 30, tps: 40}
                ]}
            ];
            const shapes = fixtures.map(run => {
                const mount = document.createElement('div');
                modelDetail(mount, run);
                return {id: run.id, text: mount.textContent || '',
                    receipt: modelRoundCard(run).textContent || ''};
            });
            const count = (root, selector) => root.querySelectorAll(selector).length;
            return {
                runs: runs.textContent || '', method: method.textContent || '',
                results: results.textContent || '', shapes,
                markers: {
                    resultsStat: count(results, '#statband .empty a[href="#/method"]'),
                    resultsRows: count(results, '#leaderboard .empty a[href="#/method"]'),
                    runsList: count(runs, '#runlist .empty a[href="#/method"]'),
                    harness: count(runs, '[data-lane-empty="runs"]'),
                    modelRuns: count(runs, '[data-lane-empty="model_runs"]'),
                    round: count(runs, '#round-index-empty.empty'),
                    cohorts: count(runs, '#cohort-empty.empty'),
                    uncohorted: count(runs, '#uncohorted-empty.empty'),
                    rig: count(method, '#rig-history .empty a[href="#/method"]')
                }
            };
        }"""
    )
    where = f"{label}/empty-renderers"
    for phrase in (
        "No harness task runs yet",
        "No model task or throughput runs yet",
        "No model summaries were recorded in this build.",
        "No comparable set in this build",
        "No agentic outcome block was recorded in this build.",
        "No fast-perf throughput rounds yet",
    ):
        if phrase not in states["runs"]:
            errors.append(f"{where}: missing Runs empty phrase {phrase!r}")
    for phrase in ("No harness task runs yet", "No harness rows yet"):
        if phrase not in states["results"]:
            errors.append(f"{where}: missing Results empty phrase {phrase!r}")
    if "Rig history was not recorded" not in states["method"]:
        errors.append(f"{where}: missing Method rig-history empty phrase")
    for marker, count in states["markers"].items():
        if count != 1:
            errors.append(f"{where}: empty marker {marker} occurs {count} times, expected once")
    for shape in states["shapes"]:
        shape_where = f"{where}/{shape['id']}"
        if shape["id"] == "zero-agentic":
            if "measurement: agentic" not in shape["text"] or "Raw rows" not in shape["text"]:
                errors.append(f"{shape_where}: zero-valued outcome block did not render agentic evidence")
            if "0/1 = 0%" not in shape["text"]:
                errors.append(f"{shape_where}: zero-valued resolved count is missing its denominator")
            continue
        for phrase in (
            "measurement: unsupported measurement",
            "Unsupported measurement",
            "Raw rows",
            NOT_RECORDED,
        ):
            if phrase not in shape["text"]:
                errors.append(f"{shape_where}: missing explicit unsupported/empty phrase {phrase!r}")
        if "Tokens & limits" in shape["text"]:
            errors.append(f"{shape_where}: telemetry-only/empty shape incorrectly rendered agentic telemetry")
        if "unsupported measurement" not in shape["receipt"]:
            errors.append(f"{shape_where}: receipt does not expose the unsupported branch")
