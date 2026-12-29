// charts.js — dependency-free canvas helpers with visible, exact DOM value tables.
// Every chart is attached before fit() measures its host. Null measurements stay in
// the table as "Not recorded"; they are never converted to zero or drawn as a bar.

import { node, table, fmtInt, NOT_RECORDED } from "./ui.js";

const cssVar = (name, fallback) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Size a canvas to its laid-out host width at devicePixelRatio. */
function fit(canvas, host, cssH) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = Math.max(1, host.clientWidth || 320);
  canvas.width = Math.round(cssW * dpr);
  canvas.height = Math.round(cssH * dpr);
  canvas.style.width = `${cssW}px`;
  canvas.style.height = `${cssH}px`;
  const ctx = canvas.getContext("2d");
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, cssW };
}

function ellipsize(ctx, text, maxW) {
  if (ctx.measureText(text).width <= maxW) return text;
  let t = String(text);
  while (t.length > 1 && ctx.measureText(`${t}…`).width > maxW) t = t.slice(0, -1);
  return `${t}…`;
}

const present = (v) => typeof v === "number" && Number.isFinite(v);

/**
 * A real DOM equivalent for a canvas: one row per x value and one column per series.
 * data-value retains the source number (or the explicit missing label), while the
 * visible cell uses the same formatter as the drawing.
 */
function valueTable(xs, series, format, rowLabel) {
  const head = [rowLabel, ...series.map((s) => s.label)];
  const rows = xs.map((x, i) => [
    x,
    ...series.map((s) => (present(s.values?.[i]) ? format(s.values[i]) : null)),
  ]);
  const wrap = table(head, rows);
  wrap.classList.add("chart-values");
  wrap.setAttribute("data-chart-values", "true");
  const body = wrap.querySelector("tbody");
  xs.forEach((x, i) => {
    [...body.rows[i].cells].forEach((cell, j) => {
      const raw = j === 0 ? x : series[j - 1].values?.[i];
      const missing = j > 0 && !present(raw);
      cell.setAttribute("data-value", missing ? NOT_RECORDED : String(raw));
      if (missing) cell.textContent = NOT_RECORDED;
    });
  });
  return wrap;
}

function legend(series, colors) {
  return node("div", { className: "chart-legend" }, series.map((s, j) =>
    node("span", { className: "chart-leg" }, [
      node("i", { className: "sw", style: `background: ${colors[j]}`, "aria-hidden": "true" }),
      node("span", { text: s.label }),
    ]),
  ));
}

function missingNote(host, xs, series, format, rowLabel) {
  host.append(node("p", { className: "chart-empty", text: NOT_RECORDED }));
  if (xs?.length && series?.length) host.append(valueTable(xs, series, format, rowLabel));
  return null;
}

/**
 * Horizontal bar chart with direct labels and an exact DOM table.
 * rows: [{label, value, color?, title?}] — drawn top to bottom.
 */
export function barChart(host, { ariaLabel, rows, format = (v) => String(Math.round(v * 100) / 100) }) {
  if (!rows?.length) return null;
  if (!rows.some((r) => present(r.value)))
    return missingNote(
      host,
      rows.map((r) => r.label),
      [{ label: "Value", values: rows.map((r) => r.value) }],
      format,
      "Task",
    );
  const canvas = node("canvas", { role: "img", "aria-label": ariaLabel });
  host.append(canvas);
  const rowH = 26;
  const padY = 10;
  const cssH = padY * 2 + rows.length * rowH;
  const { ctx, cssW } = fit(canvas, host, cssH);
  const ink = cssVar("--ink", "#172027");
  const muted = cssVar("--muted", "#5c636e");
  const accent = cssVar("--accent", "#172027");
  const labelW = Math.min(170, Math.max(80, cssW * 0.34));
  const valueW = 64;
  const plotX = labelW + 10;
  const plotW = Math.max(30, cssW - plotX - valueW);
  const max = Math.max(...rows.map((r) => (present(r.value) ? r.value : 0)), 1e-9);
  ctx.font = "12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  rows.forEach((r, i) => {
    const y = padY + i * rowH + rowH / 2;
    ctx.fillStyle = muted;
    ctx.textAlign = "right";
    ctx.fillText(ellipsize(ctx, r.label, labelW - 4), labelW, y);
    if (!present(r.value)) return;
    const w = Math.max(2, (r.value / max) * plotW);
    ctx.fillStyle = r.color || accent;
    ctx.fillRect(plotX, y - 8, w, 16);
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.fillText(format(r.value), plotX + w + 6, y);
  });
  // The table is the accessible source of truth, including missing values.
  host.append(valueTable(rows.map((r) => r.label), [{ label: "Value", values: rows.map((r) => r.value) }], format, "Task"));
  return canvas;
}

/**
 * Grouped wall-time bars with exact values in a DOM table. When cap is given, a
 * dashed line marks the per-instance timeout and the scale includes it.
 */
export function wallChart(host, { ariaLabel, tasks, series, cap = null, format = (v) => `${fmtInt(v)} s` }) {
  if (!tasks?.length || !series?.length) return null;
  if (!series.some((s) => s.values.some(present))) return missingNote(host, tasks, series, format, "Task");
  const colors = series.map((_, j) => (j === 1 ? cssVar("--accent-2", "#237A57") : cssVar("--accent", "#172027")));
  host.append(legend(series, colors));
  const canvas = node("canvas", { role: "img", "aria-label": ariaLabel });
  host.append(canvas);
  const k = series.length;
  const barH = 9;
  const barGap = 3;
  const rowGap = 12;
  const padTop = cap != null ? 24 : 10;
  const padBot = 6;
  const rowH = k * barH + (k - 1) * barGap + rowGap;
  const cssH = padTop + (tasks.length - 1) * rowH + k * barH + (k - 1) * barGap + padBot;
  const { ctx, cssW } = fit(canvas, host, cssH);
  const ink = cssVar("--ink", "#172027");
  const muted = cssVar("--muted", "#5c636e");
  const bad = cssVar("--unresolved", "#A13D3D");
  const labelW = Math.min(200, Math.max(90, cssW * 0.36));
  const valueW = 58;
  const plotX = labelW + 10;
  const plotW = Math.max(30, cssW - plotX - valueW);
  const max = Math.max(cap || 0, ...series.flatMap((s) => s.values.filter(present)), 1e-9);
  ctx.font = "12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  tasks.forEach((task, i) => {
    const y0 = padTop + i * rowH;
    const yMid = y0 + (k * barH + (k - 1) * barGap) / 2;
    ctx.fillStyle = muted;
    ctx.textAlign = "right";
    ctx.fillText(ellipsize(ctx, task, labelW - 4), labelW, yMid);
    series.forEach((s, j) => {
      const v = s.values[i];
      if (!present(v)) return;
      const y = y0 + j * (barH + barGap);
      const w = Math.max(2, (v / max) * plotW);
      ctx.fillStyle = colors[j];
      ctx.fillRect(plotX, y, w, barH);
      ctx.fillStyle = ink;
      ctx.textAlign = "left";
      ctx.fillText(format(v), plotX + w + 5, y + barH / 2);
    });
  });
  if (cap != null) {
    const x = plotX + (cap / max) * plotW;
    ctx.strokeStyle = bad;
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(x, 2);
    ctx.lineTo(x, cssH - 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = bad;
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(`cap ${fmtInt(cap)} s`, x - 5, 10);
  }
  host.append(valueTable(tasks, series, format, "Task"));
  return canvas;
}

// Use the Field ledger palette for meaningful lines; never introduce a new hue.
// The smoke registry keeps the full line-chart prefixes so palette changes stay covered.
const LINE_COLORS = ["--ink", "--resolved", "--caveat", "--unresolved", "--timeout"];

/** Round a value up to a "nice" axis maximum (1 / 2 / 2.5 / 5 × 10^k). */
function niceCeil(v) {
  if (!(v > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  const n = v / mag;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * mag;
}

/** Context-depth line chart with exact per-depth values in the DOM. */
export function lineChart(host, { ariaLabel, xs, series, format = (v) => String(v), rowLabel = "Depth" }) {
  if (!xs?.length || !series?.length) return null;
  if (!series.some((s) => (s.values || []).some(present)))
    return missingNote(host, xs, series, format, rowLabel);
  const colors = series.map((_, j) => cssVar(LINE_COLORS[j % LINE_COLORS.length], "#172027"));
  host.append(legend(series, colors));
  const canvas = node("canvas", { role: "img", "aria-label": ariaLabel });
  host.append(canvas);
  const padTop = 12;
  const padBot = 26;
  const padL = 48;
  const padR = 16;
  const cssH = 230;
  const { ctx, cssW } = fit(canvas, host, cssH);
  const ink = cssVar("--ink", "#172027");
  const muted = cssVar("--muted", "#5c636e");
  const plotW = Math.max(30, cssW - padL - padR);
  const plotH = Math.max(30, cssH - padTop - padBot);
  const vals = series.flatMap((s) => (s.values || []).filter(present));
  const niceMax = niceCeil(Math.max(...vals, 1e-9));
  const xAt = (i) => padL + (xs.length === 1 ? plotW / 2 : (i / (xs.length - 1)) * plotW);
  const yAt = (v) => padTop + plotH - (v / niceMax) * plotH;
  ctx.font = "11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const TICKS = 4;
  for (let t = 0; t <= TICKS; t++) {
    const v = (niceMax / TICKS) * t;
    const y = yAt(v);
    ctx.strokeStyle = "rgba(128,128,128,0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(padL + plotW, y);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.textAlign = "right";
    ctx.fillText(format(v), padL - 6, y);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = muted;
  xs.forEach((x, i) => {
    ctx.fillText(ellipsize(ctx, x, plotW / xs.length - 2), xAt(i), padTop + plotH + 6);
  });
  ctx.textBaseline = "middle";
  series.forEach((s, j) => {
    const color = s.color || colors[j];
    const values = s.values || [];
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    let started = false;
    let last = null;
    values.forEach((v, i) => {
      if (!present(v)) {
        started = false;
        return;
      }
      const x = xAt(i);
      const y = yAt(v);
      if (started) ctx.lineTo(x, y);
      else {
        ctx.moveTo(x, y);
        started = true;
      }
      last = { x, y, v };
    });
    ctx.stroke();
    ctx.fillStyle = color;
    values.forEach((v, i) => {
      if (!present(v)) return;
      ctx.beginPath();
      ctx.arc(xAt(i), yAt(v), 3, 0, Math.PI * 2);
      ctx.fill();
    });
    if (last) {
      const label = format(last.v);
      const w = ctx.measureText(label).width;
      ctx.fillStyle = ink;
      ctx.textAlign = "left";
      ctx.fillText(label, Math.min(last.x + 6, padL + plotW - w), last.y - 9);
    }
  });
  host.append(valueTable(xs, series, format, rowLabel));
  return canvas;
}
