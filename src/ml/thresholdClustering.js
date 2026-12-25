/**
 * Deterministic client-side k-means (k=3, seeded k-means++) over
 * multi-day or multi-subject CDI + rhythm features.
 *
 * Clusters map onto Strong / Moderate / Weak consolidation (ordered by mean CDI)
 * and yield data-driven custom-threshold suggestions.
 */

import { DEFAULT_MODERATE_THRESHOLD, DEFAULT_STRONG_THRESHOLD } from '../domain';
import { DEFAULT_ML_SEED, mulberry32 } from './prng';
import { clamp, mean, std } from './stats';

export const CLUSTER_LABELS = ['Strong', 'Moderate', 'Weak'];
export const MIN_CLUSTER_SAMPLES = 3;

function squaredDistance(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return s;
}

function standardizeColumns(matrix) {
  if (!matrix.length) return { scaled: [], means: [], stds: [] };
  const dim = matrix[0].length;
  const means = new Array(dim).fill(0);
  const stds = new Array(dim).fill(1);
  for (let j = 0; j < dim; j += 1) {
    const col = matrix.map((row) => row[j]);
    means[j] = mean(col);
    const s = std(col, 0);
    stds[j] = s === 0 ? 1 : s;
  }
  const scaled = matrix.map((row) => row.map((v, j) => (v - means[j]) / stds[j]));
  return { scaled, means, stds };
}

function kmeansPlusPlusInit(points, k, rng) {
  const centroids = [];
  const first = Math.floor(rng() * points.length);
  centroids.push([...points[first]]);
  while (centroids.length < k) {
    const distances = points.map((p) => {
      let minD = Infinity;
      for (const c of centroids) {
        const d = squaredDistance(p, c);
        if (d < minD) minD = d;
      }
      return minD;
    });
    const total = distances.reduce((a, b) => a + b, 0);
    if (total === 0) {
      centroids.push([...points[centroids.length % points.length]]);
      continue;
    }
    let r = rng() * total;
    let chosen = distances.length - 1;
    for (let i = 0; i < distances.length; i += 1) {
      r -= distances[i];
      if (r <= 0) {
        chosen = i;
        break;
      }
    }
    centroids.push([...points[chosen]]);
  }
  return centroids;
}

function assign(points, centroids) {
  return points.map((p) => {
    let best = 0;
    let bestD = Infinity;
    for (let c = 0; c < centroids.length; c += 1) {
      const d = squaredDistance(p, centroids[c]);
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  });
}

function updateCentroids(points, labels, k, dim) {
  const sums = Array.from({ length: k }, () => new Array(dim).fill(0));
  const counts = new Array(k).fill(0);
  for (let i = 0; i < points.length; i += 1) {
    const lab = labels[i];
    counts[lab] += 1;
    for (let j = 0; j < dim; j += 1) sums[lab][j] += points[i][j];
  }
  const centroids = [];
  for (let c = 0; c < k; c += 1) {
    if (counts[c] === 0) {
      centroids.push(new Array(dim).fill(0));
    } else {
      centroids.push(sums[c].map((s) => s / counts[c]));
    }
  }
  return { centroids, counts };
}

/**
 * @param {number[][]} points
 * @param {{ k?: number, seed?: number, maxIter?: number }} [options]
 */
export function kmeans(points, options = {}) {
  const k = options.k ?? 3;
  const seed = options.seed ?? DEFAULT_ML_SEED;
  const maxIter = options.maxIter ?? 50;
  if (!points.length) {
    return { labels: [], centroids: [], counts: [] };
  }
  const dim = points[0].length;
  const rng = mulberry32(seed);
  let centroids = kmeansPlusPlusInit(points, Math.min(k, points.length), rng);
  let labels = assign(points, centroids);
  for (let iter = 0; iter < maxIter; iter += 1) {
    const updated = updateCentroids(points, labels, centroids.length, dim);
    centroids = updated.centroids;
    const nextLabels = assign(points, centroids);
    let changed = false;
    for (let i = 0; i < labels.length; i += 1) {
      if (labels[i] !== nextLabels[i]) {
        changed = true;
        break;
      }
    }
    labels = nextLabels;
    if (!changed) break;
  }
  const { counts } = updateCentroids(points, labels, centroids.length, dim);
  return { labels, centroids, counts };
}

function featureVectorFromExtracted(extracted) {
  const f = extracted.features;
  return [
    f.cdi == null ? 0.5 : f.cdi,
    f.resultantLengthR || 0,
    f.intradailyVariability || 0,
    f.bimodalityScore || 0,
    (f.acrophaseHours || 0) / 24,
  ];
}

function round4(value) {
  return Math.round(value * 10000) / 10000;
}

/**
 * Cluster per-day (or per-subject) feature rows and suggest CDI thresholds.
 *
 * @param {Array<{ features: object, dayNumber?: number }>} perDayFeatures
 * @param {{ seed?: number, k?: number }} [options]
 */
export function suggestAdaptiveThresholds(perDayFeatures, options = {}) {
  const n = perDayFeatures ? perDayFeatures.length : 0;
  if (n < MIN_CLUSTER_SAMPLES) {
    return {
      ok: false,
      sampleSize: n,
      minRequired: MIN_CLUSTER_SAMPLES,
      notice:
        n === 0
          ? 'No recordings available for clustering.'
          : `Need at least ${MIN_CLUSTER_SAMPLES} days or subjects to cluster into Strong / Moderate / Weak groups (currently ${n}).`,
      suggested: null,
      clusters: [],
    };
  }

  const rawVectors = perDayFeatures.map(featureVectorFromExtracted);
  const { scaled } = standardizeColumns(rawVectors);
  const { labels } = kmeans(scaled, { k: 3, seed: options.seed ?? DEFAULT_ML_SEED });

  const groups = [0, 1, 2].map((id) => {
    const members = [];
    perDayFeatures.forEach((row, i) => {
      if (labels[i] === id) {
        members.push({
          index: i,
          dayNumber: row.dayNumber ?? i + 1,
          cdi: row.features.cdi,
          labelIndex: id,
        });
      }
    });
    const cdis = members.map((m) => m.cdi).filter((v) => v != null && !Number.isNaN(v));
    return {
      id,
      members,
      meanCdi: cdis.length ? mean(cdis) : null,
      count: members.length,
    };
  });

  const occupied = groups.filter((g) => g.count > 0 && g.meanCdi != null);
  occupied.sort((a, b) => a.meanCdi - b.meanCdi);

  const named = occupied.map((g, idx) => ({
    ...g,
    name: CLUSTER_LABELS[Math.min(idx, CLUSTER_LABELS.length - 1)],
  }));

  if (named.length < 2) {
    return {
      ok: false,
      sampleSize: n,
      minRequired: MIN_CLUSTER_SAMPLES,
      notice:
        'Recordings are too similar to form distinct Strong / Moderate / Weak clusters. Custom thresholds were not changed.',
      suggested: null,
      clusters: named,
      labels,
    };
  }

  const strongMean = named[0].meanCdi;
  const midMean = named.length === 3 ? named[1].meanCdi : named[0].meanCdi;
  const weakMean = named[named.length - 1].meanCdi;

  let strong = round4((strongMean + midMean) / 2);
  let moderate = round4((midMean + weakMean) / 2);

  strong = clamp(strong, 0.0001, 0.9998);
  moderate = clamp(moderate, 0.0002, 1);
  if (strong >= moderate) {
    moderate = clamp(round4(strong + 0.01), strong + 0.0001, 1);
  }
  if (!(strong > 0 && strong < moderate && moderate <= 1)) {
    return {
      ok: false,
      sampleSize: n,
      minRequired: MIN_CLUSTER_SAMPLES,
      notice: 'Could not derive ordered thresholds (0 < strong < moderate ≤ 1) from this sample.',
      suggested: null,
      clusters: named,
      labels,
    };
  }

  return {
    ok: true,
    sampleSize: n,
    minRequired: MIN_CLUSTER_SAMPLES,
    notice: null,
    suggested: {
      strong,
      moderate,
      defaults: {
        strong: DEFAULT_STRONG_THRESHOLD,
        moderate: DEFAULT_MODERATE_THRESHOLD,
      },
    },
    clusters: named,
    labels,
  };
}
