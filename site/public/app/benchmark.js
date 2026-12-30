// benchmark.js — data-derived, cohort-isolated Results explorer.
// The chart is an SVG alternative to the native table; no values live only in pixels.

import {
  node,
  card,
  table,
  emptyState,
  fmtInt,
  fmtResolved,
  fmtPct,
  fmtNum,
  wilson,
  NOT_RECORDED,
} from "./ui.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const finite = (value) => value != null && value !== "" && Number.isFinite(Number(value));
const validMeasure = (x, n) => finite(x) && finite(n) && Number(n) > 0 && Number(x) >= 0 && Number(x) <= Number(n);

function svgNode(tag, attrs = {}, children = []) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === "text") el.textContent = value;
    else el.setAttribute(key, value === true ? "" : String(value));
  }
  for (const child of [].concat(children)) {
    if (child == null || child === false) continue;
    el.append(child.nodeType ? child : document.createTextNode(String(child)));
  }
  return el;
}

function isContaminated(run) {
  if (!run) return false;
  const notes = [run.notes, ...(run.caveats || [])].filter(Boolean).join("\n");
  return notes.includes("LEG CONTAMINATED") || /infrastructure failure/i.test(notes);
}

function datasetOf(cohort) {
  return cohort.held?.dataset || cohort.dataset?.name || null;
}

function cohortEmoji(cohort) {
  return cohort.kind === "harness" ? "🧪" : cohort.kind === "model" ? "🤖" : "📊";
}

/** Build one row per cohort member, using only that cohort's recorded comparability group. */
export function deriveCohorts(site) {
  const harnessRuns = new Map((site.runs || []).map((run) => [run.id, run]));
  const modelRuns = new Map((site.model_runs || []).map((run) => [run.id, run]));
  const cohorts = (site.cohorts || []).map((cohort) => {
    const kind = cohort.kind;
    const rows = (cohort.members || []).map((member) => {
      const runId = String(member.run || "");
      const run = kind === "harness" ? harnessRuns.get(runId) : kind === "model" ? modelRuns.get(runId) : null;
      const stats = kind === "harness" ? run?.harnesses?.[member.label] || {} : run?.agentic || {};
      const x = stats.resolved;
      const n = kind === "harness" ? run?.n_instances : stats.n_instances;
      const efficiency = stats.resolved_per_gpu_h;
      const measured = validMeasure(x, n);
      const legs = run?.legs?.length ? run.legs : Object.keys(run?.harnesses || {});
      return {
        run,
        runId,
        label: member.label == null ? NOT_RECORDED : String(member.label),
        leg: member.label,
        multi: legs.length > 1,
        x: measured ? Number(x) : null,
        n: measured ? Number(n) : null,
        efficiency: finite(efficiency) ? Number(efficiency) : null,
        pct: measured ? Number(x) / Number(n) : null,
        ci: measured ? wilson(Number(x), Number(n), 1.96) : null,
        date: run?.date || null,
        contaminated: isContaminated(run),
      };
    });
    return { ...cohort, id: String(cohort.id || ""), alias: datasetOf(cohort), rows };
  });
  const aliasCounts = new Map();
  for (const cohort of cohorts) {
    if (cohort.alias) aliasCounts.set(cohort.alias, (aliasCounts.get(cohort.alias) || 0) + 1);
  }
  for (const cohort of cohorts) {
    const uniqueAlias = cohort.alias && aliasCounts.get(cohort.alias) === 1;
    cohort.indexValue = uniqueAlias ? cohort.alias : cohort.id;
    cohort.indexLabel = uniqueAlias ? cohort.alias : cohort.id || cohort.alias || NOT_RECORDED;
  }
  return cohorts;
}

/** Resolve full ids directly; a dataset alias is valid only when it names one cohort. */
export function resolveCohort(cohorts, bench) {
  if (bench == null || bench === "" || bench === "all") return { status: "all", cohorts };
  const value = String(bench);
  const exact = cohorts.filter((cohort) => cohort.id === value);
  if (exact.length === 1) return { status: "selected", cohorts: exact };
  if (exact.length > 1) return { status: "ambiguous", cohorts: [], value };
  const aliases = cohorts.filter((cohort) => cohort.alias === value);
  if (aliases.length === 1) return { status: "selected", cohorts: aliases };
  if (aliases.length > 1) return { status: "ambiguous", cohorts: [], value };
  return { status: "unknown", cohorts: [], value };
}

function evidenceHref(row) {
  if (!row.runId) return null;
  const leg = row.multi && row.leg ? `?leg=${encodeURIComponent(row.leg)}` : "";
  return `#/runs/${encodeURIComponent(row.runId)}${leg}`;
}

function intervalText(row) {
  return row.ci ? `95% CI ${fmtPct(row.ci[0])}–${fmtPct(row.ci[1])}` : NOT_RECORDED;
}

function efficiencyText(row) {
  return finite(row.efficiency) ? `${fmtNum(row.efficiency)} resolved/GPU-h` : NOT_RECORDED;
}

function compareRows(a, b) {
  return b.pct - a.pct || a.label.localeCompare(b.label) || a.runId.localeCompare(b.runId);
}

function orderedRows(rows) {
  const chart = rows.filter((row) => !row.contaminated && row.pct != null && row.ci).sort(compareRows);
  const rest = rows.filter((row) => !chart.includes(row));
  return { chart, table: [...chart, ...rest] };
}

function intervalsOverlap(rows) {
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i].ci;
      const b = rows[j].ci;
      if (a[0] <= b[1] && b[0] <= a[1]) return true;
    }
  }
  return false;
}

function systemCell(row) {
  return node("span", {}, [
    node("span", {}, [breakable(row.label)]),
    row.contaminated
      ? node("span", {
          className: "benchmark-row-caveat",
          text: " ⚠️ LEG CONTAMINATED — not a capability verdict; excluded from ranking and chart ordering",
        })
      : null,
  ]);
}

function valuesTable(cohort, rows) {
  const values = table(
    ["System", "Resolved", "Wilson 95% CI (z=1.96)", "Efficiency", "Date", "Evidence"],
    rows.map((row) => [
      systemCell(row),
      fmtResolved(row.x, row.n),
      intervalText(row),
      efficiencyText(row),
      row.date,
      evidenceHref(row)
        ? node("a", { className: "target-link", href: evidenceHref(row), text: "Open run evidence" })
        : NOT_RECORDED,
    ]),
  );
  values.classList.add("benchmark-values");
  values.setAttribute("data-cohort-id", cohort.id);
  [...values.querySelectorAll("tbody tr")].forEach((tr, index) => {
    tr.dataset.runId = rows[index].runId;
  });
  return values;
}

function shortLabel(label) {
  return label.length > 28 ? `${label.slice(0, 27)}…` : label;
}

function breakable(value) {
  const fragment = document.createDocumentFragment();
  for (const part of String(value).split(/([:=])/)) {
    if (!part) continue;
    fragment.append(document.createTextNode(part));
    if (part === ":" || part === "=") fragment.append(document.createElement("wbr"));
  }
  return fragment;
}

function breakableEmpty(emoji, sentence) {
  const state = emptyState(emoji, sentence);
  state.querySelector(".empty__text").replaceChildren(breakable(sentence));
  return state;
}

/** Horizontal resolved-rate bars with Wilson whiskers and a native-table equivalent. */
function chartSvg(cohort, rows, compact) {
  const width = compact ? 360 : 820;
  const plotX = compact ? 20 : 240;
  const plotW = compact ? 300 : 440;
  const valueX = compact ? 8 : 800;
  const top = 12;
  const rowH = compact ? 68 : 42;
  const axisY = top + rows.length * rowH + 8;
  const height = axisY + 48;
  const root = svgNode("svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    class: "benchmark-chart__svg",
    "aria-label": `${cohort.indexLabel}: resolved rates with Wilson 95% intervals`,
  });
  root.append(
    svgNode("title", { text: `${cohort.indexLabel} resolved rates` }),
    svgNode("desc", { text: "Bars show resolved rates; whiskers show Wilson 95% intervals. Exact values are shown with each bar and in the adjacent table." }),
  );
  for (let tick = 0; tick <= 4; tick++) {
    const x = plotX + (plotW * tick) / 4;
    root.append(
      svgNode("line", { x1: x, y1: top, x2: x, y2: axisY, class: "benchmark-chart__grid" }),
      svgNode("text", { x, y: axisY + 18, "text-anchor": "middle", class: "benchmark-chart__axis", text: `${tick * 25}%` }),
    );
  }
  root.append(svgNode("text", {
    x: plotX + plotW / 2, y: axisY + 38, "text-anchor": "middle",
    class: "benchmark-chart__axis-title", text: "Resolved rate (%)",
  }));
  rows.forEach((row, index) => {
    const y = top + index * rowH + (compact ? 12 : rowH / 2);
    const barY = compact ? y + 38 : y;
    const exact = `${row.label}: ${fmtResolved(row.x, row.n)}; ${intervalText(row)}`;
    const group = svgNode("g", {
      class: "benchmark-bar",
      tabindex: "0",
      focusable: "true",
      "aria-label": exact,
    });
    group.append(
      svgNode("title", { text: exact }),
      svgNode("rect", { x: 0, y: top + index * rowH, width, height: rowH, class: "benchmark-bar__hit" }),
      svgNode("text", { x: 8, y: y + 4, class: "benchmark-chart__label", text: shortLabel(row.label) }),
      svgNode("rect", {
        x: plotX,
        y: barY - 8,
        width: Math.max(0, row.pct * plotW),
        height: 16,
        rx: 3,
        fill: "var(--accent)",
        class: "benchmark-bar__fill",
      }),
    );
    const x = plotX + row.pct * plotW;
    const low = plotX + row.ci[0] * plotW;
    const high = plotX + row.ci[1] * plotW;
    const ciLines = [
      [low, barY, high, barY],
      [low, barY - 10, low, barY + 10],
      [high, barY - 10, high, barY + 10],
    ];
    for (const [x1, y1, x2, y2] of ciLines) {
      group.append(
        svgNode("line", { x1, y1, x2, y2, stroke: "var(--paper)", "stroke-width": 5, class: "benchmark-bar__whisker-halo" }),
        svgNode("line", { x1, y1, x2, y2, stroke: "var(--ink)", "stroke-width": 2, class: y1 === y2 ? "benchmark-bar__whisker" : "benchmark-bar__cap" }),
      );
    }
    group.append(
      svgNode("circle", { cx: x, cy: barY, r: 6, fill: "var(--paper)", class: "benchmark-bar__point-halo" }),
      svgNode("circle", { cx: x, cy: barY, r: 4, fill: "var(--ink)", class: "benchmark-bar__point" }),
      svgNode("text", compact
        ? { x: valueX, y: y + 19, class: "benchmark-chart__value", text: fmtResolved(row.x, row.n) }
        : { x: valueX, y: y + 4, "text-anchor": "end", class: "benchmark-chart__value", text: fmtResolved(row.x, row.n) }),
    );
    root.append(group);
  });
  return root;
}

function chartHost(cohort, rows) {
  const host = node("div", { className: "benchmark-chart" });
  if (!rows.length) {
    host.append(node("p", { className: "chart-empty", text: "No clean, recorded rows to chart; recorded values remain in the table." }));
    return host;
  }
  const legend = node("div", { className: "benchmark-chart__legend" }, [
    node("span", { className: "benchmark-chart__legend-item" }, [
      node("span", { className: "benchmark-chart__key benchmark-chart__key--bar", "aria-hidden": "true" }),
      node("span", { text: "Solid bar: resolved rate" }),
    ]),
    node("span", { className: "benchmark-chart__legend-item" }, [
      node("span", { className: "benchmark-chart__key benchmark-chart__key--ci", "aria-hidden": "true" }),
      node("span", { text: "Whisker/caps: Wilson 95% CI" }),
    ]),
  ]);
  host.append(
    legend,
    node("div", { className: "benchmark-chart__scroll benchmark-chart__scroll--wide" }, [chartSvg(cohort, rows, false)]),
    node("div", { className: "benchmark-chart__scroll benchmark-chart__scroll--compact" }, [chartSvg(cohort, rows, true)]),
  );
  return host;
}

function cohortSection(cohort) {
  const { chart, table: ordered } = orderedRows(cohort.rows);
  const held = cohort.held || {};
  const meta = [
    ["Cohort", cohort.id],
    ["Dataset", cohort.alias || NOT_RECORDED],
    held.config_fingerprint ? ["Config fingerprint", held.config_fingerprint] : null,
    held.rig ? ["Rig", held.rig] : null,
  ].filter(Boolean);
  const body = node("div", { className: "benchmark-cohort__body" }, [
    node("dl", { className: "benchmark-meta" }, meta.flatMap(([label, value]) => [
      node("dt", { text: label }),
      node("dd", {}, [breakable(value)]),
    ])),
  ]);
  if (!cohort.rows.length) {
    body.append(emptyState("📭", "No benchmark rows are recorded for this cohort."));
  } else {
    if (intervalsOverlap(chart)) body.append(node("p", { className: "benchmark-order", text: "Indicative order — intervals overlap" }));
    else if (chart.length > 1) body.append(node("p", { className: "benchmark-order", text: "Descriptive order — intervals do not overlap" }));
    else body.append(node("p", { className: "benchmark-order", text: "No cross-system ordering is implied" }));
    if (cohort.rows.some((row) => row.contaminated)) {
      body.append(node("p", {
        className: "benchmark-caveat",
        text: "⚠️ LEG CONTAMINATED — infrastructure failure; not a capability verdict. Recorded values and evidence remain visible; excluded from ranking and chart ordering.",
      }));
    }
    body.append(chartHost(cohort, chart), valuesTable(cohort, ordered));
  }
  const section = card(
    `${cohortEmoji(cohort)} ${cohort.indexLabel}`,
    `${fmtInt(cohort.rows.length)} system ${cohort.rows.length === 1 ? "row" : "rows"}`,
    body,
  );
  section.classList.add("benchmark-cohort");
  section.setAttribute("data-cohort-id", cohort.id);
  section.querySelector(".card__title").replaceChildren(document.createTextNode(`${cohortEmoji(cohort)} `), breakable(cohort.indexLabel));
  return section;
}

function benchmarkIndex(cohorts, resolution) {
  const link = (href, emoji, label, active) => node("a", {
    className: "benchmark-index__link",
    href,
    "aria-current": active ? "page" : null,
  }, [node("span", { text: emoji, "aria-hidden": "true" }), node("span", {}, [breakable(label)])]);
  return node("nav", { className: "benchmark-index", "aria-label": "Benchmark index" }, [
    link("#/results?bench=all", "🗂️", "All benchmarks", resolution.status === "all"),
    ...cohorts.map((cohort) => link(
      `#/results?bench=${encodeURIComponent(cohort.indexValue)}`,
      cohortEmoji(cohort),
      cohort.indexLabel,
      resolution.status === "selected" && resolution.cohorts[0]?.id === cohort.id,
    )),
  ]);
}

/** Render only the Results route; all other router views remain untouched. */
export function renderBenchmarkExplorer(mount, { site, params = {} }) {
  const cohorts = deriveCohorts(site);
  const resolution = resolveCohort(cohorts, params.bench);
  mount.replaceChildren(
    node("header", { className: "view-head" }, [
      node("h1", { text: "Results" }),
      node("p", { className: "view-sub", text: "Global grouped benchmark explorer. Each cohort stays separate; counts come from the loaded data." }),
    ]),
    benchmarkIndex(cohorts, resolution),
  );
  if (resolution.status === "unknown" || resolution.status === "ambiguous") {
    const ambiguous = resolution.status === "ambiguous";
    mount.append(breakableEmpty(
      ambiguous ? "🔀" : "🔍",
      ambiguous
        ? `Ambiguous benchmark “${resolution.value}”: the dataset alias matches more than one cohort. Use a full cohort id from the index.`
        : `Unknown benchmark “${resolution.value}”. Choose a benchmark from the index.`,
    ));
    return;
  }
  const visible = resolution.cohorts;
  if (!visible.length) {
    mount.append(breakableEmpty("📭", "No benchmark cohorts are available in the loaded data."));
    return;
  }
  const rows = visible.flatMap((cohort) => cohort.rows);
  const runCount = new Set(rows.map((row) => row.runId).filter(Boolean)).size;
  const scope = resolution.status === "all" ? "All" : "Filter";
  const cohortWord = visible.length === 1 ? "cohort" : "cohorts";
  const systemRowWord = rows.length === 1 ? "row" : "rows";
  const referencedRunWord = runCount === 1 ? "run" : "runs";
  mount.append(node("p", {
    className: "benchmark-summary",
    text: `${scope}: ${fmtInt(visible.length)} ${cohortWord} displayed · ${fmtInt(rows.length)} system ${systemRowWord} · ${fmtInt(runCount)} referenced ${referencedRunWord}`,
  }));
  mount.append(node("div", { className: "benchmark-groups" }, visible.map(cohortSection)));
}
