// speed.js — Results-only ctx-sweep small multiples.
// Each run/configuration owns its charts and exact rows; no cross-config aggregation.

import { node, card, table, emptyState, fmtInt, summaryChildren, NOT_RECORDED } from "./ui.js";
import { DEPTH_ORDER, depthLabel, isSpeedRun, sortDepthRows } from "./throughput.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const WIDTH = 360;
const HEIGHT = 220;
const LEFT = 64;
const RIGHT = 34;
const TOP = 22;
const PLOT_H = 142;
const PLOT_W = WIDTH - LEFT - RIGHT;
const AXIS_Y = TOP + PLOT_H;
const present = (value) => typeof value === "number" && Number.isFinite(value);
const rateText = (value) => (present(value) ? `${String(value)} tok/s` : NOT_RECORDED);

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

function niceCeil(value) {
  if (!(value > 0)) return 1;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const scaled = value / magnitude;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 2.5 ? 2.5 : scaled <= 5 ? 5 : 10;
  return nice * magnitude;
}

function depthRows(run) {
  const rows = Array.isArray(run?.rows) ? run.rows : [];
  return sortDepthRows(rows.filter((row) => DEPTH_ORDER.includes(row?.leg)));
}

function exactValues(rows, model) {
  if (!rows.length) return node("p", { className: "chart-empty", text: "No context-depth rows recorded." });
  const values = table(
    ["Context depth", "Prefill", "Decode"],
    rows.map((row) => [depthLabel(row?.leg), rateText(row?.pp), rateText(row?.tps)]),
  );
  values.classList.add("speed-card__values");
  values.querySelector("table").setAttribute("aria-label", `${model} exact context-depth speeds in tok/s`);
  [...values.querySelectorAll("tbody tr")].forEach((tr, index) => {
    tr.dataset.depth = rows[index]?.leg || "";
    [rows[index]?.pp, rows[index]?.tps].forEach((value, cell) => {
      tr.cells[cell + 1].dataset.value = present(value) ? String(value) : NOT_RECORDED;
    });
  });
  return node("details", { className: "speed-card__details" }, [
    node("summary", { text: "Exact values · tok/s" }),
    values,
  ]);
}

function speedChart(rows, key, label, model) {
  const title = `${label} speed vs. context depth`;
  const host = node("div", { className: "speed-chart" }, [
    node("h3", { className: "speed-chart__title", text: title }),
    node("p", { className: "speed-chart__note", text: `tok/s · ${model} · one run/configuration` }),
  ]);
  const values = rows.map((row) => row?.[key]);
  if (!rows.length || !values.some(present)) {
    host.append(node("p", { className: "chart-empty", text: NOT_RECORDED }));
    return host;
  }

  const maximum = niceCeil(Math.max(...values.filter(present), 1e-9));
  const xAt = (index) => LEFT + (rows.length === 1 ? PLOT_W / 2 : (index / (rows.length - 1)) * PLOT_W);
  const yAt = (value) => TOP + PLOT_H - (value / maximum) * PLOT_H;
  const points = rows.map((row, index) => {
    const value = row?.[key];
    return { label: depthLabel(row?.leg), value, x: xAt(index), y: present(value) ? yAt(value) : null };
  });
  const root = svgNode("svg", {
    viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
    role: "group",
    class: "speed-chart__svg",
    "aria-label": `${model}: ${title} in tok/s`,
  });
  root.append(
    svgNode("title", { text: title }),
    svgNode("desc", { text: "Exact values are in the adjacent details table. Focus a context-depth position for its readout." }),
  );
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = (maximum / 4) * tick;
    const y = yAt(value);
    root.append(
      svgNode("line", { x1: LEFT, y1: y, x2: WIDTH - RIGHT, y2: y, class: "speed-chart__grid" }),
      svgNode("text", { x: LEFT - 8, y: y + 4, "text-anchor": "end", class: "speed-chart__tick", text: fmtInt(value) }),
    );
  }
  root.append(
    svgNode("line", { x1: LEFT, y1: TOP, x2: LEFT, y2: AXIS_Y, class: "speed-chart__axis" }),
    svgNode("line", { x1: LEFT, y1: AXIS_Y, x2: WIDTH - RIGHT, y2: AXIS_Y, class: "speed-chart__axis" }),
    svgNode("text", { x: 12, y: TOP + PLOT_H / 2, transform: `rotate(-90 12 ${TOP + PLOT_H / 2})`, "text-anchor": "middle", class: "speed-chart__axis-title", text: "tok/s" }),
    svgNode("text", { x: LEFT + PLOT_W / 2, y: HEIGHT - 8, "text-anchor": "middle", class: "speed-chart__axis-title", text: "Context depth" }),
  );
  points.forEach((point) => {
    root.append(svgNode("text", { x: point.x, y: AXIS_Y + 20, "text-anchor": "middle", class: "speed-chart__x-label", text: point.label }));
  });

  const crosshair = svgNode("line", { x1: LEFT, y1: TOP, x2: LEFT, y2: AXIS_Y, visibility: "hidden", class: "speed-chart__crosshair" });
  root.append(crosshair);
  let path = "";
  let open = false;
  points.forEach((point) => {
    if (!present(point.value)) {
      open = false;
      return;
    }
    path += `${open ? "L" : "M"} ${point.x} ${point.y} `;
    open = true;
  });
  root.append(svgNode("path", { d: path, fill: "none", stroke: "var(--accent)", "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", class: "speed-chart__line" }));
  points.forEach((point) => {
    if (!present(point.value)) return;
    root.append(
      svgNode("circle", { cx: point.x, cy: point.y, r: 6, fill: "var(--paper)", class: "speed-chart__point-ring" }),
      svgNode("circle", { cx: point.x, cy: point.y, r: 4, fill: "var(--accent)", class: "speed-chart__point" }),
    );
  });
  const last = [...points].reverse().find((point) => present(point.value));
  if (last) {
    root.append(svgNode("text", {
      x: last.x - 8,
      y: last.y < TOP + 18 ? last.y + 20 : last.y - 10,
      "text-anchor": "end",
      class: "speed-chart__end-label",
      text: String(last.value),
    }));
  }

  const tooltip = node("div", { className: "speed-chart__tooltip", role: "tooltip", hidden: true });
  const plot = node("div", { className: "speed-chart__plot" }, [root, tooltip]);
  const show = (index) => {
    const point = points[index];
    const y = point.y == null ? AXIS_Y : point.y;
    crosshair.setAttribute("x1", point.x);
    crosshair.setAttribute("x2", point.x);
    crosshair.setAttribute("visibility", "visible");
    tooltip.replaceChildren(
      node("strong", { text: rateText(point.value) }),
      node("span", { text: `${point.label} context depth` }),
    );
    tooltip.style.setProperty("--speed-tip-x", `${(point.x / WIDTH) * 100}%`);
    tooltip.style.top = `${Math.max(0, (y / HEIGHT) * 100 - 12)}%`;
    tooltip.hidden = false;
  };
  const hide = () => {
    crosshair.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  };
  const hit = svgNode("rect", { x: LEFT, y: TOP, width: PLOT_W, height: PLOT_H, class: "speed-chart__hit" });
  hit.addEventListener("pointermove", (event) => {
    const bounds = root.getBoundingClientRect();
    if (!bounds.width) return;
    const x = (event.clientX - bounds.left) * (WIDTH / bounds.width);
    let nearest = 0;
    points.forEach((point, index) => {
      if (Math.abs(point.x - x) < Math.abs(points[nearest].x - x)) nearest = index;
    });
    show(nearest);
  });
  hit.addEventListener("pointerleave", hide);
  root.append(hit);
  points.forEach((point, index) => {
    const label = `${point.label}: ${rateText(point.value)}`;
    const focus = svgNode("g", { class: "speed-chart__focus", tabindex: "0", focusable: "true", "aria-label": label });
    focus.append(
      svgNode("title", { text: label }),
      svgNode("rect", { x: point.x - 24, y: TOP, width: 48, height: PLOT_H, class: "speed-chart__focus-ring" }),
    );
    focus.addEventListener("focus", () => show(index));
    focus.addEventListener("blur", hide);
    root.append(focus);
  });
  host.append(plot);
  return host;
}

function runCard(run) {
  const rows = depthRows(run);
  const model = run.model?.slug || run.dimensions?.model || run.id || "model";
  const fingerprint = run.dimensions?.config_fingerprint || NOT_RECORDED;
  const evidence = run.id
    ? node("a", { className: "target-link speed-card__evidence", href: `#/runs/${encodeURIComponent(run.id)}`, text: "Open run evidence" })
    : node("p", { className: "chart-empty", text: NOT_RECORDED });
  const body = node("div", { className: "speed-card__body" }, [
    node("div", { className: "speed-card__charts" }, [
      speedChart(rows, "pp", "Prefill", model),
      speedChart(rows, "tps", "Decode", model),
    ]),
    exactValues(rows, model),
    evidence,
  ]);
  const note = `Run ${run.id} · ${rows.length} context-depth ${rows.length === 1 ? "row" : "rows"}`;
  const section = card(`🤖 ${model} · ${fingerprint}`, note, body);
  section.querySelector(".card__note").replaceChildren(...summaryChildren(note));
  section.classList.add("speed-card");
  section.setAttribute("data-run-id", run.id || "");
  section.setAttribute("data-config-fingerprint", fingerprint);
  return section;
}

/** Append the Results-only speed section; all other route renderers stay unchanged. */
export function renderContextDepthSpeed(mount, { site }) {
  const runs = (Array.isArray(site?.model_runs) ? site.model_runs : []).filter(isSpeedRun);
  const grid = runs.length
    ? node("div", { className: "speed-grid" }, runs.map(runCard))
    : emptyState("📭", "No ctx-sweep model runs are recorded in the loaded data.");
  mount.append(node("section", { className: "speed-section", id: "context-depth-speed", "aria-labelledby": "context-depth-speed-title" }, [
    node("header", { className: "speed-section__head" }, [
      node("h2", { id: "context-depth-speed-title", text: "⚡ Context depth · speed only" }),
      node("p", { className: "speed-section__count", text: `${runs.length} context-depth ${runs.length === 1 ? "run" : "runs"}` }),
    ]),
    node("p", { className: "speed-section__note", text: "Curves are not cross-config rankings. Each card is one run/configuration; prefill and decode are separate charts. Units: tok/s." }),
    grid,
  ]));
}
