/**
 * Auto-detect time resolution and day count from a concatenated series
 * (existing calculator detectDaysFromData).
 */

import { MAX_DETECTION_DAYS, SUPPORTED_RESOLUTIONS_MINUTES } from './constants';

/**
 * @param {number[]} data
 * @returns {{ days: number, resolution: number } | null}
 */
export function detectDaysFromData(data) {
  if (!data || data.length === 0) return null;

  let bestMatch = null;
  let bestScore = Infinity;

  for (const testResolution of SUPPORTED_RESOLUTIONS_MINUTES) {
    const binsPerHour = 60 / testResolution;
    const expectedBinsPerDay = 24 * binsPerHour;

    if (data.length % expectedBinsPerDay === 0) {
      const detectedDays = data.length / expectedBinsPerDay;
      if (detectedDays >= 1 && detectedDays <= MAX_DETECTION_DAYS) {
        return { days: detectedDays, resolution: testResolution };
      }
    }

    const possibleDays = Math.round(data.length / expectedBinsPerDay);
    if (possibleDays >= 1 && possibleDays <= MAX_DETECTION_DAYS) {
      const remainder = data.length % expectedBinsPerDay;
      const score = Math.abs(remainder);
      if (score < bestScore) {
        bestScore = score;
        bestMatch = { days: possibleDays, resolution: testResolution };
      }
    }
  }

  return bestMatch;
}

/**
 * Expected bin count for a circadian period at a given resolution.
 * N_bins = P × 60 / r  (paper §4.1)
 */
export function expectedBinsForPeriod(periodHours, resolutionMinutes) {
  return (periodHours * 60) / resolutionMinutes;
}

/**
 * Normalize a series to the expected bin count for a period.
 *
 * Preserves the existing special case: 24 values at 30-min resolution are
 * treated as hourly data and are not padded to 48 bins.
 *
 * @param {number[]} activityData
 * @param {number} resolutionMinutes
 * @param {number} periodHours
 * @returns {number[]}
 */
export function normalizeToPeriod(activityData, resolutionMinutes, periodHours) {
  const expectedBins = expectedBinsForPeriod(periodHours, resolutionMinutes);
  let normalizedData = [...activityData];

  if (
    normalizedData.length < expectedBins &&
    !(normalizedData.length === 24 && resolutionMinutes === 30)
  ) {
    while (normalizedData.length < expectedBins) {
      normalizedData.push(0);
    }
  }

  if (normalizedData.length > expectedBins) {
    normalizedData = normalizedData.slice(0, expectedBins);
  }

  return normalizedData;
}
