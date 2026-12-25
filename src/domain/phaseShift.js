/**
 * Free-running phase shift: Δφ = τ − 24 h (paper §4.4).
 */

import { STANDARD_PERIOD_HOURS } from './constants';

/**
 * Phase shift per day in hours.
 * @param {number} tauHours intrinsic period τ
 * @param {number} [referenceHours=24]
 * @returns {number}
 */
export function computePhaseShiftHours(tauHours, referenceHours = STANDARD_PERIOD_HOURS) {
  return tauHours - referenceHours;
}

/**
 * Convert a hour-shift into bins, matching the existing calculator:
 * Shift_bins = round(Δφ × 60 / r)
 * @param {number} hourShift
 * @param {number} resolutionMinutes
 * @returns {number}
 */
export function computeShiftBins(hourShift, resolutionMinutes) {
  const binsPerHour = 60 / resolutionMinutes;
  return Math.round(hourShift * binsPerHour);
}

/**
 * Effective hour shift given UI configuration (parity with getEffectiveHourShift).
 */
export function getEffectiveHourShift({
  autoCalculateShift,
  enableCustomPeriod,
  customPeriod,
  hourShiftPerDay,
} = {}) {
  if (autoCalculateShift && enableCustomPeriod) {
    return computePhaseShiftHours(customPeriod);
  }
  return hourShiftPerDay || 0;
}

/**
 * Cumulative shift for calendar day d (1-indexed) in bins.
 * Shift_d = (d − 1) × Shift_bins
 */
export function cumulativeShiftBins(dayIndexZeroBased, shiftBinsPerDay, binsPerDay) {
  if (!binsPerDay) return 0;
  return (dayIndexZeroBased * shiftBinsPerDay) % binsPerDay;
}
