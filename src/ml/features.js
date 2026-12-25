/**
 * Circadian feature extraction from a single-day or multi-day activity series.
 * Pure JS, offline, no training data required.
 */

import { applyBottom5PercentFilter, autocorrelationPeak, calculateCDI, splitIntoDays } from '../domain';
import { mean, sum } from './stats';

export const FEATURE_SCHEMA_VERSION = '1.0';

/** Stable column order for CSV/JSON export and the Python training pipeline. */
export const FEATURE_NAMES = [
  'cdi',
  'acrophaseHours',
  'resultantLengthR',
  'interdailyStability',
  'intradailyVariability',
  'bimodalityScore',
  'peakCount',
  'autocorrelationPeak',
  'detectedPeriodHours',
  'lowActivityNoiseRatio',
];

export const FEATURE_DESCRIPTIONS = {
  cdi: 'Circadian Duration Index (0–1, lower = stronger consolidation)',
  acrophaseHours: 'Circular mean activity time (hours, 0–24)',
  resultantLengthR: 'Circular resultant length R (0–1, higher = more concentrated phase)',
  interdailyStability: 'Interdaily stability IS (multi-day only; null if < 2 days)',
  intradailyVariability: 'Intradaily variability IV (higher = more fragmented)',
  bimodalityScore: 'Circadian time-domain bimodality (0–1; two comparable bouts ≥ 6 h apart)',
  peakCount: 'Number of distinct activity peaks in the circadian cycle',
  autocorrelationPeak: 'Peak ClockLab-compatible autocorrelation in the 20–28 h range',
  detectedPeriodHours: 'Period (hours) at the autocorrelation peak',
  lowActivityNoiseRatio: 'Fraction of total activity removed by bottom 5% filtering',
};

/**
 * Circular mean (acrophase) and resultant length R of an activity series.
 * θ_i = 2π i / N; R = |Σ a_i e^{iθ}| / Σ a_i
 */
export function circularMeanAndR(activity, periodHours = 24) {
  const total = sum(activity);
  if (!(total > 0) || activity.length === 0) {
    return { acrophaseHours: 0, resultantLengthR: 0, circularMeanHours: 0 };
  }
  let c = 0;
  let s = 0;
  const n = activity.length;
  for (let i = 0; i < n; i += 1) {
    const theta = (2 * Math.PI * i) / n;
    c += activity[i] * Math.cos(theta);
    s += activity[i] * Math.sin(theta);
  }
  const r = Math.sqrt(c * c + s * s) / total;
  let angle = Math.atan2(s, c);
  if (angle < 0) angle += 2 * Math.PI;
  const acrophaseHours = (angle / (2 * Math.PI)) * periodHours;
  return {
    acrophaseHours,
    circularMeanHours: acrophaseHours,
    resultantLengthR: r,
  };
}

/**
 * Interdaily stability (Witting / Van Someren).
 * IS = (n Σ_h (M_h − M)²) / (p Σ_i (x_i − M)²)
 * Returns null when fewer than 2 days are available.
 */
export function interdailyStability(daySeries) {
  if (!daySeries || daySeries.length < 2) return null;
  const p = daySeries[0].length;
  if (!p) return null;
  const flat = daySeries.flat();
  const n = flat.length;
  const grand = mean(flat);
  const denom = sum(flat.map((x) => (x - grand) * (x - grand)));
  if (denom === 0) return 1;

  let num = 0;
  for (let h = 0; h < p; h += 1) {
    let hourSum = 0;
    for (let d = 0; d < daySeries.length; d += 1) {
      hourSum += daySeries[d][h];
    }
    const mh = hourSum / daySeries.length;
    const d = mh - grand;
    num += d * d;
  }
  return (n * num) / (p * denom);
}

/**
 * Intradaily variability (sequential, non-wrapping — standard actigraphy IV).
 * IV = (n Σ (x_{i+1} − x_i)²) / ((n−1) Σ (x_i − M)²)
 */
export function intradailyVariability(activity) {
  const n = activity.length;
  if (n < 2) return 0;
  const m = mean(activity);
  const denom = sum(activity.map((x) => (x - m) * (x - m)));
  if (denom === 0) return 0;
  let diffSq = 0;
  for (let i = 0; i < n - 1; i += 1) {
    const d = activity[i + 1] - activity[i];
    diffSq += d * d;
  }
  return (n * diffSq) / ((n - 1) * denom);
}

function smoothCircular(activity) {
  const n = activity.length;
  return activity.map((_, i) => {
    const prev = activity[(i - 1 + n) % n];
    const next = activity[(i + 1) % n];
    return (prev + activity[i] + next) / 3;
  });
}

/**
 * Circular peaks of a lightly smoothed series.
 * A plateau counts as a single peak (rising-to-flat transition).
 */
export function findActivityPeaks(activity, minProminenceFraction = 0.15) {
  const n = activity.length;
  if (n < 3) return [];
  const smoothed = smoothCircular(activity);
  const maxVal = Math.max(...smoothed);
  if (!(maxVal > 0)) return [];
  const prominence = maxVal * minProminenceFraction;
  const peaks = [];
  for (let i = 0; i < n; i += 1) {
    const prev = smoothed[(i - 1 + n) % n];
    const next = smoothed[(i + 1) % n];
    if (smoothed[i] >= prominence && smoothed[i] >= next && smoothed[i] > prev) {
      peaks.push({ index: i, value: smoothed[i] });
    }
  }
  return peaks;
}

export function countActivityPeaks(activity, minProminenceFraction = 0.15) {
  return findActivityPeaks(activity, minProminenceFraction).length;
}

/**
 * Circadian (time-domain) bimodality: 0 if one bout, up to 1 if two
 * comparable peaks are separated by ≥ 6 hours around the cycle.
 * This is not Sarle's coefficient on the value histogram, which would
 * flag any on/off recording as bimodal.
 */
export function circadianBimodalityScore(activity) {
  const peaks = findActivityPeaks(activity);
  if (peaks.length < 2) return 0;
  const sorted = [...peaks].sort((a, b) => b.value - a.value);
  const n = activity.length;
  let sep = Math.abs(sorted[0].index - sorted[1].index);
  sep = Math.min(sep, n - sep);
  const sepHours = (sep / n) * 24;
  if (sepHours < 6) return 0;
  const heightRatio = sorted[0].value > 0 ? sorted[1].value / sorted[0].value : 0;
  return heightRatio * Math.min(sepHours / 12, 1);
}

export function lowActivityNoiseRatio(activity) {
  const total = sum(activity);
  if (!(total > 0)) return 0;
  const { total: filteredTotal } = applyBottom5PercentFilter(activity);
  return (total - filteredTotal) / total;
}

/**
 * Build the canonical feature object for one series.
 *
 * @param {number[]} activity concatenated or single-day series
 * @param {{
 *   resolution?: number,
 *   nDays?: number,
 *   periodHours?: number,
 *   daySeries?: number[][],
 *   cdiResult?: object,
 *   strongThreshold?: number,
 *   moderateThreshold?: number,
 * }} [options]
 */
export function extractFeatures(activity, options = {}) {
  const resolution = options.resolution ?? 30;
  const nDays = options.nDays ?? 1;
  const periodHours = options.periodHours ?? 24;
  let daySeries = options.daySeries;
  if (!daySeries && nDays > 1 && activity.length % nDays === 0) {
    daySeries = splitIntoDays(activity, nDays);
  }

  const seriesForCdi = daySeries && daySeries.length > 1 && options.useAverageForCdi !== false
    ? meanProfile(daySeries)
    : activity;

  const cdiResult =
    options.cdiResult ||
    calculateCDI(seriesForCdi, {
      resolution,
      periodHours,
      strongThreshold: options.strongThreshold,
      moderateThreshold: options.moderateThreshold,
    });

  const profile = Array.isArray(seriesForCdi) ? seriesForCdi : activity;
  const circular = circularMeanAndR(profile, periodHours);
  const iv = intradailyVariability(nDays > 1 && daySeries ? daySeries.flat() : profile);
  const is = interdailyStability(daySeries);
  const bimodalityScore = circadianBimodalityScore(profile);
  const peakCount = countActivityPeaks(profile);
  const auto = autocorrelationPeak(
    nDays > 1 && daySeries ? daySeries.flat() : profile,
    resolution
  );
  const noise = lowActivityNoiseRatio(profile);

  const features = {
    cdi: cdiResult ? cdiResult.cdi : null,
    acrophaseHours: circular.acrophaseHours,
    circularMeanHours: circular.circularMeanHours,
    resultantLengthR: circular.resultantLengthR,
    interdailyStability: is,
    intradailyVariability: iv,
    bimodalityScore,
    peakCount,
    autocorrelationPeak: auto.peak,
    detectedPeriodHours: auto.periodHours,
    lowActivityNoiseRatio: noise,
  };

  return {
    schemaVersion: FEATURE_SCHEMA_VERSION,
    features,
    vector: FEATURE_NAMES.map((name) => nullableNumber(features[name])),
    meta: {
      nDays,
      nBins: profile.length,
      resolutionMinutes: resolution,
      periodHours,
      totalActivity: cdiResult ? cdiResult.totalActivity : sum(profile),
      consolidation: cdiResult ? cdiResult.consolidation : null,
    },
    cdiResult,
  };
}

function meanProfile(daySeries) {
  const p = daySeries[0].length;
  const out = [];
  for (let h = 0; h < p; h += 1) {
    let s = 0;
    for (let d = 0; d < daySeries.length; d += 1) s += daySeries[d][h];
    out.push(s / daySeries.length);
  }
  return out;
}

function nullableNumber(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return value;
}

/**
 * Extract per-day feature rows (for clustering, longitudinal tracking, and training export).
 */
export function extractPerDayFeatures(daySeries, options = {}) {
  if (!daySeries || daySeries.length === 0) return [];
  return daySeries.map((day, index) => {
    const extracted = extractFeatures(day, {
      ...options,
      nDays: 1,
      daySeries: undefined,
      cdiResult: undefined,
    });
    return {
      dayIndex: index,
      dayNumber: index + 1,
      ...extracted,
    };
  });
}

export function featuresToRow(extracted, extra = {}) {
  const row = { ...extra };
  for (const name of FEATURE_NAMES) {
    const value = extracted.features[name];
    row[name] = value === null || value === undefined ? '' : value;
  }
  return row;
}

export function rowsToCsv(rows) {
  if (!rows.length) return '';
  const columns = Object.keys(rows[0]);
  const header = columns.join(',');
  const lines = rows.map((row) =>
    columns
      .map((col) => {
        const v = row[col];
        if (v === null || v === undefined) return '';
        const s = String(v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      })
      .join(',')
  );
  return [header, ...lines].join('\n');
}

export function buildFeatureExport({ aggregate, perDay, meta }) {
  const rows = [];
  if (aggregate) {
    rows.push(
      featuresToRow(aggregate, {
        record: 'aggregate',
        day: '',
        label: '',
      })
    );
  }
  (perDay || []).forEach((day) => {
    rows.push(
      featuresToRow(day, {
        record: 'day',
        day: day.dayNumber,
        label: '',
      })
    );
  });
  return {
    schemaVersion: FEATURE_SCHEMA_VERSION,
    featureNames: FEATURE_NAMES,
    featureDescriptions: FEATURE_DESCRIPTIONS,
    meta: meta || {},
    rows,
    csv: rowsToCsv(rows),
  };
}
