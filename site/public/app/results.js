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
  badge,
  competitionRanks,
  table,
  card,
  noRuns,
} from "./ui.js";
import { list, setParam, toggleParam } from "./state.js";
import { sparkline } from "./charts.js";

const DAY = 86400000;
const dateOf = (s) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) : null;
};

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

const systemLabel = (r) => `${r.run.dimensions?.harness || r.leg || "harness"} × ${r.run.model || "?"}`;
const datasetLabel = (r) => r.run.dimensions?.dataset || r.run.dataset?.name || "?";
const pctLabel = (r) => `${Math.round(r.pct * 100)}%`;
const tokenTotal = (r) => {
  const s = r.stats;
  return (s.input_tokens || 0) + (s.output_tokens || 0) + (s.cache_tokens || 0);
};
const runHref = (r) =>
  `#/runs/${encodeURIComponent(r.run.id)}${r.multi && r.leg ? `?leg=${encodeURIComponent(r.leg)}` : ""}`;

// — badges (decisions 2–4 in .worklog.md) —
function flags(r, generated) {
  const out = [];
  const d = dateOf(r.run.date);
  const g = dateOf(generated);
  if (d != null && g != null && (g - d) / DAY <= 14) out.push(badge("🆕", `new — published ${r.run.date}`));
  if (r.run.standard === "v2" && r.run.official_grader !== false)
    out.push(badge("✅", "official grader — rewards come from the official eval reports only"));
  if (r.run.standard !== "v2" || (r.run.caveats && r.run.caveats.length))
    out.push(
      badge(
        "⚠️",
        r.run.standard !== "v2"
          ? "legacy run — pre-standard manifest; historical, not comparable to v2 rows"
          : "carries caveats — read the run detail before comparing",
      ),
    );
  return out;
}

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
    chunk(`${best.x}/${best.n}`, "best resolved", `${pctLabel(best)} · ${systemLabel(best)}`),
    chunk(fmtInt(solved), "tasks solved", `resolved across ${rows.length} system${rows.length === 1 ? "" : "s"}`),
    chunk(latest.run.date || "?", "latest run", systemLabel(latest), true),
    chunk(rig ? rig.id : "–", "rig", rig ? `gen ${rig.generation} · ${rig.gpu?.model || "?"}` : "no rig recorded", true),
  ];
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
  const metrics = [
    metric("Rank", (r) => String(rankOf(r.key))),
    metric("Resolved", (r) => fmtResolved(r.x, r.n)),
    metric("resolved/GPU-h", (r) => fmtNum(r.stats.resolved_per_gpu_h)),
    metric("Wall time", (r) => fmtWall(r.stats.wall_s)),
    metric("Tokens (in+out+cache)", (r) => fmtTokens(tokenTotal(r))),
    metric("Standard", (r) => r.run.standard || "?"),
    metric("Dataset", (r) => datasetLabel(r)),
    metric("Instance set", (r) => String(r.run.dimensions?.instance_set || "?").slice(0, 12)),
    metric("Rig", (r) => r.run.dimensions?.rig || r.run.rig_id || "?"),
    metric("Date", (r) => r.run.date || "?"),
  ];
  const verdicts = node("ul", { className: "verdicts" });
  for (let i = 0; i < sel.length; i++)
    for (let j = i + 1; j < sel.length; j++)
      verdicts.append(
        node("li", {}, [
          node("strong", { text: `${systemLabel(sel[i])} vs ${systemLabel(sel[j])}: ` }),
          verdict(sel[i], sel[j]),
        ]),
      );
  const clear = node("button", { className: "btn", type: "button", text: "Clear selection" });
  clear.addEventListener("click", () => setParam("cmp", ""));
  return card(
    `Compare (${sel.length})`,
    "a column is a system; the verdicts say what may be compared",
    node("div", {}, [
      table(["", ...sel.map(systemLabel)], metrics),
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
  mount.append(band, lb);
  const runs = site.runs || [];
  const rows = rowsOf(site);
  if (!runs.length || !rows.length) {
    band.append(noRuns());
    lb.append(
      noRuns(
        "No runs yet — the leaderboard (rank, system, dataset, resolved x/N = p%, efficiency, tokens, date) appears after the first bench.",
      ),
    );
    return;
  }
  band.append(...statBand(site, rows));

  // leaderboard: one row per system, competition ranks (1,2,3,3,5) on resolved %
  const ranks = competitionRanks(rows, (r) => r.pct);
  const rankOf = new Map(rows.map((r, i) => [r.key, ranks[i]]));
  const selected = list(params, "cmp");
  const head = ["", "System", "Dataset", "Resolved", "resolved/GPU-h", "Tokens", "Date", "Flags"];
  const body = rows.map((r) => {
    const cb = node("input", { type: "checkbox", "aria-label": `compare ${systemLabel(r)}` });
    cb.checked = selected.includes(r.key);
    cb.addEventListener("change", () => toggleParam("cmp", r.key));
    const fl = flags(r, site.generated);
    return [
      node("label", { className: "chk" }, [cb]),
      node("a", { href: runHref(r), text: systemLabel(r), title: r.run.id }),
      node("span", { className: "badge", text: datasetLabel(r), title: r.run.dataset?.source || "dataset" }),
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