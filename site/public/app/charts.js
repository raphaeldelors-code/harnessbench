// charts.js — minimal canvas helpers: a horizontal bar chart with direct labels and a
// trend sparkline. No dependencies, no chartjunk (no gridlines, gradients, 3D, legends):
// bars, direct labels, the status vocabulary colors. Every canvas gets an aria-label
// starting with its registered prefix — tools/smoke.py gates on those prefixes.

import { node } from "./ui.js";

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
 * Sparkline: resolved% (0..1 values) over time for one system, oldest first.
 * Direct-labels the first and last point; the exact numbers live in the table above.
 */
export function sparkline(host, { ariaLabel, values, format = (v) => `${Math.round(v * 100)}%` }) {
  if (!values || values.length === 0) return null;
  const canvas = node("canvas", { role: "img", "aria-label": ariaLabel });
  host.append(canvas);
  const cssH = 56;
  const { ctx, cssW } = fit(canvas, host, cssH);
  const accent = cssVar("--accent", "#2456a6");
  const ink = cssVar("--ink", "#1a1d21");
  const muted = cssVar("--muted", "#5c636e");
  ctx.font = "11px system-ui, sans-serif";
  ctx.textBaseline = "middle";
  const padX = 8;
  const padY = 12;
  const lo = Math.min(...values, 0);
  const hi = Math.max(...values, 1);
  const px = (i) => padX + (i * (cssW - padX * 2)) / Math.max(1, values.length - 1);
  const py = (v) => cssH - padY - ((v - lo) / Math.max(1e-9, hi - lo)) * (cssH - padY * 2);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  values.forEach((v, i) => (i ? ctx.lineTo(px(i), py(v)) : ctx.moveTo(px(i), py(v))));
  ctx.stroke();
  const last = values.length - 1;
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(px(last), py(values[last]), 3.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = muted;
  ctx.textAlign = "left";
  ctx.fillText(format(values[0]), px(0), padY / 2);
  ctx.textAlign = "right";
  ctx.fillStyle = ink;
  ctx.fillText(format(values[last]), cssW - 2, padY / 2);
  return canvas;
}
