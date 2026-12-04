// compare.js — the controlled-difference page: pick one axis, see only the cohorts that vary
// exactly that axis, state what they held constant, and grey every run that could not pass the
// comparability rule with the dimension that says so. Legacy and unpaired runs are never charted.

import { setState } from "./state.js";
import { node, siteData, submenu } from "./main.js";

const AXES = ["harness", "model", "config_fingerprint", "dataset"];
const AXIS_LABEL = {
  harness: "Harness",
  model: "Model",
  config_fingerprint: "Engine config",
  dataset: "Dataset",
};
const CODE = { R: "resolved", P: "partial credit", U: "unresolved", E: "empty patch" };
const CELL_CLASS = { R: "icell icell--r", P: "icell", U: "icell icell--u", E: "icell icell--e" };

/** Exact two-sided McNemar on discordant counts (tasks won alone by each side). */
function mcNemarP(a, b) {
  const n = a + b;
  if (!n) return 1;
  let r = 1;
  let s = 0;
  for (let k = 0; k <= Math.min(a, b); k += 1) {
    if (k) r = (r * (n - k + 1)) / k;
    s += r;
  }
  return Math.min(1, (2 * s) / 2 ** n);
}

/** p<.001 / p<.01 / p=X.XX / ns — never "0.00", which is a claim, not a measurement. */
function pLabel(p) {
  if (p < 0.001) return "p<.001";
  if (p < 0.01) return "p<.01";
  if (p < 0.05) return `p=${p.toFixed(2)}`;
  return "ns";
}

function fmtInt(n) {
  return n == null ? "–" : n.toLocaleString("en-US");
}

function fmtTok(n) {
  if (n == null) return "–";
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `${Math.round(n / 1e3)}k`;
  return String(n);
}

function fmtWall(s) {
  if (s == null) return "–";
  const m = Math.round(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
}

function runIndex(site) {
  const idx = new Map();
  for (const r of site.runs || []) idx.set(r.id, r);
  for (const r of site.model_runs || []) idx.set(r.id, r);
  return idx;
}

/**
 * What one cohort member reports. A member whose run varies the axis contributes its leg;
 * a member pinned on the axis contributes the run itself. Harness legs carry outcome counts;
 * model legs carry speed medians (an agentic round's leg carries neither, and says so with "–").
 */
function memberStats(entry, label) {
  if (!entry) return null;
  if (entry.kind === "harness") {
    const leg = (entry.harnesses || {})[label];
    return leg ? { ...leg, n: entry.n_instances } : null;
  }
  const rows = (entry.rows || []).filter((row) => row.leg === label);
  if (!rows.length) return null;
  const med = (key) => {
    const vals = rows.map((r) => r[key]).filter((v) => v != null).sort((a, b) => a - b);
    return vals.length ? vals[(vals.length - 1) >> 1] : null;
  };
  return { tps: med("tps"), pp: med("pp"), in_tok: med("in_tok"), out_tok: med("out_tok") };
}

const HARNESS_ROWS = [
  ["resolved", (s) => `${s.resolved}/${s.n} (${Math.round((100 * s.resolved) / Math.max(1, s.n))}%)`],
  ["wall time", (s) => fmtWall(s.wall_s)],
  ["input tokens", (s) => fmtTok(s.input_tokens)],
  ["output tokens", (s) => fmtTok(s.output_tokens)],
  ["model calls", (s) => fmtInt(s.calls)],
  ["resolved / GPU-h", (s) => (s.resolved_per_gpu_h != null ? s.resolved_per_gpu_h.toFixed(2) : "–")],
];

const MODEL_ROWS = [
  ["decode tok/s", (s) => (s.tps != null ? s.tps.toFixed(1) : "–")],
  ["prompt tok/s", (s) => (s.pp != null ? s.pp.toFixed(1) : "–")],
  ["input tokens", (s) => fmtTok(s.in_tok)],
  ["output tokens", (s) => fmtTok(s.out_tok)],
];

/** What a cohort held constant, stated once above the table — the point of a controlled diff. */
function heldStrip(cohort) {
  const kids = [node("div", {}, [node("dt", { text: "varied" }), node("dd", { text: AXIS_LABEL[cohort.axis] })])];
  for (const [dim, value] of Object.entries(cohort.held || {})) {
    kids.push(node("div", {}, [node("dt", { text: dim.replace(/_/g, " ") }), node("dd", { text: String(value ?? "–") })]));
  }
  return node("div", { className: "held" }, kids);
}

function diffTable(cohort, index) {
  const stats = cohort.members.map((m) => memberStats(index.get(m.run), m.label));
  const rows = cohort.kind === "harness" ? HARNESS_ROWS : MODEL_ROWS;
  const head = node("tr", {}, [node("th", { text: "metric" })].concat(
    cohort.members.map((m) =>
      node("th", {}, node("a", { href: `#/runs/${encodeURIComponent(m.run)}`, text: m.label, title: `run ${m.run}` })),
    ),
  ));
  const body = rows.map(([label, get]) => node("tr", {}, [node("th", { scope: "row", text: label })].concat(
    stats.map((s) => node("td", { className: "num", text: s ? get(s) : "–" })),
  )));
  return node("div", { className: "table-wrap" }, [node("table", {}, [node("thead", {}, [head]), node("tbody", {}, body)])]);
}

/** Per-instance outcomes for a harness cohort: one row per task, one .icell per member. */
function instanceGrid(cohort, index) {
  if (cohort.kind !== "harness") return null;
  const entries = cohort.members.map((m) => index.get(m.run));
  const withInstances = entries.find((e) => e && (e.instances || []).length);
  if (!withInstances) return null;
  const head = node("tr", {}, [node("th", { text: "instance" })].concat(
    cohort.members.map((m) => node("th", { text: m.label })),
  ));
  const body = withInstances.instances.map((inst) => node("tr", {}, [node("th", { scope: "row", text: inst })].concat(
    cohort.members.map((m, i) => {
      const leg = ((entries[i] || {}).harnesses || {})[m.label];
      const code = leg ? (leg.per_instance || {})[inst] : undefined;
      if (!code) return node("td", { text: "–" });
      return node("td", {}, node("span", {
        className: CELL_CLASS[code] || "icell",
        text: code,
        title: `${m.label} on ${inst}: ${CODE[code] || code}`,
      }));
    }),
  )));
  return node("div", {}, [
    node("div", { className: "chart__title", text: "Per-instance outcomes" }),
    node("div", { className: "table-wrap" }, [node("table", {}, [node("thead", {}, [head]), node("tbody", {}, body)])]),
  ]);
}

function cohortCard(cohort, index) {
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: `${AXIS_LABEL[cohort.axis]} comparison — ${cohort.members.length} members · ${cohort.kind} lane` }),
      node("span", { className: "card__note", text: `from run${cohort.runs.length === 1 ? "" : "s"} ${cohort.runs.join(", ")}` }),
    ]),
    heldStrip(cohort),
    diffTable(cohort, index),
    instanceGrid(cohort, index),
    mcnemarCard(cohort, index),
  ].filter(Boolean));
}

function cssColor(name, fallback) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

function showTip(ev, text) {
  const tip = document.getElementById("tip");
  if (!tip) return;
  tip.textContent = text;
  tip.dataset.on = "1";
  tip.style.left = `${Math.min(ev.clientX + 12, window.innerWidth - 280)}px`;
  tip.style.top = `${Math.min(ev.clientY + 12, window.innerHeight - 90)}px`;
}

const hideTip = () => {
  const tip = document.getElementById("tip");
  if (tip) tip.dataset.on = "";
};

/** Pair stats for the lower-triangle cell (row i, column j); null when the pair was never measured. */
function pairLookup(cohort, index) {
  return (i, j) => {
    const a = cohort.members[i];
    const b = cohort.members[j];
    if (!a || !b || a.run !== b.run) return null;
    const mcn = (index.get(a.run) || {}).mcnemar || {};
    const forward = mcn[`${a.label}|${b.label}`];
    const d = forward || mcn[`${b.label}|${a.label}`];
    if (!d) return null;
    const aOnly = forward ? d.a_only : d.b_only;
    const bOnly = forward ? d.b_only : d.a_only;
    return { a_only: aOnly, b_only: bOnly, p: mcNemarP(aOnly, bOnly) };
  };
}

/**
 * McNemar heat map, drawn on canvas: lower triangle only (each pair once, read row-vs-column),
 * rotated column headers on a measured band so labels never overlap cells, colours read from
 * the page's CSS custom properties so light and dark themes both work.
 */
function drawMcGrid(cv, labels, lookup) {
  const dpr = window.devicePixelRatio || 1;
  const n = labels.length;
  const avail = cv.parentElement ? cv.parentElement.clientWidth : 600;
  const narrow = avail < 620;
  const L = narrow ? 96 : 130;
  const cw = Math.min(52, Math.max(40, (Math.max(avail, L + n * 40 + 10) - L - 10) / n));
  const W = Math.max(avail, L + n * cw + 10);
  const font = `${narrow ? 10 : 11}px ui-sans-serif, system-ui, sans-serif`;
  const mt = document.createElement("canvas").getContext("2d");
  mt.font = font;
  const maxLw = Math.max(...labels.map((h) => mt.measureText(h).width));
  const T = Math.min(150, Math.max(72, maxLw + 18));
  const rh = Math.max(26, Math.min(42, (380 - T) / n));
  const H = T + n * rh + 10;
  cv.style.width = `${W}px`;
  cv.style.height = `${H}px`;
  cv.width = W * dpr;
  cv.height = H * dpr;
  const g = cv.getContext("2d");
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.textBaseline = "middle";
  const ink2 = cssColor("--ink-2", "#4c555f");
  const ink3 = cssColor("--ink-3", "#7a848f");
  const onAccent = cssColor("--on-accent", "#ffffff");
  const okFill = cssColor("--ok", "#1f7a4d");
  const badFill = cssColor("--bad", "#b3261e");
  const noData = cssColor("--surface-2", "#eef1f3");
  const cellBg = cssColor("--surface", "#ffffff");
  labels.forEach((h, j) => {
    g.fillStyle = ink2;
    g.font = font;
    g.save();
    g.translate(L + j * cw + cw / 2, T - 8);
    g.rotate(-Math.PI / 2);
    g.textAlign = "left";
    g.fillText(h, 0, 0);
    g.restore();
  });
  labels.forEach((a, i) => {
    g.fillStyle = ink3;
    g.font = font;
    g.textAlign = "right";
    g.fillText(a.length > 16 ? `${a.slice(0, 15)}…` : a, L - 8, T + i * rh + rh / 2);
    labels.forEach((b, j) => {
      if (j >= i) return;
      const st = lookup(i, j);
      const sig = Boolean(st) && st.p < 0.05;
      const fill = !st || (!sig && st.a_only === st.b_only) ? noData : sig ? (st.a_only > st.b_only ? okFill : badFill) : cellBg;
      g.fillStyle = fill;
      g.globalAlpha = st && !sig ? 0.45 : 1;
      g.fillRect(L + j * cw + 2, T + i * rh + 2, cw - 4, rh - 4);
      g.globalAlpha = 1;
      g.textAlign = "center";
      if (!st) {
        g.fillStyle = ink3;
        g.fillText("—", L + j * cw + cw / 2, T + i * rh + rh / 2);
        return;
      }
      g.fillStyle = sig ? onAccent : ink2;
      g.fillText(`${st.a_only}–${st.b_only}`, L + j * cw + cw / 2, T + i * rh + rh / 2 - rh * 0.17);
      g.font = "9px ui-sans-serif, system-ui, sans-serif";
      g.fillText(pLabel(st.p), L + j * cw + cw / 2, T + i * rh + rh / 2 + rh * 0.24);
      g.font = font;
    });
  });
  cv.onmousemove = (ev) => {
    const box = cv.getBoundingClientRect();
    const j = Math.floor((ev.clientX - box.left - L) / cw);
    const i = Math.floor((ev.clientY - box.top - T) / rh);
    if (i < 0 || i >= n || j < 0 || j >= n || i === j) return hideTip();
    const st = lookup(i, j);
    showTip(ev, st
      ? `${labels[i]} won alone on ${st.a_only} · ${labels[j]} won alone on ${st.b_only} — exact McNemar ${pLabel(st.p)}`
      : "no measured pair for these two members");
  };
  cv.onmouseleave = hideTip;
}

function mcnemarCard(cohort, index) {
  if (cohort.kind !== "harness" || cohort.members.length < 2) return null;
  const labels = cohort.members.map((m) => m.label);
  const lookup = pairLookup(cohort, index);
  const cv = node("canvas", {
    role: "img",
    "aria-label": `McNemar heat map: tasks won alone between ${labels.length} harnesses on this cohort's held dimensions`,
  });
  // the canvas needs its laid-out width, which only exists once it is on screen
  requestAnimationFrame(() => drawMcGrid(cv, labels, lookup));
  const swatch = (color, text) => node("span", {}, [node("i", { style: `background:${color};` }), text]);
  return node("div", { className: "chart" }, [
    node("div", { className: "chart__title", text: "McNemar — tasks won alone (exact two-sided test)" }),
    node("div", { className: "hm" }, [cv]),
    node("div", { className: "legend" }, [
      swatch("var(--ok)", "row member won alone, significant"),
      swatch("var(--bad)", "column member won alone, significant"),
      swatch("var(--surface-2)", "not significant, or never measured"),
    ]),
  ]);
}

function isPinned(v) {
  return v !== null && v !== undefined && !["unknown", "legacy", ""].includes(String(v));
}

function reasonFor(entry) {
  if (entry.standard !== "v2")
    return "pre-standard — its dimensions were inferred from files that never measured them, so it never enters a controlled comparison";
  const dims = entry.dimensions || {};
  const unpinned = Object.keys(dims).filter((d) => d !== "kind" && !isPinned(dims[d]));
  if (unpinned.length) return `not pinned on: ${unpinned.join(", ")}`;
  return "no partner run holds its other dimensions constant";
}

/** Every run that could not enter a cohort on this axis, with the dimension that says why. */
function greyedCard(site, axis, lane, comparableIds) {
  const all = [...(site.runs || []), ...(site.model_runs || [])];
  const list = all
    .filter((r) => (lane === "all" || r.kind === lane) && !comparableIds.has(r.id))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  if (!list.length) return null;
  return node("section", { className: "card" }, [
    node("div", { className: "card__head" }, [
      node("h2", { className: "chart__title", text: `Not comparable on the ${AXIS_LABEL[axis].toLowerCase()} axis` }),
      node("span", { className: "card__note", text: `${list.length} run${list.length === 1 ? "" : "s"} greyed — listed, never charted` }),
    ]),
    node("div", { className: "stack" }, list.map((r) => node("div", { className: "row" }, [
      node("a", { href: `#/runs/${encodeURIComponent(r.id)}`, text: r.id }),
      node("span", { className: "pill pill--mono", text: r.kind }),
      node("span", { className: "muted small", text: r.date }),
      node("span", { className: "muted small", text: reasonFor(r) }),
    ]))),
  ]);
}

function axisEmpty(axis, lane) {
  return node("div", { className: "empty" }, [
    node("p", { className: "empty__title", text: `No ${AXIS_LABEL[axis].toLowerCase()} cohorts yet` }),
    node("p", { text: lane === "all"
      ? "A cohort appears once two standard-v2 runs differ on this axis alone and are pinned on everything else. Run `hb profile run <id>` on the rig."
      : "The lane filter hides every cohort on this axis — switch lanes in the header, or produce a run with `hb profile run`." }),
  ]);
}

export function render(state) {
  const site = siteData();
  const mount = document.getElementById("compareMount");
  if (!site || !mount) return;
  const axis = AXES.includes(state.params.axis) ? state.params.axis : "harness";
  const lane = state.params.kind === "harness" || state.params.kind === "model" ? state.params.kind : "all";
  submenu("Axis", AXES.map((a) => node("button", {
    type: "button",
    text: AXIS_LABEL[a],
    "aria-pressed": String(a === axis),
    "aria-label": `Compare runs varying the ${AXIS_LABEL[a].toLowerCase()} axis`,
    onclick: () => setState({ axis: a }),
  })));
  mount.replaceChildren();
  const all = site.cohorts || [];
  const cohorts = all.filter((c) => c.axis === axis && (lane === "all" || c.kind === lane));
  const index = runIndex(site);
  const comparableIds = new Set(all.filter((c) => c.axis === axis).flatMap((c) => c.runs));
  if (cohorts.length) for (const c of cohorts) mount.append(cohortCard(c, index));
  else if (all.length) mount.append(axisEmpty(axis, lane));
  const greyed = greyedCard(site, axis, lane, comparableIds);
  if (greyed) mount.append(greyed);
}
