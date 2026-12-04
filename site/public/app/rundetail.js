// rundetail.js — the drill-down half of the runs view: one run's summary, versions, per-leg
// results and per-instance grid, then one instance's verdict. Harness lane gets the wall-time
// candlesticks; the model lane gets its agentic scorecard or serving rows, depending on what the
// run recorded. Pre-standard runs say so up front and stay read-only.

import { node, setCrumbs, submenu } from "./main.js";
import { candles, quantile } from "./charts.js";
import { card, CELL_CLASS, CODE, fmtInt, fmtWall, kv, modelName, table } from "./ui.js";

/* ---------- run detail ---------------------------------------------------------------- */

function summaryCard(run) {
  const d = run.dimensions || {};
  const model =
    typeof run.model === "string" ? run.model : [run.model?.slug, run.model?.quant].filter(Boolean).join(" ");
  return card(
    "Summary",
    run.date,
    kv([
      ["run id", run.id],
      ["lane", run.kind],
      ["model", model],
      ["rig", run.rig_id || run.hardware || d.rig],
      ["dataset", run.dataset?.name || d.dataset],
      ["instance set", run.instances?.length ? `${run.instances.length} tasks` : null],
      ["standard", run.standard],
      ["varied", (d.varied || run.varied || []).join(", ") || "nothing — fully held"],
      ["baseline", run.baseline],
      ["seed", run.seed],
      ["workers", run.workers],
      ...(run.kind === "harness" ? [["n_instances", run.n_instances]] : [["title", run.title], ["verdict", run.verdict]]),
      ...(run.notes ? [["notes", run.notes]] : []),
    ]),
  );
}

function versionsCard(run) {
  const v = run.versions || {};
  return card(
    "Versions",
    "what produced these numbers",
    kv([
      ["rig", v.rig || run.rig_id],
      ["model", [v.model, v.model_args].filter(Boolean).join(" · ")],
      ["inference stack", [v.strata_terminal, v.engine, v.llama_swap].filter(Boolean).join(" / ")],
      ["gpu", v.gpu],
      ["dataset", v.dataset],
      ["runner", v.runner_workers != null ? `${v.runner_workers} workers · ${v.per_instance_timeout_s}s timeout` : null],
      ["harness versions", Object.entries(v.harness_versions || {}).map(([k, val]) => `${k} = ${val}`).join(" · ")],
    ]),
  );
}

function legsTable(run) {
  const legs = Object.entries(run.harnesses || {})
    .map(([name, l]) => ({ name, l }))
    .sort((a, b) => b.l.resolved - a.l.resolved);
  const n = run.n_instances || (run.instances || []).length || "?";
  return card(
    "Per-harness results",
    `${legs.length} harnesses · ${n} instances each · sorted by resolved`,
    table(
      ["harness", "resolved", "wall", "input tok", "output tok", "cache tok", "calls", "resolved/GPU-h"],
      legs.map(({ name, l }) => [
        name,
        `${l.resolved}/${n}`,
        fmtWall(l.wall_s),
        fmtInt(l.input_tokens),
        fmtInt(l.output_tokens),
        fmtInt(l.cache_tokens),
        fmtInt(l.calls),
        l.resolved_per_gpu_h != null ? l.resolved_per_gpu_h.toFixed(2) : "–",
      ]),
    ),
  );
}

/** p10–p90 wall time per harness, candlesticks; needs ≥5 timed instances per leg (§5.5). */
function wallCard(run) {
  const legs = Object.keys(run.windows || {});
  const rows = legs
    .map((leg) => {
      const w = (run.windows[leg] || [])
        .map((x) => x.wall_s / 60)
        .filter((v) => v != null)
        .sort((a, b) => a - b);
      return { label: leg, n: w.length, lo: quantile(w, 0.1), med: quantile(w, 0.5), hi: quantile(w, 0.9) };
    })
    .filter((x) => x.n >= 5 && x.lo != null)
    .sort((a, b) => b.med - a.med);
  const dropped = legs.filter((leg) => !rows.some((x) => x.label === leg));
  if (!rows.length) return null;
  const cv = node("canvas", {
    role: "img",
    "aria-label": `Wall time per instance, p10 to p90 in minutes, for ${rows.length} harnesses. Slowest first.`,
  });
  const el = card(
    "Wall time per instance",
    dropped.length
      ? `excluded, fewer than 5 timed instances: ${dropped.join(", ")}`
      : `${rows.length} harnesses with at least 5 timed instances`,
    [
      node("div", { style: `height:${Math.max(170, rows.length * 36 + 40)}px` }, [cv]),
      node("div", { className: "legend" }, [
        node("span", {}, [node("i", { style: "background:var(--accent);" }), "p10–p90 body · white tick = median"]),
      ]),
    ],
  );
  return { el, draw: () => candles(cv, rows, "minutes per instance") };
}

function instanceTable(run) {
  const legs = Object.keys(run.harnesses || {});
  const href = (inst) => `#/runs/${encodeURIComponent(run.id)}/${encodeURIComponent(inst)}`;
  const instances = run.instances || [];
  return card(
    "Per-instance drill-down",
    `${instances.length} instances — click one for its detail`,
    node("div", { className: "table-wrap" }, [
      node("table", {}, [
        node("thead", {}, [
          node("tr", {}, [node("th", { text: "instance" }), ...legs.map((l) => node("th", { text: l }))]),
        ]),
        node(
          "tbody",
          {},
          instances.map((inst) =>
            node("tr", {}, [
              node("th", { scope: "row" }, node("a", { href: href(inst), text: inst })),
              ...legs.map((leg) => {
                const code = ((run.harnesses[leg] || {}).per_instance || {})[inst];
                return node("td", {}, code
                  ? node("a", {
                      href: href(inst),
                      className: CELL_CLASS[code] || "icell",
                      text: code,
                      title: `${leg} on ${inst}: ${CODE[code] || code}`,
                    })
                  : "–");
              }),
            ]),
          ),
        ),
      ]),
    ]),
  );
}

/* ---------- model-lane detail --------------------------------------------------------- */

function agenticCard(run) {
  const a = run.agentic || {};
  const p = a.perf || {};
  return card(
    "Agentic scorecard",
    `${a.n_instances ?? "?"} instances · ${fmtWall((a.gpu_hours || 0) * 3600)} GPU-h`,
    kv([
      ["steps cap", a.steps_cap],
      ["temperature", a.temperature],
      ["resolved", a.resolved],
      ["unresolved", a.unresolved],
      ["empty patch", a.empty],
      ["partial credit", a.partial_credit],
      ["resolved/GPU-h", a.resolved_per_gpu_h != null ? a.resolved_per_gpu_h.toFixed(2) : null],
      ["encode med", p.encode_med != null ? `${Math.round(p.encode_med)} ms` : null],
      ["decode med", p.decode_med != null ? `${Math.round(p.decode_med)} ms` : null],
      ["cache hit", p.cache_pct != null ? `${p.cache_pct.toFixed(1)}%` : null],
    ]),
  );
}

function agenticInstances(run) {
  const per = (run.agentic || {}).per_instance || [];
  return card(
    "Per-instance drill-down",
    `${per.length} instances — click one for its detail`,
    table(
      ["instance", "result", "steps", "credit", "patch"],
      per.map((pi) => [
        node("a", {
          href: `#/runs/${encodeURIComponent(run.id)}/${encodeURIComponent(pi.instance)}`,
          text: pi.instance,
        }),
        pi.result ?? "–",
        pi.steps ?? "–",
        pi.credit != null ? Number(pi.credit).toFixed(2) : "–",
        pi.patch ? "✓" : "–",
      ]),
    ),
  );
}

function rowsTable(run) {
  return card(
    "Serving rows",
    `${run.n_rows || (run.rows || []).length} measured rows · ${run.n_warm || 0} warm-only`,
    table(
      ["leg", "tag", "input tok", "output tok", "prefill tok/s", "decode tok/s"],
      (run.rows || []).map((r) => [
        r.leg ?? "–",
        r.tag ?? "–",
        fmtInt(r.in_tok),
        fmtInt(r.out_tok),
        r.pp != null ? r.pp.toFixed(1) : "–",
        r.tps != null ? r.tps.toFixed(1) : "–",
      ]),
    ),
  );
}

function cellsTable(run) {
  const cells = run.cells || [];
  const legs = [...new Set(cells.flatMap((c) => Object.keys(c.legs || {})))].sort();
  return card(
    "Throughput by cell",
    `${cells.length} cells · legs: ${legs.join(", ") || "unrecorded"}`,
    table(
      ["cell", "input tok", ...legs.flatMap((l) => [`${l} prefill`, `${l} decode`])],
      cells.map((c) => [
        c.cell,
        fmtInt(c.in_tok),
        ...legs.flatMap((l) => {
          const g = (c.legs || {})[l];
          return [g?.pp != null ? g.pp.toFixed(1) : "–", g?.tps != null ? g.tps.toFixed(1) : "–"];
        }),
      ]),
    ),
  );
}

/* ---------- instance detail ----------------------------------------------------------- */

export function renderInstance(run, inst, mount) {
  setCrumbs([
    { label: "Overview", href: "#/overview" },
    { label: "Runs", href: "#/runs" },
    { label: run.id, href: `#/runs/${encodeURIComponent(run.id)}` },
    { label: inst },
  ]);
  submenu("");
  mount.replaceChildren();
  if (run.kind === "harness") {
    const rows = Object.keys(run.harnesses || {}).map((leg) => ({
      leg,
      code: ((run.harnesses[leg] || {}).per_instance || {})[inst],
      wall: (run.windows?.[leg] || []).find((w) => w.inst === inst)?.wall_s ?? null,
    }));
    mount.append(
      card(
        inst,
        `${run.id} · ${modelName(run)} · ${run.date}`,
        table(
          ["harness", "verdict", "wall time"],
          rows.map(({ leg, code, wall }) => [
            leg,
            code
              ? node("span", { className: CELL_CLASS[code] || "icell", text: `${code} — ${CODE[code] || "ungraded"}` })
              : "–",
            fmtWall(wall),
          ]),
        ),
      ),
    );
  } else {
    const pi = ((run.agentic || {}).per_instance || []).find((p) => p.instance === inst);
    if (!pi) {
      mount.append(
        node("div", { className: "empty" }, [
          node("p", { className: "empty__title", text: `No detail for “${inst}”` }),
          node("p", { text: "This run did not record a per-instance breakdown for it." }),
        ]),
      );
    } else {
      mount.append(
        card(
          inst,
          `${run.id} · ${modelName(run)} · ${run.date}`,
          kv([
            ["result", pi.result],
            ["steps", pi.steps],
            ["credit", pi.credit != null ? Number(pi.credit).toFixed(2) : null],
            ["patch", pi.patch ? "produced" : "none"],
          ]),
        ),
      );
    }
  }
  mount.append(
    node("p", {}, node("a", { href: `#/runs/${encodeURIComponent(run.id)}`, text: `← back to ${run.id}` })),
  );
}

/* ---------- route ---------------------------------------------------------------------- */

export function renderDetail(run, mount) {
  setCrumbs([
    { label: "Overview", href: "#/overview" },
    { label: "Runs", href: "#/runs" },
    { label: run.id },
  ]);
  submenu("");
  const parts = [summaryCard(run)];
  if (run.standard !== "v2")
    parts.push(
      node("div", { className: "empty" }, [
        node("p", { className: "empty__title", text: "Pre-standard run — read-only" }),
        node("p", {
          text:
            "Its dimensions were inferred afterwards from files that never measured them, so nothing here is " +
            "comparable against a newer run. The numbers are still the numbers.",
        }),
      ]),
    );
  if (run.kind === "harness") {
    const wall = wallCard(run);
    parts.push(legsTable(run));
    if (wall) parts.push(wall.el);
    parts.push(instanceTable(run), versionsCard(run));
    mount.replaceChildren(...parts);
    if (wall) wall.draw();
  } else if (run.agentic) {
    mount.replaceChildren(...parts, agenticCard(run), agenticInstances(run));
  } else {
    mount.replaceChildren(...parts, rowsTable(run), cellsTable(run));
  }
}
