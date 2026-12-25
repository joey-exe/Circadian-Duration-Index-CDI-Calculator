/**
 * ClockLab-compatible autocorrelation period detection (paper §4.6).
 *
 * Numerical behavior matches the existing CDICalculator implementation:
 * only positive-activity pairs contribute, and the mean product of
 * max-normalized values is used as the correlation score.
 */

import {
  AUTOCORRELATION_HIGH_CONFIDENCE,
  AUTOCORRELATION_MEDIUM_CONFIDENCE,
  AUTOCORRELATION_SIGNIFICANCE,
  CIRCADIAN_PERIOD_MAX_HOURS,
  CIRCADIAN_PERIOD_MIN_HOURS,
  STANDARD_PERIOD_HOURS,
} from './constants';

/**
 * @param {number[]} data
 * @param {number} resolution minutes
 * @param {{ minHours?: number, maxHours?: number, significance?: number }} [options]
 * @returns {{ period: number, correlation: number, confidence: 'high'|'medium'|'low' } | null}
 */
export function detectCircadianPeriod(data, resolution, options = {}) {
  if (!data || data.length === 0) return null;

  const minPeriodHours = options.minHours ?? CIRCADIAN_PERIOD_MIN_HOURS;
  const maxPeriodHours = options.maxHours ?? CIRCADIAN_PERIOD_MAX_HOURS;
  const significance = options.significance ?? AUTOCORRELATION_SIGNIFICANCE;

  const binsPerHour = 60 / resolution;
  const minPeriodBins = minPeriodHours * binsPerHour;
  const maxPeriodBins = maxPeriodHours * binsPerHour;

  let bestPeriod = STANDARD_PERIOD_HOURS;
  let bestCorrelation = 0;
  const maxActivity = Math.max(...data);
  if (!(maxActivity > 0)) return null;

  for (
    let periodBins = minPeriodBins;
    periodBins <= maxPeriodBins;
    periodBins += binsPerHour
  ) {
    let correlation = 0;
    let validComparisons = 0;

    for (let i = 0; i < data.length - periodBins; i += 1) {
      const current = data[i];
      const shifted = data[i + periodBins];

      if (current > 0 && shifted > 0) {
        correlation += (current / maxActivity) * (shifted / maxActivity);
        validComparisons += 1;
      }
    }

    if (validComparisons > 0) {
      correlation /= validComparisons;
      if (correlation > bestCorrelation) {
        bestCorrelation = correlation;
        bestPeriod = periodBins / binsPerHour;
      }
    }
  }

  if (bestCorrelation > significance) {
    return {
      period: bestPeriod,
      correlation: bestCorrelation,
      confidence:
        bestCorrelation > AUTOCORRELATION_HIGH_CONFIDENCE
          ? 'high'
          : bestCorrelation > AUTOCORRELATION_MEDIUM_CONFIDENCE
            ? 'medium'
            : 'low',
    };
  }
  return null;
}

/**
 * Autocorrelation peak over the circadian range, always returned (even if weak).
 * Used by feature extraction; does not apply the 0.3 significance cutoff.
 */
export function autocorrelationPeak(data, resolution, options = {}) {
  const detected = detectCircadianPeriod(data, resolution, {
    ...options,
    significance: -Infinity,
  });
  if (!detected) {
    return { periodHours: STANDARD_PERIOD_HOURS, peak: 0, confidence: 'low' };
  }
  return {
    periodHours: detected.period,
    peak: detected.correlation,
    confidence: detected.confidence,
  };
}
