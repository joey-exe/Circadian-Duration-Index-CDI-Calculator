/**
 * Unsupervised artifact & outlier detection.
 *
 * Combines:
 *   1. Circadian / seasonal Modified Z-score (MAD on residuals from a circular moving average)
 *   2. A lightweight Isolation Forest with a seeded PRNG
 *
 * Designed to flag sensor spikes, cage-change bursts, and flatline dropouts
 * BEFORE bottom 5% filtering. Pure JS, deterministic, no training data.
 */

import { DEFAULT_ML_SEED, mulberry32 } from './prng';
import { mad, median, modifiedZScores } from './stats';

const DEFAULT_MAD_CUTOFF = 3.5;
const DEFAULT_IFOREST_CUTOFF = 0.65;
const DEFAULT_TREES = 40;
const EULER_GAMMA = 0.5772156649015329;

function circularMovingAverage(activity, windowBins) {
  const n = activity.length;
  const radius = Math.max(1, Math.floor(windowBins / 2));
  const out = new Array(n);
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    let count = 0;
    for (let k = -radius; k <= radius; k += 1) {
      if (k === 0) continue; // residual vs neighbors, not including self
      s += activity[(i + k + n) % n];
      count += 1;
    }
    out[i] = count ? s / count : activity[i];
  }
  return out;
}

function hoursForBin(bin, resolution, n) {
  return ((bin * resolution) / 60) % 24;
}

function cFactor(n) {
  if (n <= 1) return 0;
  if (n === 2) return 1;
  return 2 * (Math.log(n - 1) + EULER_GAMMA) - (2 * (n - 1)) / n;
}

function buildIsolationTree(points, rng, height, heightLimit) {
  if (height >= heightLimit || points.length <= 1) {
    return { leaf: true, size: points.length };
  }
  const dim = points[0].length;
  const feat = Math.floor(rng() * dim);
  let min = Infinity;
  let max = -Infinity;
  for (const p of points) {
    if (p[feat] < min) min = p[feat];
    if (p[feat] > max) max = p[feat];
  }
  if (min === max || !Number.isFinite(min) || !Number.isFinite(max)) {
    return { leaf: true, size: points.length };
  }
  const split = min + rng() * (max - min);
  const left = [];
  const right = [];
  for (const p of points) {
    if (p[feat] < split) left.push(p);
    else right.push(p);
  }
  if (left.length === 0 || right.length === 0) {
    return { leaf: true, size: points.length };
  }
  return {
    leaf: false,
    feat,
    split,
    left: buildIsolationTree(left, rng, height + 1, heightLimit),
    right: buildIsolationTree(right, rng, height + 1, heightLimit),
  };
}

function pathLength(tree, point, height = 0) {
  if (tree.leaf) return height + cFactor(tree.size);
  if (point[tree.feat] < tree.split) return pathLength(tree.left, point, height + 1);
  return pathLength(tree.right, point, height + 1);
}

function subsample(points, size, rng) {
  if (points.length <= size) return points;
  const copy = points.map((p, i) => i);
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy.slice(0, size).map((i) => points[i]);
}

/**
 * Deterministic Isolation Forest scores in [0, 1] (higher = more anomalous).
 * @param {number[][]} featureRows
 * @param {{ seed?: number, nTrees?: number, sampleSize?: number }} [options]
 */
export function isolationForestScores(featureRows, options = {}) {
  const n = featureRows.length;
  if (n === 0) return [];
  const seed = options.seed ?? DEFAULT_ML_SEED;
  const rng = mulberry32(seed);
  const nTrees = options.nTrees ?? DEFAULT_TREES;
  const sampleSize = Math.min(options.sampleSize ?? 256, n);
  const heightLimit = Math.ceil(Math.log2(Math.max(2, sampleSize)));
  const trees = [];
  for (let t = 0; t < nTrees; t += 1) {
    trees.push(buildIsolationTree(subsample(featureRows, sampleSize, rng), rng, 0, heightLimit));
  }
  const cn = cFactor(sampleSize);
  return featureRows.map((point) => {
    let avg = 0;
    for (const tree of trees) avg += pathLength(tree, point);
    avg /= trees.length;
    const score = cn > 0 ? Math.pow(2, -avg / cn) : 0;
    return score;
  });
}

function buildBinFeatures(activity, residuals) {
  const n = activity.length;
  const maxA = Math.max(...activity, 1e-9);
  return activity.map((value, i) => {
    const prev = activity[(i - 1 + n) % n];
    const next = activity[(i + 1) % n];
    const diff = Math.abs(value - prev);
    return [
      value / maxA,
      residuals[i] / maxA,
      diff / maxA,
      Math.abs(value - next) / maxA,
    ];
  });
}

function detectFlatlineRuns(activity, neighborMean, minRun = 4) {
  const flags = new Array(activity.length).fill(false);
  const n = activity.length;
  if (n === 0) return flags;
  let runStart = 0;
  for (let i = 1; i <= n; i += 1) {
    const same = i < n && activity[i] === activity[i - 1];
    if (!same) {
      const runLen = i - runStart;
      const value = activity[runStart];
      const localExpected = neighborMean[runStart];
      const stuckNonzero = value > 0 && runLen >= minRun;
      const dropoutInActive =
        value === 0 && runLen >= minRun && localExpected > 0 && localExpected > median(activity);
      if (stuckNonzero || dropoutInActive) {
        for (let k = runStart; k < i; k += 1) flags[k] = true;
      }
      runStart = i;
    }
  }
  return flags;
}

/**
 * @param {number[]} activity
 * @param {{
 *   resolution?: number,
 *   nDays?: number,
 *   madCutoff?: number,
 *   iforestCutoff?: number,
 *   seed?: number,
 *   windowHours?: number,
 * }} [options]
 */
export function detectArtifacts(activity, options = {}) {
  const resolution = options.resolution ?? 30;
  const madCutoff = options.madCutoff ?? DEFAULT_MAD_CUTOFF;
  const iforestCutoff = options.iforestCutoff ?? DEFAULT_IFOREST_CUTOFF;
  const n = activity ? activity.length : 0;

  if (!n) {
    return {
      flags: [],
      scores: [],
      flaggedCount: 0,
      bins: [],
    };
  }

  const windowHours = options.windowHours ?? 2;
  const windowBins = Math.max(3, Math.round((windowHours * 60) / resolution));
  const neighborMean = circularMovingAverage(activity, windowBins);
  const residuals = activity.map((v, i) => v - neighborMean[i]);
  const madScores = modifiedZScores(residuals);
  const featureRows = buildBinFeatures(activity, residuals);
  const ifScores = isolationForestScores(featureRows, { seed: options.seed ?? DEFAULT_ML_SEED });
  const flatlineFlags = detectFlatlineRuns(activity, neighborMean);

  const residualMad = mad(residuals);
  const bins = [];
  const flags = new Array(n).fill(false);

  for (let i = 0; i < n; i += 1) {
    const madScore = madScores[i];
    const finiteMad = Number.isFinite(madScore) ? madScore : (residuals[i] === 0 ? 0 : 8);
    const ifScore = ifScores[i];
    const spike = finiteMad >= madCutoff && activity[i] > neighborMean[i];
    const dropout = finiteMad <= -madCutoff && activity[i] < neighborMean[i];
    const iforestHit = ifScore >= iforestCutoff && (spike || dropout || flatlineFlags[i]);
    const flagged = spike || dropout || flatlineFlags[i] || iforestHit;

    let kind = null;
    if (flatlineFlags[i] && activity[i] === 0) kind = 'dropout';
    else if (flatlineFlags[i]) kind = 'stuck-sensor';
    else if (spike) kind = 'spike';
    else if (dropout) kind = 'dropout';
    else if (iforestHit) kind = 'anomaly';

    flags[i] = flagged;
    bins.push({
      bin: i,
      timestampHours: hoursForBin(i, resolution, n),
      activity: activity[i],
      neighborMean: neighborMean[i],
      residual: residuals[i],
      madScore: finiteMad,
      isolationScore: ifScore,
      flagged,
      kind,
    });
  }

  return {
    flags,
    scores: bins.map((b) => Math.max(Math.abs(b.madScore) / madCutoff, b.isolationScore)),
    flaggedCount: flags.filter(Boolean).length,
    bins,
    residualMad,
    madCutoff,
    iforestCutoff,
    method: 'circadian-MAD + isolation-forest',
  };
}

export function excludeArtifacts(activity, flags) {
  return activity.map((v, i) => (flags[i] ? 0 : v));
}

export function excludeArtifactBins(activity, binSet) {
  return activity.map((v, i) => (binSet && binSet.has(i) ? 0 : v));
}
