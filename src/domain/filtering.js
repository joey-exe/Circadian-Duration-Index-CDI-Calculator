/**
 * Bottom 5% activity filtering (paper Algorithm 1 / existing calculator).
 *
 * Sort A, T = A_sorted[floor(0.05 * n)], then keep a_i only if a_i > T.
 * This matches the live CDICalculator implementation exactly.
 */

import { BOTTOM_PERCENTILE } from './constants';

/**
 * @param {number[]} activity
 * @param {number} [percentile=0.05]
 * @returns {{ filtered: number[], threshold: number, index: number, total: number, target95: number }}
 */
export function applyBottomPercentFilter(activity, percentile = BOTTOM_PERCENTILE) {
  if (!activity || activity.length === 0) {
    return { filtered: [], threshold: 0, index: 0, total: 0, target95: 0 };
  }

  const sortedActivities = [...activity].sort((a, b) => a - b);
  const index = Math.floor(sortedActivities.length * percentile);
  const threshold = sortedActivities[index];
  const filtered = activity.map((val) => (val > threshold ? val : 0));
  const total = filtered.reduce((sum, val) => sum + val, 0);

  return {
    filtered,
    threshold,
    index,
    total,
    target95: total * 0.95,
  };
}

export function applyBottom5PercentFilter(activity) {
  return applyBottomPercentFilter(activity, BOTTOM_PERCENTILE);
}
