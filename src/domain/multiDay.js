/**
 * Multi-day averaging and period-lengthening alignment (paper §4.5).
 * Preserves the existing calculator's rotation direction and averaging.
 */

import { cumulativeShiftBins } from './phaseShift';

/**
 * Split a concatenated activity series into per-day arrays.
 * @param {number[]} data
 * @param {number} days
 * @returns {number[][]}
 */
export function splitIntoDays(data, days) {
  if (!data || days < 1) return [];
  if (data.length % days !== 0) {
    throw new Error(
      `Data length (${data.length}) must be divisible by number of days (${days})`
    );
  }
  const binsPerDay = data.length / days;
  const daysOut = [];
  for (let day = 0; day < days; day += 1) {
    daysOut.push(data.slice(day * binsPerDay, day * binsPerDay + binsPerDay));
  }
  return daysOut;
}

/**
 * Average activity across days for each time bin (paper §4.5.1).
 * @param {number[][]} daySeries
 * @returns {number[]}
 */
export function averageAcrossDays(daySeries) {
  if (!daySeries || daySeries.length === 0) return [];
  const binsPerDay = daySeries[0].length;
  const averaged = [];
  for (let bin = 0; bin < binsPerDay; bin += 1) {
    let sum = 0;
    for (let day = 0; day < daySeries.length; day += 1) {
      sum += daySeries[day][bin];
    }
    averaged.push(sum / daySeries.length);
  }
  return averaged;
}

/**
 * Rotate a day series left by `shiftAmount` bins (existing calculator parity).
 * slice(shift) + slice(0, shift) is a left rotation.
 */
export function rotateDay(dayData, shiftAmount) {
  const n = dayData.length;
  if (n === 0) return [];
  const shift = ((shiftAmount % n) + n) % n;
  if (shift === 0) return [...dayData];
  return [...dayData.slice(shift), ...dayData.slice(0, shift)];
}

/**
 * Period-lengthening alignment: each day d is shifted by d × Shift_bins
 * (0-indexed day, matching existing parseMultiDayData).
 * @param {number[][]} daySeries
 * @param {number} shiftBinsPerDay
 * @returns {number[]} concatenated shifted days
 */
export function alignDaysByPhaseShift(daySeries, shiftBinsPerDay) {
  const shifted = [];
  const binsPerDay = daySeries[0] ? daySeries[0].length : 0;
  for (let day = 0; day < daySeries.length; day += 1) {
    const shiftAmount = cumulativeShiftBins(day, shiftBinsPerDay, binsPerDay);
    shifted.push(...rotateDay(daySeries[day], shiftAmount));
  }
  return shifted;
}

/**
 * Existing calculator entry point for multi-day processing.
 * @param {number[]} data concatenated days
 * @param {number} days
 * @param {boolean} [enablePeriodLengthening=false]
 * @param {number} [shiftBinsPerDay=1]
 * @returns {number[]}
 */
export function parseMultiDayData(
  data,
  days,
  enablePeriodLengthening = false,
  shiftBinsPerDay = 1
) {
  const daySeries = splitIntoDays(data, days);

  if (enablePeriodLengthening) {
    return alignDaysByPhaseShift(daySeries, shiftBinsPerDay);
  }
  return averageAcrossDays(daySeries);
}
