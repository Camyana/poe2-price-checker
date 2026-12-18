/**
 * The currency exchange window's price chart: a line with the area under
 * it, volume bars along the bottom and a hover readout. Drawn as SVG at the
 * width it is given (the window redraws it on resize). Same look as the
 * price overlay's Currency Exchange chart (renderer/overlay.ts).
 */
import { formatAmount } from '../../core/pricing/exchange-lookup';
import type { HistoryRange, PriceHistory } from '../../core/pricing/types';

const SVG_NS = 'http://www.w3.org/2000/svg';
const BOX = { height: 158, left: 8, right: 64, top: 10, bottom: 22, volume: 28 };

function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  return node;
}

function div(cls: string, ...children: (Node | string)[]): HTMLDivElement {
  const node = document.createElement('div');
  node.className = cls;
  node.append(...children);
  return node;
}

export function timeLabel(iso: string, range: HistoryRange, long = false): string {
  const d = new Date(iso);
  if (range === '7d') return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const hour = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return long ? `${d.toLocaleDateString(undefined, { weekday: 'short' })} ${hour}` : hour;
}

/** The chart, or a line saying why there is none. `unit` and `volumeUnit` are short names ("ex", "div"). */
export function priceChart(history: PriceHistory | null, range: HistoryRange, width: number, unit: string, volumeUnit: string): HTMLElement {
  const priced = history?.points.filter((p) => p.price !== null) ?? [];
  if (!history || priced.length === 0) {
    return div('chart-empty', range === '24h' ? 'No trades in the last 24 hours.' : 'No price history yet.');
  }
  const { height, left, right, top, bottom, volume } = BOX;
  const points = history.points;
  const prices = priced.map((p) => p.price!);
  const dataLo = Math.min(...prices);
  const dataHi = Math.max(...prices);
  const pad = dataHi === dataLo ? Math.max(dataHi * 0.05, 1e-4) : (dataHi - dataLo) * 0.12;
  const lo = Math.max(0, dataLo - pad);
  const hi = dataHi + pad;
  const plotBottom = height - bottom;
  const x = (i: number) => left + (points.length === 1 ? (width - left - right) / 2 : (i / (points.length - 1)) * (width - left - right));
  const y = (price: number) => top + (1 - (price - lo) / (hi - lo)) * (plotBottom - top);
  const maxVolume = Math.max(...points.map((p) => p.volume), 0);

  const chart = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, width, height });
  for (const value of dataHi === dataLo ? [dataHi] : [dataHi, dataLo]) {
    chart.append(svg('line', { class: 'grid', x1: left, x2: width - right, y1: y(value), y2: y(value) }));
    const label = svg('text', { class: 'axis', x: width - right + 8, y: y(value) + 4 });
    label.textContent = `${formatAmount(value)} ${unit}`;
    chart.append(label);
  }
  if (maxVolume > 0) {
    const barWidth = Math.min(14, Math.max(2, ((width - left - right) / Math.max(points.length, 1)) * 0.6));
    points.forEach((p, i) => {
      if (!p.volume) return;
      const h = Math.max(1, (p.volume / maxVolume) * volume);
      const bx = Math.min(Math.max(x(i) - barWidth / 2, left), width - right - barWidth);
      chart.append(svg('rect', { class: 'volume', x: bx, y: plotBottom - h, width: barWidth, height: h, rx: 1 }));
    });
  }
  // The price line, broken where nothing traded, with the area under it.
  const runs: { i: number; price: number }[][] = [];
  let run: { i: number; price: number }[] = [];
  points.forEach((p, i) => {
    if (p.price === null) {
      if (run.length) runs.push(run);
      run = [];
    } else run.push({ i, price: p.price });
  });
  if (run.length) runs.push(run);
  for (const r of runs) {
    const line = r.map((p, k) => `${k ? 'L' : 'M'}${x(p.i).toFixed(1)},${y(p.price).toFixed(1)}`).join(' ');
    if (r.length > 1) {
      const last = r[r.length - 1]!;
      chart.append(svg('path', { class: 'area', d: `${line} L${x(last.i).toFixed(1)},${plotBottom} L${x(r[0]!.i).toFixed(1)},${plotBottom} Z` }));
      chart.append(svg('path', { class: 'price-line', d: line }));
    } else chart.append(svg('circle', { class: 'price-dot', cx: x(r[0]!.i), cy: y(r[0]!.price), r: 3 }));
  }
  const labelAt = (i: number, anchor: string) => {
    const t = svg('text', { class: 'axis', x: x(i), y: height - 7, 'text-anchor': anchor });
    t.textContent = timeLabel(points[i]!.at, range);
    chart.append(t);
  };
  labelAt(0, points.length === 1 ? 'middle' : 'start');
  if (points.length > 2) labelAt(Math.floor((points.length - 1) / 2), 'middle');
  if (points.length > 1) labelAt(points.length - 1, 'end');

  // Hover: a guide and a readout for the nearest point; the latest by default.
  const guide = svg('line', { class: 'guide', x1: 0, x2: 0, y1: top, y2: plotBottom });
  const marker = svg('circle', { class: 'marker', r: 4, cx: -10, cy: -10 });
  chart.append(guide, marker);
  const readout = div('chart-readout');
  const select = (i: number) => {
    const p = points[i]!;
    guide.setAttribute('x1', String(x(i)));
    guide.setAttribute('x2', String(x(i)));
    if (p.price !== null) {
      marker.setAttribute('cx', String(x(i)));
      marker.setAttribute('cy', String(y(p.price)));
    } else marker.setAttribute('cx', '-10');
    const when = document.createElement('span');
    when.className = 'when';
    when.textContent = timeLabel(p.at, range, true);
    const price = p.price === null ? 'no trades' : `${formatAmount(p.price)} ${unit}`;
    const traded = p.volume ? ` · ${formatAmount(p.volume)} ${volumeUnit} traded` : '';
    readout.replaceChildren(when, ` ${price}${traded}`);
  };
  const latest = points.length - 1 - [...points].reverse().findIndex((p) => p.price !== null);
  chart.addEventListener('mousemove', (e) => {
    const box = chart.getBoundingClientRect();
    const vx = ((e.clientX - box.left) / box.width) * width;
    let best = 0;
    for (let i = 1; i < points.length; i++) if (Math.abs(x(i) - vx) < Math.abs(x(best) - vx)) best = i;
    select(best);
  });
  chart.addEventListener('mouseleave', () => select(latest));
  select(latest);

  const note = range === '7d' && points.length < 7 ? `Only ${points.length} day${points.length === 1 ? '' : 's'} of trading so far this league.` : '';
  const source = document.createElement('span');
  source.className = 'source';
  source.textContent = `via ${history.source}`;
  return div('chart-wrap', chart, readout, div('chart-foot', note, source));
}

/** A 7 day sparkline from percent changes (null: no trades that day). Green when it ended up, red when down. */
export function sparkline(trend: (number | null)[] | undefined, width = 60, height = 22): SVGElement | null {
  const values = (trend ?? []).filter((v): v is number => v !== null);
  if (values.length < 2 || !trend) return null;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const span = hi - lo || 1;
  const x = (i: number) => 1 + (i / (trend.length - 1)) * (width - 2);
  const y = (v: number) => 2 + (1 - (v - lo) / span) * (height - 4);
  let d = '';
  let pen = false;
  trend.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    pen = true;
  });
  const last = values[values.length - 1]!;
  const out = svg('svg', { class: `spark ${last >= 0 ? 'up' : 'down'}`, viewBox: `0 0 ${width} ${height}`, width, height, 'aria-hidden': 'true' });
  out.append(svg('path', { d: d.trim() }));
  return out;
}
