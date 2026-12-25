import { useEffect, useRef, useState } from 'react';

const NS = 'http://www.w3.org/2000/svg';
const EMPTY_HOURLY = [];

function el(name, attrs, text) {
  const n = document.createElementNS(NS, name);
  Object.entries(attrs).forEach(([k, v]) => n.setAttribute(k, String(v)));
  if (text != null) n.textContent = text;
  return n;
}

function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function useThemeToken() {
  const [token, setToken] = useState(
    () => (typeof document === 'undefined' ? 'daylight' : document.documentElement.getAttribute('data-theme') || 'daylight'),
  );
  useEffect(() => {
    const root = document.documentElement;
    const sync = () => setToken(root.getAttribute('data-theme') || 'daylight');
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['data-theme'] });
    sync();
    return () => obs.disconnect();
  }, []);
  return token;
}

function fmtCount(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

function fmtPct(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '—';
  return `${n.toFixed(1)}%`;
}

function hourLabel(hour) {
  return `${String(Number(hour) || 0).padStart(2, '0')}:00`;
}

function onsetIndex(data, onsetLabel) {
  if (onsetLabel) {
    const hour = Number.parseInt(String(onsetLabel).split(':')[0], 10);
    if (Number.isFinite(hour)) {
      const match = data.findIndex((d) => Number(d.hour) === hour);
      if (match >= 0) return match;
    }
  }
  return data.findIndex((d) => d.inCDIWindow);
}

function svgLocalPoint(svg, event) {
  const ctm = typeof svg.getScreenCTM === 'function' ? svg.getScreenCTM() : null;
  if (ctm && typeof svg.createSVGPoint === 'function') {
    const pt = svg.createSVGPoint();
    pt.x = event.clientX;
    pt.y = event.clientY;
    const loc = pt.matrixTransform(ctm.inverse());
    return { x: loc.x, y: loc.y };
  }
  const rect = svg.getBoundingClientRect();
  const vb = svg.viewBox?.baseVal;
  const vw = vb && vb.width ? vb.width : Number(svg.getAttribute('viewBox')?.split(/\s+/)[2]) || 1000;
  const vh = vb && vb.height ? vb.height : Number(svg.getAttribute('viewBox')?.split(/\s+/)[3]) || 330;
  return {
    x: ((event.clientX - rect.left) / (rect.width || 1)) * vw,
    y: ((event.clientY - rect.top) / (rect.height || 1)) * vh,
  };
}

function tooltipStyle(pos) {
  if (!pos) return undefined;
  const tx = pos.flipX ? '-100%' : '0';
  const ty = pos.flipY ? '8px' : 'calc(-100% - 8px)';
  return {
    left: pos.x,
    top: pos.y,
    transform: `translate(${tx}, ${ty})`,
  };
}

function placeTooltip(wrap, clientX, clientY) {
  const r = wrap.getBoundingClientRect();
  const x = clientX - r.left;
  const y = clientY - r.top;
  return {
    x: Math.min(Math.max(x, 10), Math.max(10, r.width - 10)),
    y: Math.min(Math.max(y, 10), Math.max(10, r.height - 10)),
    flipX: x > r.width * 0.58,
    flipY: y < 96,
  };
}

function ChartTooltip({ id, pos, children }) {
  if (!pos) return null;
  return (
    <div
      id={id}
      className="chart-tooltip"
      role="tooltip"
      style={tooltipStyle(pos)}
    >
      {children}
    </div>
  );
}

export function ActivityBars({ hourly, onsetLabel }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [hover, setHover] = useState(null);
  const theme = useThemeToken();
  const data = hourly || EMPTY_HOURLY;
  const hoverIdx = hover?.index ?? -1;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.replaceChildren();
    svg.setAttribute('data-theme', theme);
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
    const onsetBin = onsetIndex(data, onsetLabel);
    if (hoverIdx >= 0 && hoverIdx < data.length) {
      svg.appendChild(el('rect', {
        x: L + hoverIdx * slot,
        y: T,
        width: slot,
        height: ph,
        fill: 'var(--accent)',
        opacity: 0.1,
        'pointer-events': 'none',
      }));
    }
    data.forEach((d, i) => {
      const x = L + i * slot + (slot - bw) / 2;
      const top = y(d.activity);
      const active = i === hoverIdx;
      svg.appendChild(el('rect', {
        x,
        y: top,
        width: bw,
        height: Math.max(0, T + ph - top),
        fill: d.inCDIWindow ? 'var(--bar-in)' : 'var(--bar-out)',
        stroke: active ? 'var(--accent)' : (d.inCDIWindow ? 'var(--bar-in-stroke)' : 'var(--bar-out-stroke)'),
        'stroke-width': active ? 2 : 1,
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
  }, [data, onsetLabel, hoverIdx, theme]);

  const onMove = (event) => {
    const svg = svgRef.current;
    const wrap = wrapRef.current;
    if (!svg || !wrap || !data.length) return;
    const loc = svgLocalPoint(svg, event);
    const W = 1000;
    const L = 64;
    const R = 20;
    const pw = W - L - R;
    if (loc.x < L || loc.x > W) {
      setHover(null);
      return;
    }
    const x = Math.min(Math.max(loc.x, L), W - R - 0.01);
    const index = Math.max(0, Math.min(data.length - 1, Math.floor(((x - L) / pw) * data.length)));
    setHover({ index, ...placeTooltip(wrap, event.clientX, event.clientY) });
  };

  const row = hoverIdx >= 0 ? data[hoverIdx] : null;
  const total = data.reduce((sum, d) => sum + (Number(d.activity) || 0), 0);
  const share = row && total > 0 ? (Number(row.activity) / total) * 100 : 0;
  const onsetBin = onsetIndex(data, onsetLabel);
  const isOnset = row && hoverIdx === onsetBin;

  return (
    <div
      className="chart-plot"
      ref={wrapRef}
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
    >
      <svg ref={svgRef} viewBox="0 0 1000 330" role="img" aria-label="Hourly activity profile" />
      <ChartTooltip id="activity-bar-tooltip" pos={row ? hover : null}>
        {row && (
          <>
            <div className="chart-tip-time">{hourLabel(row.hour)}</div>
            <div className="chart-tip-row"><span>Activity (avg)</span><span className="mono">{fmtCount(row.activity)}</span></div>
            <div className="chart-tip-row"><span>% of daily total</span><span className="mono">{fmtPct(share)}</span></div>
            <div className={`chart-tip-tag ${row.inCDIWindow ? 'in' : 'out'}`}>
              {row.inCDIWindow ? 'Inside 95% window' : 'Outside 95% window'}
            </div>
            {isOnset && onsetLabel && (
              <div className="chart-tip-note">Onset hour ({onsetLabel})</div>
            )}
          </>
        )}
      </ChartTooltip>
    </div>
  );
}

export function CumulativeChart({ hourly }) {
  const wrapRef = useRef(null);
  const svgRef = useRef(null);
  const [hover, setHover] = useState(null);
  const theme = useThemeToken();
  const data = hourly || EMPTY_HOURLY;
  const hoverIdx = hover?.index ?? -1;

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    svg.replaceChildren();
    svg.setAttribute('data-theme', theme);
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
      if (hoverIdx >= 0 && hoverIdx < data.length) {
        svg.appendChild(el('line', {
          x1: x(hoverIdx), x2: x(hoverIdx), y1: T, y2: T + ph,
          stroke: 'var(--accent)', 'stroke-width': 1.2, 'stroke-dasharray': '3 3', opacity: 0.85, 'pointer-events': 'none',
        }));
      }
      data.forEach((p, i) => {
        const active = i === hoverIdx;
        svg.appendChild(el('circle', {
          cx: x(i),
          cy: y(p.cumulativePercent),
          r: active ? 5.5 : 3,
          fill: active ? 'var(--accent)' : cssVar('--panel'),
          stroke: cssVar('--accent'),
          'stroke-width': active ? 2.2 : 1.8,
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
  }, [data, hoverIdx, theme]);

  const onMove = (event) => {
    const svg = svgRef.current;
    const wrap = wrapRef.current;
    if (!svg || !wrap || !data.length) return;
    const loc = svgLocalPoint(svg, event);
    const W = 1000;
    const L = 64;
    const R = 20;
    const pw = W - L - R;
    if (loc.x < L || loc.x > W) {
      setHover(null);
      return;
    }
    const last = Math.max(data.length - 1, 1);
    const x = Math.min(Math.max(loc.x, L), W - R - 0.01);
    const index = Math.max(0, Math.min(data.length - 1, Math.round(((x - L) / pw) * last)));
    setHover({ index, ...placeTooltip(wrap, event.clientX, event.clientY) });
  };

  const row = hoverIdx >= 0 ? data[hoverIdx] : null;
  const reached = row && Number(row.cumulativePercent) >= 95;

  return (
    <div
      className="chart-plot"
      ref={wrapRef}
      onMouseMove={onMove}
      onMouseLeave={() => setHover(null)}
    >
      <svg ref={svgRef} viewBox="0 0 1000 310" role="img" aria-label="Cumulative activity curve" />
      <ChartTooltip id="cumulative-tooltip" pos={row ? hover : null}>
        {row && (
          <>
            <div className="chart-tip-time">{hourLabel(row.hour)}</div>
            <div className="chart-tip-row"><span>Cumulative</span><span className="mono">{fmtPct(row.cumulativePercent)}</span></div>
            <div className={`chart-tip-tag ${reached ? 'in' : 'out'}`}>
              {reached ? 'Reached 95% threshold' : 'Below 95% threshold'}
            </div>
          </>
        )}
      </ChartTooltip>
    </div>
  );
}

export function LongitudinalChart({ daily, strong, moderate }) {
  const ref = useRef(null);
  const theme = useThemeToken();
  useEffect(() => {
    const svg = ref.current;
    if (!svg) return;
    svg.replaceChildren();
    svg.setAttribute('data-theme', theme);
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
  }, [daily, strong, moderate, theme]);
  return (
    <svg ref={ref} viewBox="0 0 520 230" role="img" aria-label="Daily CDI trend" style={{ display: 'block', width: '100%', height: 'auto', marginTop: 4 }} />
  );
}
