/**
 * Circular Circadian Duration Index (paper Algorithms 1–2 / existing calculator).
 *
 * CDI = (minimum consecutive bins to reach 95% of filtered activity) / N
 * The search wraps circularly so activity that spans midnight is handled.
 */

import { findConsistentActivityStart } from './activityStart';
import {
  DEFAULT_MODERATE_THRESHOLD,
  DEFAULT_STRONG_THRESHOLD,
  STANDARD_PERIOD_HOURS,
} from './constants';
import { normalizeToPeriod } from './detection';
import { applyBottom5PercentFilter } from './filtering';

export function formatClockTime(hours) {
  const hour = Math.floor(hours);
  const minute = Math.round((hours - hour) * 60);
  return `${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
}

/**
 * Circular search for the shortest window that accumulates target activity.
 * @param {number[]} filtered
 * @param {number} target95
 * @returns {{ minBins: number, optimalStart: number }}
 */
export function circularCdiSearch(filtered, target95) {
  const n = filtered.length;
  let minBins = n;
  let optimalStart = 0;

  for (let startBin = 0; startBin < n; startBin += 1) {
    let cumulative = 0;
    let binsNeeded = 0;

    for (let i = 0; i < n; i += 1) {
      const binIndex = (startBin + i) % n;
      cumulative += filtered[binIndex];
      binsNeeded += 1;
      if (cumulative >= target95) {
        break;
      }
    }

    if (binsNeeded < minBins) {
      minBins = binsNeeded;
      optimalStart = startBin;
    }
  }

  return { minBins, optimalStart };
}

function isBinInWindow(i, optimalStart, minBins, n) {
  if (minBins >= n) return true;
  const endBin = optimalStart + minBins;
  if (endBin <= n) {
    return i >= optimalStart && i < endBin;
  }
  return i >= optimalStart || i < (endBin % n);
}

function classifyConsolidation(cdi, strongThreshold, moderateThreshold) {
  if (cdi <= strongThreshold) {
    return { consolidation: 'Strong', consolidationLevel: 0 };
  }
  if (cdi <= moderateThreshold) {
    return { consolidation: 'Moderate', consolidationLevel: 1 };
  }
  return { consolidation: 'Weak/Absent', consolidationLevel: 2 };
}

/**
 * Full CDI calculation matching the existing calculator return shape.
 *
 * @param {number[]} activityData
 * @param {{
 *   resolution: number,
 *   periodHours?: number,
 *   strongThreshold?: number,
 *   moderateThreshold?: number,
 *   applyBottom5Filter?: boolean,
 * }} options
 */
export function calculateCDI(activityData, options = {}) {
  if (!activityData || activityData.length === 0) return null;

  const resolution = options.resolution ?? 30;
  const periodHours = options.periodHours ?? STANDARD_PERIOD_HOURS;
  const strongThreshold = options.strongThreshold ?? DEFAULT_STRONG_THRESHOLD;
  const moderateThreshold = options.moderateThreshold ?? DEFAULT_MODERATE_THRESHOLD;
  const applyBottom5Filter = options.applyBottom5Filter !== false;

  const normalizedData = normalizeToPeriod(activityData, resolution, periodHours);
  const totalActivity = normalizedData.reduce((sum, val) => sum + val, 0);
  if (totalActivity === 0) return null;

  const filterResult = applyBottom5Filter
    ? applyBottom5PercentFilter(normalizedData)
    : {
        filtered: [...normalizedData],
        threshold: 0,
        total: totalActivity,
        target95: totalActivity * 0.95,
      };

  const { filtered: filteredData, target95 } = filterResult;
  const consistentStartBin = findConsistentActivityStart(normalizedData);
  const { minBins: minBinsTo95Percent, optimalStart: optimalStartBin } =
    circularCdiSearch(filteredData, target95);

  const cdi = minBinsTo95Percent / normalizedData.length;
  const startTime = (optimalStartBin * resolution) / 60;
  const endTime = ((optimalStartBin + minBinsTo95Percent) * resolution) / 60;
  const startClock = startTime % 24;
  const endClock = endTime % 24;
  const { consolidation, consolidationLevel } = classifyConsolidation(
    cdi,
    strongThreshold,
    moderateThreshold
  );

  const hourlyData = [];
  let cumSum = 0;
  for (let i = 0; i < normalizedData.length; i += 1) {
    const hour = ((i * resolution) / 60) % 24;
    const activity = normalizedData[i];
    const inCDIWindow = isBinInWindow(
      i,
      optimalStartBin,
      minBinsTo95Percent,
      normalizedData.length
    );
    cumSum += activity;
    hourlyData.push({
      bin: i,
      hour: Math.round(hour),
      activity,
      inCDIWindow,
      cumulativePercent: (cumSum / totalActivity) * 100,
    });
  }

  return {
    cdi,
    totalActivity,
    binsTo95Percent: minBinsTo95Percent,
    hoursTo95Percent: (minBinsTo95Percent * resolution) / 60,
    onsetBin: optimalStartBin,
    onsetHour: startClock,
    consolidation,
    consolidationLevel,
    hourlyData,
    periodHours,
    consistentStartBin,
    timeRange95Percent: {
      startTime: startClock,
      endTime: endClock,
      startTimeFormatted: formatClockTime(startClock),
      endTimeFormatted: formatClockTime(endClock),
      duration: endClock - startClock + (endClock < startClock ? periodHours : 0),
    },
    thresholds: {
      strong: strongThreshold,
      moderate: moderateThreshold,
    },
    filter: {
      applied: applyBottom5Filter,
      threshold: filterResult.threshold,
      filteredTotal: filterResult.total,
      target95,
    },
  };
}
