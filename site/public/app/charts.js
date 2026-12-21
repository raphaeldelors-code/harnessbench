// charts.js — minimal canvas helpers: a horizontal bar chart with direct labels and a
// grouped wall-time chart (one row per task, one bar per system) with an optional
// timeout-cap marker. No dependencies, no chartjunk (no gridlines, gradients, 3D):
// bars, direct labels, the status vocabulary colors. Every canvas gets an aria-label
// starting with its registered prefix — tools/smoke.py gates on those prefixes.

import { node, fmtInt } from "./ui.js";

const cssVar = (name, fallback) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Size a canvas to its host width at devicePixelRatio; returns the scaled 2d context. */
function fit(canvas, host, cssH) {
  const dpr = window.devicePixelRatio || 1;
  const cssW = Math.max(200, host.clientWidth || 320);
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

/**
 * Horizontal bar chart with direct labels.
 * rows: [{label, value, color?, title?}] — drawn top to bottom; the value is printed
 * at the end of its bar (the number is never read off a pixel, DESIGN_RULES #9).
 */
export function barChart(host, { ariaLabel, rows, format = (v) => String(Math.round(v * 100) / 100) }) {
  if (!rows || !rows.length) return null;
  const canvas = node("canvas", { role: "img", "aria-label": ariaLabel });
  host.append(canvas);
  const rowH = 26;
  const padY = 10;
  const cssH = padY * 2 + rows.length * rowH;
  const { ctx, cssW } = fit(canvas, host, cssH);
  const ink = cssVar("--ink", "#1a1d21");
  const muted = cssVar("--muted", "#5c636e");
  const accent = cssVar("--accent", "#2456a6");
  const labelW = Math.min(170, Math.max(80, cssW * 0.34));
  const valueW = 64;
  const plotX = labelW + 10;
  const plotW = Math.max(30, cssW - plotX - valueW);
  const max = Math.max(...rows.map((r) => r.value || 0), 1e-9);
  ctx.font = "12px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  rows.forEach((r, i) => {
    const y = padY + i * rowH + rowH / 2;
    ctx.fillStyle = muted;
    ctx.textAlign = "right";
    ctx.fillText(ellipsize(ctx, r.label, labelW - 4), labelW, y);
    const w = Math.max(2, ((r.value || 0) / max) * plotW);
    ctx.fillStyle = r.color || accent;
    ctx.fillRect(plotX, y - 8, w, 16);
    ctx.fillStyle = ink;
    ctx.textAlign = "left";
    ctx.fillText(format(r.value || 0), plotX + w + 6, y);
  });
  return canvas;
}

/**
 * Grouped wall-time bars: one row per task, one bar per system, drawn top to bottom;
 * the seconds are printed at each bar's end (never read off a pixel). When cap is
 * given, a dashed line marks the per-instance timeout and the scale includes it, so a
 * bar reaching the line is visibly a cap hit. The aria-label must start with
 * "Wall time per task" — tools/smoke.py's CANVASES registry gates on that prefix.
 */
export function wallChart(host, { ariaLabel, tasks, series, cap = null, format = (v) => `${fmtInt(v)} s` }) {
  if (!tasks || !tasks.length || !series || !series.length) return null;
  // Colors are assigned here, not carried on the series: 0 = accent, 1 = teal (the
  // fallback when tokens.css has no --accent-2), further series reuse the accent.
  const colors = series.map((_, j) => (j === 1 ? cssVar("--accent-2", "#0e7490") : cssVar("--accent", "#2456a6")));
  // DOM legend under the canvas: a color key for the series (the aria-label already
  // names them, so the legend is hidden from assistive tech)
  host.append(
    node("div", { className: "chart-legend", "aria-hidden": "true" }, [
      ...series.map((s, j) =>
        node("span", { className: "chart-leg" }, [
          node("i", { className: "sw", style: `background: ${colors[j]}` }),
          node("span", { text: s.label }),
        ]),
      ),
    ]),
  );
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
  const ink = cssVar("--ink", "#1a1d21");
  const muted = cssVar("--muted", "#5c636e");
  const bad = cssVar("--bad", "#b42318");
  const labelW = Math.min(200, Math.max(90, cssW * 0.36));
  const valueW = 58;
  const plotX = labelW + 10;
  const plotW = Math.max(30, cssW - plotX - valueW);
  const max = Math.max(cap || 0, ...series.flatMap((s) => s.values.filter((v) => v != null)), 1e-9);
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
      if (v == null) return;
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
  return canvas;
}

// Distinct line colors by series order; the first two track the site accents.
const LINE_COLORS = ["#2563eb", "#0d9488", "#d97706", "#7c3aed", "#db2777", "#16a34a"];

/** Round a value up to a "nice" axis maximum (1 / 2 / 2.5 / 5 × 10^k). */
function niceCeil(v) {
  if (!(v > 0)) return 1;
  const mag = 10 ** Math.floor(Math.log10(v));
  const n = v / mag;
  const nice = n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10;
  return nice * mag;
}

/**
 * Line chart for context-depth curves: one polyline per series (model), a categorical
 * x (depth buckets) and a numeric y (a rate). Each series' last point is printed in
 * its color — numbers are never read off a pixel (DESIGN_RULES #9) — and a DOM legend
 * under the canvas names every series, so the model slugs are real text, not canvas.
 * Null values break the line. The aria-label must start with its registered prefix;
 * tools/smoke.py's CANVASES registry gates on those.
 */
export function lineChart(host, { ariaLabel, xs, series, format = (v) => String(Math.round(v)) }) {
  if (!xs || !xs.length || !series || !series.length) return null;
  const colors = series.map((_, j) => LINE_COLORS[j % LINE_COLORS.length]);
  host.append(
    node("div", { className: "chart-legend", "aria-hidden": "true" }, [
      ...series.map((s, j) =>
        node("span", { className: "chart-leg" }, [
          node("i", { className: "sw", style: `background: ${colors[j]}` }),
          node("span", { text: s.label }),
        ]),
      ),
    ]),
  );
  const canvas = node("canvas", { role: "img", "aria-label": ariaLabel });
  host.append(canvas);
  const padTop = 12;
  const padBot = 26;
  const padL = 48;
  const padR = 16;
  const cssH = 230;
  const { ctx, cssW } = fit(canvas, host, cssH);
  const ink = cssVar("--ink", "#1a1d21");
  const muted = cssVar("--muted", "#5c636e");
  const plotW = Math.max(30, cssW - padL - padR);
  const plotH = Math.max(30, cssH - padTop - padBot);
  const vals = series.flatMap((s) => (s.values || []).filter((v) => v != null));
  const niceMax = niceCeil(Math.max(...vals, 1e-9));
  const xAt = (i) => padL + (xs.length === 1 ? plotW / 2 : (i / (xs.length - 1)) * plotW);
  const yAt = (v) => padTop + plotH - (v / niceMax) * plotH;
  ctx.font = "11px system-ui, sans-serif";
  // y gridlines + tick labels
  const TICKS = 4;
  ctx.textBaseline = "middle";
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
  // x tick labels (depths)
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  ctx.fillStyle = muted;
  xs.forEach((x, i) => {
    ctx.fillText(ellipsize(ctx, x, plotW / xs.length - 2), xAt(i), padTop + plotH + 6);
  });
  // polylines + points + last-point value labels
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
      if (v == null) {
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
      if (v == null) return;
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
  return canvas;
}
