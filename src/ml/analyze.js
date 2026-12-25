/**
 * Orchestrates offline ML analysis for a parsed activity recording.
 */

import { calculateCDI, splitIntoDays } from '../domain';
import { detectArtifacts, excludeArtifactBins } from './artifactDetector';
import {
  buildFeatureExport,
  extractFeatures,
  extractPerDayFeatures,
} from './features';
import { trackLongitudinal } from './longitudinalTracker';
import { characterizeWithOptionalSupervised } from './patternClassifier';
import { suggestAdaptiveThresholds } from './thresholdClustering';

/**
 * @param {{
 *   activity: number[],
 *   resolution: number,
 *   nDays: number,
 *   periodHours: number,
 *   strongThreshold: number,
 *   moderateThreshold: number,
 *   excludedBins?: Set<number>,
 *   artifactDetectionEnabled?: boolean,
 *   supervisedModel?: object | null,
 *   seed?: number,
 * }} input
 */
export function runMlAnalysis(input) {
  const {
    activity,
    resolution,
    nDays,
    periodHours,
    strongThreshold,
    moderateThreshold,
    excludedBins,
    artifactDetectionEnabled = false,
    supervisedModel = null,
    seed,
  } = input;

  const days = nDays > 1 && activity.length % nDays === 0 ? nDays : 1;
  const daySeries = days > 1 ? splitIntoDays(activity, days) : [activity];

  const artifacts = detectArtifacts(activity, { resolution, nDays: days, seed });

  const effectiveExclude = new Set();
  if (artifactDetectionEnabled) {
    if (excludedBins && excludedBins.size) {
      excludedBins.forEach((b) => effectiveExclude.add(b));
    } else {
      artifacts.flags.forEach((flag, i) => {
        if (flag) effectiveExclude.add(i);
      });
    }
  }

  const cleanedActivity = effectiveExclude.size
    ? excludeArtifactBins(activity, effectiveExclude)
    : activity;

  const cdiOptions = {
    resolution,
    periodHours,
    strongThreshold,
    moderateThreshold,
  };

  const rawCdi = calculateCDI(days > 1 ? averageDays(daySeries) : activity, cdiOptions);
  const cleanedDays =
    days > 1 ? splitIntoDays(cleanedActivity, days) : [cleanedActivity];
  const cleanedCdi = calculateCDI(
    days > 1 ? averageDays(cleanedDays) : cleanedActivity,
    cdiOptions
  );

  const seriesForFeatures = artifactDetectionEnabled ? cleanedActivity : activity;
  const daysForFeatures = artifactDetectionEnabled ? cleanedDays : daySeries;

  const aggregate = extractFeatures(seriesForFeatures, {
    resolution,
    nDays: days,
    periodHours,
    daySeries: daysForFeatures,
    strongThreshold,
    moderateThreshold,
    cdiResult: artifactDetectionEnabled ? cleanedCdi : rawCdi,
  });

  const perDay = extractPerDayFeatures(daysForFeatures, {
    resolution,
    periodHours,
    strongThreshold,
    moderateThreshold,
  });

  const clustering = suggestAdaptiveThresholds(perDay, { seed });
  const longitudinal = trackLongitudinal(perDay);
  const pattern = characterizeWithOptionalSupervised(
    aggregate.features,
    supervisedModel
  );

  const exportPayload = buildFeatureExport({
    aggregate,
    perDay,
    meta: {
      resolutionMinutes: resolution,
      nDays: days,
      periodHours,
      artifactDetectionEnabled,
      excludedBinCount: effectiveExclude.size,
    },
  });

  const cdiDelta =
    rawCdi && cleanedCdi ? cleanedCdi.cdi - rawCdi.cdi : null;

  return {
    artifacts,
    excludedBins: [...effectiveExclude].sort((a, b) => a - b),
    rawCdi,
    cleanedCdi,
    cdiDelta,
    features: aggregate,
    perDay,
    clustering,
    longitudinal,
    pattern,
    exportPayload,
  };
}

function averageDays(daySeries) {
  const p = daySeries[0].length;
  const out = [];
  for (let h = 0; h < p; h += 1) {
    let s = 0;
    for (let d = 0; d < daySeries.length; d += 1) s += daySeries[d][h];
    out.push(s / daySeries.length);
  }
  return out;
}
