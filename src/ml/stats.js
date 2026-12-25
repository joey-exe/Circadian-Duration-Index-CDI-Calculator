/**
 * Small numeric helpers used by feature extraction and detectors.
 */

export function sum(values) {
  return values.reduce((acc, v) => acc + v, 0);
}

export function mean(values) {
  if (!values.length) return 0;
  return sum(values) / values.length;
}

export function variance(values, ddof = 0) {
  if (values.length <= ddof) return 0;
  const m = mean(values);
  let acc = 0;
  for (const v of values) {
    const d = v - m;
    acc += d * d;
  }
  return acc / (values.length - ddof);
}

export function std(values, ddof = 0) {
  return Math.sqrt(variance(values, ddof));
}

export function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 0) {
    return (sorted[mid - 1] + sorted[mid]) / 2;
  }
  return sorted[mid];
}

export function mad(values) {
  const med = median(values);
  return median(values.map((v) => Math.abs(v - med)));
}

export function modifiedZScores(values) {
  const med = median(values);
  const madVal = mad(values);
  if (madVal === 0) {
    return values.map((v) => (v === med ? 0 : Infinity * Math.sign(v - med) || 0));
  }
  return values.map((v) => (0.6745 * (v - med)) / madVal);
}

export function centralMoments(values) {
  const n = values.length;
  const m = mean(values);
  let m2 = 0;
  let m3 = 0;
  let m4 = 0;
  for (const v of values) {
    const d = v - m;
    const d2 = d * d;
    m2 += d2;
    m3 += d2 * d;
    m4 += d2 * d2;
  }
  if (n === 0) return { n, mean: 0, m2: 0, m3: 0, m4: 0 };
  return { n, mean: m, m2: m2 / n, m3: m3 / n, m4: m4 / n };
}

/**
 * Sample skewness (moment).
 */
export function skewness(values) {
  const { n, m2, m3 } = centralMoments(values);
  if (n < 3 || m2 === 0) return 0;
  return m3 / Math.pow(m2, 1.5);
}

/**
 * Excess kurtosis (Fisher).
 */
export function excessKurtosis(values) {
  const { n, m2, m4 } = centralMoments(values);
  if (n < 4 || m2 === 0) return 0;
  return m4 / (m2 * m2) - 3;
}

/**
 * Sarle's bimodality coefficient. Values > 5/9 ≈ 0.555 suggest bimodality.
 */
export function sarleBimodality(values) {
  const n = values.length;
  if (n < 5) return 0;
  const g = skewness(values);
  const k = excessKurtosis(values);
  const denom = k + (3 * (n - 1) * (n - 1)) / ((n - 2) * (n - 3));
  if (!Number.isFinite(denom) || denom === 0) return 0;
  return (g * g + 1) / denom;
}

export const SARLE_BIMODAL_CUTOFF = 5 / 9;

/**
 * Ordinary least squares: y ~ slope * x + intercept.
 * @param {number[]} x
 * @param {number[]} y
 */
export function linearRegression(x, y) {
  const n = Math.min(x.length, y.length);
  if (n < 2) {
    return { slope: 0, intercept: y[0] || 0, r2: 0 };
  }
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  let sumYY = 0;
  for (let i = 0; i < n; i += 1) {
    sumX += x[i];
    sumY += y[i];
    sumXY += x[i] * y[i];
    sumXX += x[i] * x[i];
    sumYY += y[i] * y[i];
  }
  const denom = n * sumXX - sumX * sumX;
  const slope = denom === 0 ? 0 : (n * sumXY - sumX * sumY) / denom;
  const intercept = (sumY - slope * sumX) / n;
  const ssTot = sumYY - (sumY * sumY) / n;
  const ssRes = y.reduce((acc, yi, i) => {
    const pred = slope * x[i] + intercept;
    const r = yi - pred;
    return acc + r * r;
  }, 0);
  const r2 = ssTot === 0 ? 1 : 1 - ssRes / ssTot;
  return { slope, intercept, r2 };
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function circularHourDifference(a, b) {
  let d = ((a - b + 18) % 24) - 12;
  if (d === -12) d = 12;
  return d;
}
