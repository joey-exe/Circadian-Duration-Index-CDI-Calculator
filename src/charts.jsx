import { useEffect, useRef } from 'react';

const NS = 'http://www.w3.org/2000/svg';

function el(name, attrs, text) {
  const n = document.createElementNS(NS, name);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
  if (text != null) n.textContent = text;
  return n;
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

export function ActivityBars({ hourly, onsetLabel }) {
  const ref = useRef(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    svg.replaceChildren();
    const data = hourly || [];
    const W = 1000;
    const H = 330;
    const L = 64;
    const R = 20;
    const T = 26;
    const B = 52;
    const pw = W - L - R;
    const ph = H - T - B;
    const maxY = Math.max(80, ...data.map((d) => d.activity), 1);
    const niceMax = Math.ceil(maxY / 20) * 20 || 80;
    const y = (v) => T + ph - (v / niceMax) * ph;
    for (let v = 0; v <= niceMax; v += niceMax / 4) {
      svg.appendChild(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: cssVar('--grid'), 'stroke-width': 1 }));
      svg.appendChild(el('text', { x: L - 10, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: cssVar('--ink-muted') }, String(Math.round(v))));
    }
    svg.appendChild(el('line', { x1: L, x2: W - R, y1: T + ph, y2: T + ph, stroke: cssVar('--border-strong'), 'stroke-width': 1 }));
    const n = Math.max(data.length, 1);
    const slot = pw / n;
    const bw = slot * 0.66;
    data.forEach((d, i) => {
      const x = L + i * slot + (slot - bw) / 2;
      const top = y(d.activity);
      svg.appendChild(el('rect', {
        x,
        y: top,
        width: bw,
        height: Math.max(0, T + ph - top),
        fill: d.inCDIWindow ? cssVar('--accent') : cssVar('--bar-out'),
        stroke: d.inCDIWindow ? cssVar('--accent') : cssVar('--bar-out-stroke'),
        'stroke-width': 1,
      }));
      if (n <= 24 || i % Math.ceil(n / 24) === 0) {
        svg.appendChild(el('text', {
          x: x + bw / 2,
          y: H - B + 18,
          'text-anchor': 'middle',
          'font-size': 11.5,
          fill: cssVar('--ink-muted'),
        }, String(d.hour).padStart(2, '0')));
      }
    });
    const onsetBin = data.findIndex((d) => d.inCDIWindow);
    if (onsetBin >= 0 && onsetLabel) {
      const ox = L + onsetBin * slot;
      svg.appendChild(el('line', {
        x1: ox, x2: ox, y1: T - 8, y2: T + ph, stroke: cssVar('--ink'), 'stroke-width': 1, 'stroke-dasharray': '3 3',
      }));
      svg.appendChild(el('text', { x: ox + 6, y: T - 10, 'font-size': 11.5, fill: cssVar('--ink') }, `Onset ${onsetLabel}`));
    }
    svg.appendChild(el('text', {
      x: L + pw / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 12.5, fill: cssVar('--ink'), class: 'sans',
    }, 'Hour of day'));
    svg.appendChild(el('text', {
      x: 16, y: T + ph / 2, 'text-anchor': 'middle', 'font-size': 12.5, fill: cssVar('--ink'), class: 'sans',
      transform: `rotate(-90 16 ${T + ph / 2})`,
    }, 'Activity (counts)'));
  }, [hourly, onsetLabel]);
  return <svg ref={ref} viewBox="0 0 1000 330" role="img" aria-label="Hourly activity profile" />;
}

export function CumulativeChart({ hourly }) {
  const ref = useRef(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    svg.replaceChildren();
    const data = hourly || [];
    const W = 1000;
    const H = 310;
    const L = 64;
    const R = 20;
    const T = 22;
    const B = 52;
    const pw = W - L - R;
    const ph = H - T - B;
    const last = Math.max(data.length - 1, 1);
    const x = (i) => L + (i / last) * pw;
    const y = (v) => T + ph - (v / 100) * ph;
    for (let v = 0; v <= 100; v += 20) {
      svg.appendChild(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: cssVar('--grid'), 'stroke-width': 1 }));
      svg.appendChild(el('text', { x: L - 10, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 12, fill: cssVar('--ink-muted') }, String(v)));
    }
    const step = data.length > 24 ? 4 : 2;
    data.forEach((d, i) => {
      if (i % step === 0) {
        svg.appendChild(el('text', { x: x(i), y: H - B + 18, 'text-anchor': 'middle', 'font-size': 11.5, fill: cssVar('--ink-muted') }, String(d.hour)));
      }
    });
    svg.appendChild(el('line', { x1: L, x2: W - R, y1: T + ph, y2: T + ph, stroke: cssVar('--border-strong'), 'stroke-width': 1 }));
    if (data.length) {
      let d = `M${x(0)} ${y(0)}`;
      data.forEach((p, i) => {
        d += ` L${x(i)} ${y(p.cumulativePercent)}`;
      });
      svg.appendChild(el('path', { d: `${d} L${x(last)} ${y(0)} Z`, fill: cssVar('--accent'), opacity: 0.1 }));
      svg.appendChild(el('path', { d, fill: 'none', stroke: cssVar('--accent'), 'stroke-width': 2.2, 'stroke-linejoin': 'round' }));
      data.forEach((p, i) => {
        svg.appendChild(el('circle', {
          cx: x(i), cy: y(p.cumulativePercent), r: 3, fill: cssVar('--panel'), stroke: cssVar('--accent'), 'stroke-width': 1.8,
        }));
      });
    }
    svg.appendChild(el('line', {
      x1: L, x2: W - R, y1: y(95), y2: y(95), stroke: cssVar('--bad-fg'), 'stroke-width': 1.6, 'stroke-dasharray': '7 5',
    }));
    svg.appendChild(el('rect', { x: L + 8, y: y(95) - 22, width: 118, height: 18, fill: cssVar('--bad-bg'), stroke: cssVar('--bad-fg'), 'stroke-width': 1 }));
    svg.appendChild(el('text', {
      x: L + 67, y: y(95) - 9, 'text-anchor': 'middle', 'font-size': 11.5, 'font-weight': 600, fill: cssVar('--bad-fg'),
    }, '95% threshold'));
    svg.appendChild(el('text', {
      x: L + pw / 2, y: H - 8, 'text-anchor': 'middle', 'font-size': 12.5, fill: cssVar('--ink'), class: 'sans',
    }, 'Time bin (hour)'));
    svg.appendChild(el('text', {
      x: 16, y: T + ph / 2, 'text-anchor': 'middle', 'font-size': 12.5, fill: cssVar('--ink'), class: 'sans',
      transform: `rotate(-90 16 ${T + ph / 2})`,
    }, 'Cumulative %'));
  }, [hourly]);
  return <svg ref={ref} viewBox="0 0 1000 310" role="img" aria-label="Cumulative activity curve" />;
}

export function LongitudinalChart({ daily, strong, moderate }) {
  const ref = useRef(null);
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    svg.replaceChildren();
    const pts = (daily || []).map((d) => d.cdi).filter((v) => v != null);
    const n = Math.max(pts.length, 2);
    const W = 520;
    const H = 230;
    const L = 52;
    const R = 22;
    const T = 16;
    const B = 44;
    const pw = W - L - R;
    const ph = H - T - B;
    const x = (d) => L + ((d - 1) / Math.max(n - 1, 1)) * pw;
    const y = (v) => T + ph - v * ph;
    for (let v = 0; v <= 1.0001; v += 0.25) {
      svg.appendChild(el('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: cssVar('--grid'), 'stroke-width': 1 }));
      svg.appendChild(el('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', 'font-size': 11, fill: cssVar('--ink-muted') }, v.toFixed(2)));
    }
    for (let d = 1; d <= n; d += 1) {
      svg.appendChild(el('text', { x: x(d), y: H - B + 18, 'text-anchor': 'middle', 'font-size': 11.5, fill: cssVar('--ink-muted') }, `Day ${d}`));
    }
    svg.appendChild(el('line', { x1: L, x2: W - R, y1: T + ph, y2: T + ph, stroke: cssVar('--border-strong'), 'stroke-width': 1 }));
    [strong, moderate].forEach((v) => {
      if (v == null) return;
      svg.appendChild(el('line', {
        x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: cssVar('--border-strong'), 'stroke-width': 1, 'stroke-dasharray': '2 4', opacity: 0.7,
      }));
    });
    if (pts.length) {
      const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1)} ${y(v)}`).join(' ');
      svg.appendChild(el('path', { d, fill: 'none', stroke: cssVar('--accent'), 'stroke-width': 2.2 }));
      pts.forEach((v, i) => {
        svg.appendChild(el('circle', {
          cx: x(i + 1), cy: y(v), r: 4.5, fill: cssVar('--accent'), stroke: cssVar('--panel'), 'stroke-width': 1.5,
        }));
        svg.appendChild(el('text', {
          x: x(i + 1) + (i === 0 ? 12 : 0),
          y: y(v) - 12,
          'text-anchor': i === 0 ? 'start' : 'middle',
          'font-size': 11.5,
          'font-weight': 600,
          fill: cssVar('--ink'),
        }, Number(v).toFixed(3)));
      });
    }
    svg.appendChild(el('text', {
      x: 14, y: T + ph / 2, 'text-anchor': 'middle', 'font-size': 12, fill: cssVar('--ink'), class: 'sans',
      transform: `rotate(-90 14 ${T + ph / 2})`,
    }, 'Daily CDI'));
  }, [daily, strong, moderate]);
  return (
    <svg ref={ref} viewBox="0 0 520 230" role="img" aria-label="Daily CDI trend" style={{ display: 'block', width: '100%', height: 'auto', marginTop: 4 }} />
  );
}
