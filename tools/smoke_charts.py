"""Shared JavaScript-compatible formatters and canvas value-table readers."""

from __future__ import annotations

import math

NOT_RECORDED = "Not recorded"


def js_number(value) -> str:
    """The small Number-to-String cases used by site.json measurements."""
    if isinstance(value, int) and not isinstance(value, bool):
        return str(value)
    number = float(value)
    if math.isfinite(number) and number.is_integer():
        return str(int(number))
    return repr(number).replace("e-0", "e-").replace("e+0", "e+")


def js_fixed(value, digits: int = 1) -> str:
    """Round a binary float like Number.prototype.toFixed, including signed zero."""
    negative = value < 0
    numerator, denominator = abs(float(value)).as_integer_ratio()
    scale = 10**digits
    rounded, remainder = divmod(numerator * scale, denominator)
    if remainder * 2 >= denominator:
        rounded += 1
    sign = "-" if negative else ""
    whole, fraction = divmod(abs(rounded), scale)
    return f"{sign}{whole}.{fraction:0{digits}d}" if digits else f"{sign}{whole}"


def fmt_int(value) -> str:
    """Mirror fmtInt: Math.round followed by en-US grouping."""
    return f"{math.floor(float(value) + 0.5):,}"


def fmt_wall(value) -> str:
    if value is None:
        return NOT_RECORDED
    if value >= 3600:
        return f"{js_fixed(value / 3600)} h"
    if value >= 60:
        return f"{js_fixed(value / 60)} min"
    return f"{fmt_int(value)} s"


def fmt_rate(value) -> str:
    """Mirror the retained throughput charts' numeric formatter."""
    if abs(value) >= 1000:
        return str(math.floor(value + 0.5))
    return js_number(math.floor(value * 10 + 0.5) / 10)


def fmt_resolved(x, n) -> str:
    """Mirror fmtResolved, including its one-decimal and trailing-.0 rules."""
    if x is None or n is None or not n:
        return NOT_RECORDED
    percent = js_fixed(100 * x / n)
    if percent.endswith(".0"):
        percent = percent[:-2]
    return f"{js_number(x)}/{js_number(n)} = {percent}%"


def format_chart_value(aria: str, raw: float) -> str | None:
    """Return the exact visible formatter for a registered chart, if known."""
    if aria.startswith("Wall time per task"):
        return f"{fmt_int(raw)} s"
    if aria.startswith("Wall time per instance"):
        return fmt_wall(raw)
    if aria.startswith(("Prefill speed vs. context depth", "Decode speed vs. context depth")):
        return fmt_rate(raw)
    return None


def chart_table(canvas):
    """Read the canvas's immediate value-table sibling, if it has one."""
    return canvas.evaluate(
        """c => {
            const t = c.nextElementSibling;
            if (!t || !t.matches('div.table-wrap.chart-values[data-chart-values="true"]')) return null;
            const head = [...t.querySelectorAll('thead th')].map(th => th.textContent);
            const rows = [...t.querySelectorAll('tbody tr')].map(tr =>
                [...tr.cells].map(td => ({
                    value: td.getAttribute('data-value'), text: td.textContent,
                    label: td.getAttribute('data-label'),
                })),
            );
            return {head, rows};
        }"""
    )
