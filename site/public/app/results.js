// results.js — #/results, the landing: a stat band, the leaderboard (one row per
// run × leg system, competition-ranked on resolved %), and a compare panel that
// says per pair whether two systems are comparable. No coverage matrix, no cohort
// pickers, no controlled-diff panels — deliberate omissions (SPEC step 2).

import {
  node,
  fmtInt,
  fmtResolved,
  fmtWall,
  fmtTokens,
  fmtNum,
  competitionRanks,
  table,
  card,
  noRuns,
  flags,
  systemLabel,
  datasetLabel,
} from "./ui.js";
import { list, setParam, toggleParam } from "./state.js";
import { sparkline } from "./charts.js";

// — row model —
// One row per (run × leg): a row must be a complete system (DESIGN_RULES #5), and a
// multi-leg run has no honest single resolved%. Single-leg runs render exactly one
// row, i.e. one row per run. Multi-leg rows deep-link to #/runs/<id>?leg=<leg>.
function rowsOf(site) {
  const rows = [];
  for (const run of site.runs || []) {
    const legs = run.legs && run.legs.length ? run.legs : Object.keys(run.harnesses || {});
    const use = legs.length ? legs : [""];
    for (const leg of use) {
      rows.push({
        run,
        leg,
        stats: (run.harnesses || {})[leg] || {},
        multi: use.length > 1,
        key: use.length > 1 ? `${run.id}:${leg}` : run.id,
      });
    }
  }
  for (const r of rows) {
    r.x = r.stats.resolved || 0;
    r.n = r.run.n_instances || 0;
    r.pct = r.n ? r.x / r.n : 0;
  }
  rows.sort(
    (a, b) => b.pct - a.pct || String(b.run.date || "").localeCompare(String(a.run.date || "")),
  );
  return rows;
}

const pctLabel = (r) => `${Math.round(r.pct * 100)}%`;
const tokenTotal = (r) => {
  const s = r.stats;
  return (s.input_tokens || 0) + (s.output_tokens || 0) + (s.cache_tokens || 0);
};
const runHref = (r) =>
  `#/runs/${encodeURIComponent(r.run.id)}${r.multi && r.leg ? `?leg=${encodeURIComponent(r.leg)}` : ""}`;

// — stat band: five chunks, each a number, a label, one context line —
const runsCount = (site) => (site.runs || []).length;
function statBand(site, rows) {
  const chunk = (num, label, ctx, small) =>
    node("div", { className: "stat" }, [
      node("div", { className: `stat__num${small ? " sm" : ""}`, text: num }),
      node("div", { className: "stat__label", text: label }),
      node("div", { className: "stat__ctx", text: ctx }),
    ]);
  const best = rows[0]; // rows are sorted by resolved % desc
  const latest = rows.reduce((a, b) => (String(b.run.date || "") > String(a.run.date || "") ? b : a));
  const solved = rows.reduce((s, r) => s + r.x, 0);
  const gens = site.generations || [];
  const rig = gens.length ? gens.reduce((a, b) => ((b.generation || 0) > (a.generation || 0) ? b : a)) : null;
  return [
    chunk(fmtInt(runsCount(site)), "runs published", "harness runs in site.json"),
    chunk(`${best.x}/${best.n}`, "best resolved", `${pctLabel(best)} · ${systemLabel(best.run, best.leg)}`),
    chunk(fmtInt(solved), "tasks solved", `resolved across ${rows.length} system${rows.length === 1 ? "" : "s"}`),
    chunk(latest.run.date || "?", "latest run", systemLabel(latest.run, latest.leg), true),
    chunk(rig ? rig.id : "–", "rig", rig ? `gen ${rig.generation} · ${rig.gpu?.model || "?"}` : "no rig recorded", true),
  ];
}

// — takeaway: one plain sentence between the stat band and the leaderboard —
function takeaway(rows, ranks) {
  const best = rows[0]; // rows are sorted by resolved % desc; ranks[0] is 1
  const bestEff = best.stats.resolved_per_gpu_h || 0;
  let text = `Best so far: ${systemLabel(best.run, best.leg)} solved ${fmtResolved(best.x, best.n)} in ${fmtWall(best.stats.wall_s)} — ${fmtNum(best.stats.resolved_per_gpu_h)} resolved/GPU-h.`;
  const i = ranks.findIndex((rk) => rk > ranks[0]); // the #2 system, skipping ties
  if (i > -1) {
    const secondEff = rows[i].stats.resolved_per_gpu_h || 0;
    if (bestEff > 0 && secondEff > 0)
      text += ` That is ${(bestEff / secondEff).toFixed(1)}× the resolved/GPU-h of #${ranks[i]} (${systemLabel(rows[i].run, rows[i].leg)}).`;
  }
  return node("p", { className: "takeaway", text });
}

// — comparability: one-sentence verdict per pair, from the dimensions block —
const CMP_DIMS = [
  ["instance set", (r) => r.run.dimensions?.instance_set],
  ["dataset", (r) => r.run.dimensions?.dataset || r.run.dataset?.name],
  ["rig", (r) => r.run.dimensions?.rig || r.run.rig_id],
  ["config fingerprint", (r) => r.run.dimensions?.config_fingerprint],
];
function listPhrase(items) {
  if (items.length <= 1) return items[0] || "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}
function verdict(a, b) {
  const diff = CMP_DIMS.filter(([, get]) => String(get(a) ?? "unknown") !== String(get(b) ?? "unknown")).map(
    ([name]) => name,
  );
  if (!diff.length) return "comparable — same instance set, dataset, rig and config fingerprint.";
  return `not comparable — different ${listPhrase(diff)}.`;
}

// — compare panel: side-by-side metrics + per-pair verdicts —
function comparePanel(rows, rankOf, selected) {
  const sel = selected.map((k) => rows.find((r) => r.key === k)).filter(Boolean);
  if (!sel.length) return null;
  const metric = (label, get) => [label, ...sel.map(get)];
  // ×-vs-best anchor: each system's efficiency against the best one on the site
  const bestEff = Math.max(0, ...rows.map((r) => r.stats.resolved_per_gpu_h || 0));
  const metrics = [
    metric("Rank", (r) => String(rankOf.get(r.key))),
    metric("Resolved", (r) => fmtResolved(r.x, r.n)),
    metric("resolved/GPU-h", (r) => fmtNum(r.stats.resolved_per_gpu_h)),
    metric("× vs best (resolved/GPU-h)", (r) =>
      bestEff > 0 && (r.stats.resolved_per_gpu_h || 0) > 0
        ? `${((r.stats.resolved_per_gpu_h || 0) / bestEff).toFixed(1)}×`
        : "–"),
    metric("Wall time", (r) => fmtWall(r.stats.wall_s)),
    metric("Tokens (in+out+cache)", (r) => fmtTokens(tokenTotal(r))),
    metric("Standard", (r) => r.run.standard || "?"),
    metric("Dataset", (r) => datasetLabel(r.run)),
    metric("Instance set", (r) => String(r.run.dimensions?.instance_set || "?").slice(0, 12)),
    metric("Rig", (r) => r.run.dimensions?.rig || r.run.rig_id || "?"),
    metric("Date", (r) => r.run.date || "?"),
  ];
  const verdicts = node("ul", { className: "verdicts" });
  for (let i = 0; i < sel.length; i++)
    for (let j = i + 1; j < sel.length; j++)
      verdicts.append(
        node("li", {}, [
          node("strong", { text: `${systemLabel(sel[i].run, sel[i].leg)} vs ${systemLabel(sel[j].run, sel[j].leg)}: ` }),
          verdict(sel[i], sel[j]),
        ]),
      );
  const clear = node("button", { className: "btn", type: "button", text: "Clear selection" });
  clear.addEventListener("click", () => setParam("cmp", ""));
  return card(
    `Compare (${sel.length})`,
    "a column is a system; the verdicts say what may be compared",
    node("div", {}, [
      table(["", ...sel.map((r) => systemLabel(r.run, r.leg))], metrics),
      verdicts.childNodes.length ? verdicts : null,
      node("p", {}, [clear]),
    ]),
  );
}

export function renderResults(mount, { site, params }) {
  mount.append(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Results" }),
      node("p", {
        className: "view-sub",
        text: "Every system we have measured — a harness × a model × a dataset — ranked by tasks solved.",
      }),
    ]),
  );
  const band = node("div", { id: "statband", className: "statband" });
  const lb = node("div", { id: "leaderboard", className: "leaderboard" });
  mount.append(band);
  const runs = site.runs || [];
  const rows = rowsOf(site);
  if (!runs.length || !rows.length) {
    band.append(noRuns());
    lb.append(
      noRuns(
        "No runs yet — the leaderboard (rank, system, dataset, resolved x/N = p%, efficiency, tokens, date) appears after the first bench.",
      ),
    );
    mount.append(lb);
    return;
  }
  band.append(...statBand(site, rows));

  // leaderboard: one row per system, competition ranks (1,2,3,3,5) on resolved %
  const ranks = competitionRanks(rows, (r) => r.pct);
  const rankOf = new Map(rows.map((r, i) => [r.key, ranks[i]]));
  // DOM order on a populated site: statband → takeaway → leaderboard
  mount.append(takeaway(rows, ranks), lb);
  const selected = list(params, "cmp");
  const head = ["", "System", "Dataset", "Resolved", "resolved/GPU-h", "Tokens", "Date", "Flags"];
  const body = rows.map((r) => {
    const cb = node("input", { type: "checkbox", "aria-label": `compare ${systemLabel(r.run, r.leg)}` });
    cb.checked = selected.includes(r.key);
    cb.addEventListener("change", () => toggleParam("cmp", r.key));
    const fl = flags(r.run, site.generated);
    return [
      node("label", { className: "chk" }, [cb]),
      node("a", { href: runHref(r), text: systemLabel(r.run, r.leg), title: r.run.id }),
      node("span", { className: "badge", text: datasetLabel(r.run), title: r.run.dataset?.source || "dataset" }),
      fmtResolved(r.x, r.n),
      fmtNum(r.stats.resolved_per_gpu_h),
      node("span", {
        text: fmtTokens(tokenTotal(r)),
        title: `input ${fmtInt(r.stats.input_tokens)} · output ${fmtInt(r.stats.output_tokens)} · cache ${fmtInt(r.stats.cache_tokens)}`,
      }),
      r.run.date || "–",
      fl.length ? node("span", { className: "badge-row" }, fl) : "–",
    ];
  });
  lb.append(table(head, body));
  if (!selected.length)
    lb.append(
      node("p", {
        className: "muted",
        text: "Tick rows to compare two systems side by side — the panel also says whether they are comparable.",
      }),
    );

  const panel = comparePanel(rows, rankOf, selected);
  if (panel) mount.append(panel);

  // trend sparkline (optional per spec): resolved % over time, one point per system
  if (rows.length >= 2) {
    const chrono = [...rows].sort((a, b) => String(a.run.date || "").localeCompare(String(b.run.date || "")));
    const host = node("div", {});
    mount.append(
      card("Resolved % over time", `${chrono.length} systems, oldest first`, host),
    );
    sparkline(host, {
      ariaLabel: "Resolved percent over time, one point per published system",
      values: chrono.map((r) => r.pct),
      format: (v) => `${Math.round(v * 100)}%`,
    });
  }
}
