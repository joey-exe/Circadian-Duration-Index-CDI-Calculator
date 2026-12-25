/**
 * Longitudinal recovery / disruption tracking for multi-day runs (3+ days).
 *
 * Per-day CDI and acrophase, OLS trend slope, and a two-sided CUSUM
 * change-point detector to highlight consolidation recovery, stability,
 * or disruption / relapse onset.
 */

import { circularHourDifference, linearRegression, mean, std } from './stats';

export const MIN_LONGITUDINAL_DAYS = 3;

/**
 * Two-sided CUSUM on a 1-D series.
 * SH_t = max(0, SH_{t-1} + x_t − μ − k)
 * SL_t = max(0, SL_{t-1} + μ − k − x_t)
 * Signal when SH or SL exceeds h.
 *
 * @param {number[]} series
 * @param {{ k?: number, h?: number }} [options]
 */
export function cusumChangePoints(series, options = {}) {
  const n = series.length;
  const warmup = options.warmup ?? Math.max(2, Math.min(5, Math.floor(n / 2)));
  const mu = options.mu ?? mean(series.slice(0, Math.min(warmup, n)));
  const sigma = options.sigma ?? std(series, 1);
  const k = options.k ?? 0.25 * (sigma || 0);
  const h = options.h ?? (sigma > 0 ? 2 * sigma : Infinity);
  const sh = new Array(n).fill(0);
  const sl = new Array(n).fill(0);
  const changePoints = [];
  let lastZeroH = -1;
  let lastZeroL = -1;
  let alarmH = false;
  let alarmL = false;

  for (let t = 0; t < n; t += 1) {
    const prevH = t === 0 ? 0 : sh[t - 1];
    const prevL = t === 0 ? 0 : sl[t - 1];
    sh[t] = Math.max(0, prevH + series[t] - mu - k);
    sl[t] = Math.max(0, prevL + mu - k - series[t]);

    if (sh[t] === 0) {
      lastZeroH = t;
      alarmH = false;
    }
    if (sl[t] === 0) {
      lastZeroL = t;
      alarmL = false;
    }

    if (sigma > 0 && sh[t] >= h && !alarmH) {
      alarmH = true;
      const index = Math.min(n - 1, Math.max(0, lastZeroH + 1));
      changePoints.push({
        index,
        dayNumber: index + 1,
        direction: 'increase',
        sh: sh[t],
        sl: sl[t],
        alarmIndex: t,
      });
    }
    if (sigma > 0 && sl[t] >= h && !alarmL) {
      alarmL = true;
      const index = Math.min(n - 1, Math.max(0, lastZeroL + 1));
      changePoints.push({
        index,
        dayNumber: index + 1,
        direction: 'decrease',
        sh: sh[t],
        sl: sl[t],
        alarmIndex: t,
      });
    }
  }

  return {
    mu,
    sigma,
    k,
    h,
    sh,
    sl,
    changePoints,
  };
}

function interpretTrend(slope, changePoints, dailyCdi) {
  const SLOPE_EPS = 0.015;
  let trend = 'stability';
  if (slope <= -SLOPE_EPS) trend = 'recovery';
  else if (slope >= SLOPE_EPS) trend = 'disruption';

  let onset = null;
  if (changePoints.length) {
    const first = changePoints[0];
    const after = dailyCdi.slice(first.index);
    if (after.length >= 2) {
      const x = after.map((_, i) => i);
      const afterSlope = linearRegression(x, after).slope;
      if (first.direction === 'increase' || afterSlope > 0) {
        onset = { type: 'disruption-or-relapse', atDay: first.dayNumber };
      } else {
        onset = { type: 'recovery-onset', atDay: first.dayNumber };
      }
    } else {
      onset = {
        type: first.direction === 'increase' ? 'disruption-or-relapse' : 'recovery-onset',
        atDay: first.dayNumber,
      };
    }
  }

  return { trend, onset };
}

/**
 * @param {Array<{ dayNumber: number, features: { cdi: number, acrophaseHours: number } }>} perDayFeatures
 */
export function trackLongitudinal(perDayFeatures) {
  const n = perDayFeatures ? perDayFeatures.length : 0;
  if (n < MIN_LONGITUDINAL_DAYS) {
    return {
      ok: false,
      sampleSize: n,
      minRequired: MIN_LONGITUDINAL_DAYS,
      notice: `Longitudinal tracking requires at least ${MIN_LONGITUDINAL_DAYS} days (currently ${n}).`,
      daily: [],
    };
  }

  const daily = perDayFeatures.map((row, i) => {
    const cdi = row.features.cdi;
    const acrophaseHours = row.features.acrophaseHours;
    const prev = i > 0 ? perDayFeatures[i - 1].features.acrophaseHours : acrophaseHours;
    return {
      dayNumber: row.dayNumber ?? i + 1,
      dayIndex: i,
      cdi,
      acrophaseHours,
      phaseShiftHours: i === 0 ? 0 : circularHourDifference(acrophaseHours, prev),
    };
  });

  const xs = daily.map((_, i) => i);
  const cdis = daily.map((d) => d.cdi);
  const regression = linearRegression(xs, cdis);
  const cusum = cusumChangePoints(cdis);
  const { trend, onset } = interpretTrend(regression.slope, cusum.changePoints, cdis);

  return {
    ok: true,
    sampleSize: n,
    minRequired: MIN_LONGITUDINAL_DAYS,
    notice: null,
    daily,
    slope: regression.slope,
    intercept: regression.intercept,
    r2: regression.r2,
    cusum,
    trend,
    onset,
    interpretation:
      trend === 'recovery'
        ? 'Daily CDI is decreasing — consolidation appears to be recovering.'
        : trend === 'disruption'
          ? 'Daily CDI is increasing — consolidation appears to be weakening (disruption).'
          : 'Daily CDI is relatively stable across the recording.',
  };
}
