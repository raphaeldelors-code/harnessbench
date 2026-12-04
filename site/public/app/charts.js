// charts.js — the house visual language (§5.5) in one place, over the vendored Chart.js UMD:
// colours read from the CSS theme (so light and dark both work), p10–p90 drawn as candlesticks.
// A candlestick is a transparent floating-bar dataset — Chart.js owns the axis and the tooltip —
// with the body and the median tick painted by a plugin, so the tick is always wider than the
// body and can never hide inside it. Views import from here; nothing else touches Chart directly.

/** canvas element -> its live Chart instance, so a re-render destroys the prior chart. */
const live = new WeakMap();

const cssColor = (name, fallback) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Linear-interpolation quantile of an ascending-sorted array; null when it is empty. */
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const at = (sorted.length - 1) * p;
  const lo = Math.floor(at);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (at - lo);
}

/**
 * p10–p90 candlesticks on `el`, a canvas already in the DOM with a laid-out parent box.
 * `rows`: [{label, lo, med, hi}], sorted descending by median (house style). `unit` names the
 * axis ("minutes per instance"). Returns the chart, or null when Chart.js is unavailable or
 * there is nothing to draw.
 */
export function candles(el, rows, unit) {
  if (typeof Chart === "undefined" || !rows.length) return null;
  if (live.has(el)) live.get(el).destroy();
  const accent = cssColor("--accent", "#0f6b66");
  const tick = cssColor("--on-accent", "#ffffff");
  const ink3 = cssColor("--ink-3", "#7a848f");
  const line = cssColor("--line", "#dbe0e5");
  const candle = {
    id: "candles",
    afterDatasetsDraw(chart) {
      const g = chart.ctx;
      const xs = chart.scales.x;
      const ys = chart.scales.y;
      rows.forEach((row, i) => {
        const xc = xs.getPixelForValue(i);
        const y1 = ys.getPixelForValue(row.lo);
        const y2 = ys.getPixelForValue(row.hi);
        const ym = ys.getPixelForValue(row.med);
        g.save();
        g.fillStyle = accent;
        g.beginPath();
        g.roundRect(xc - 7, Math.min(y1, y2), 14, Math.max(2, Math.abs(y2 - y1)), 4);
        g.fill();
        g.strokeStyle = tick;
        g.lineWidth = 2.5;
        g.lineCap = "round";
        g.beginPath();
        g.moveTo(xc - 11, ym);
        g.lineTo(xc + 11, ym);
        g.stroke();
        g.restore();
      });
    },
  };
  const chart = new Chart(el, {
    data: {
      labels: rows.map((row) => row.label),
      datasets: [
        {
          type: "bar",
          label: "p10–p90",
          data: rows.map((row) => [row.lo, row.hi]),
          backgroundColor: "rgba(0,0,0,0)",
          borderWidth: 0,
          maxBarThickness: 26,
        },
      ],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: "index", intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          displayColors: false,
          callbacks: {
            label: (c) => {
              const row = rows[c.dataIndex];
              return `p10 ${row.lo.toFixed(1)} · median ${row.med.toFixed(1)} · p90 ${row.hi.toFixed(1)} ${unit || ""}`;
            },
          },
        },
      },
      scales: {
        x: {
          ticks: { color: ink3, autoSkip: false, maxRotation: 40, minRotation: 0 },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          ticks: { color: ink3 },
          grid: { color: line },
          title: { display: Boolean(unit), text: unit || "", color: ink3 },
        },
      },
    },
    plugins: [candle],
  });
  live.set(el, chart);
  return chart;
}
