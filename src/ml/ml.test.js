import {
  applyBottom5PercentFilter,
  calculateCDI,
} from '../domain';
import {
  characterizePattern,
  cusumChangePoints,
  detectArtifacts,
  extractFeatures,
  FEATURE_NAMES,
  inferSupervised,
  kmeans,
  loadSupervisedModel,
  suggestAdaptiveThresholds,
  trackLongitudinal,
} from './index';

function nocturnalDay(bins = 48, boutBins = 16, start = 36, high = 50, low = 1) {
  const data = new Array(bins).fill(low);
  for (let i = 0; i < boutBins; i += 1) {
    data[(start + i) % bins] = high;
  }
  return data;
}

function diurnalDay(bins = 48) {
  const data = new Array(bins).fill(1);
  for (let i = 0; i < 16; i += 1) {
    data[(20 + i) % bins] = 50; // 10:00 start at 30-min resolution
  }
  return data;
}

function arrhythmicDay(bins = 48) {
  return Array.from({ length: bins }, (_, i) => 8 + ((i * 7) % 11) + ((i * 3) % 5));
}

describe('ml: feature extraction', () => {
  test('returns the canonical schema with bounded rhythm metrics', () => {
    const activity = nocturnalDay();
    const extracted = extractFeatures(activity, { resolution: 30, nDays: 1, periodHours: 24 });
    expect(extracted.schemaVersion).toBe('1.0');
    expect(FEATURE_NAMES.length).toBe(10);
    expect(extracted.vector).toHaveLength(FEATURE_NAMES.length);
    expect(extracted.features.cdi).toBeCloseTo(0.333, 3);
    expect(extracted.features.resultantLengthR).toBeGreaterThan(0);
    expect(extracted.features.resultantLengthR).toBeLessThanOrEqual(1);
    expect(extracted.features.acrophaseHours).toBeGreaterThanOrEqual(0);
    expect(extracted.features.acrophaseHours).toBeLessThan(24);
    expect(extracted.features.intradailyVariability).toBeGreaterThan(0);
    expect(extracted.features.interdailyStability).toBeNull();
    expect(extracted.features.lowActivityNoiseRatio).toBeGreaterThanOrEqual(0);
    expect(extracted.features.lowActivityNoiseRatio).toBeLessThanOrEqual(1);
    expect(extracted.features.detectedPeriodHours).toBeGreaterThanOrEqual(20);
  });

  test('interdaily stability is defined for multi-day input', () => {
    const days = [nocturnalDay(), nocturnalDay(), nocturnalDay()];
    const extracted = extractFeatures(days.flat(), {
      resolution: 30,
      nDays: 3,
      daySeries: days,
    });
    expect(extracted.features.interdailyStability).not.toBeNull();
    expect(extracted.features.interdailyStability).toBeGreaterThan(0.5);
  });
});

describe('ml: artifact detection (spike + dropout)', () => {
  test('flags a sensor spike before bottom 5% filtering', () => {
    const activity = nocturnalDay();
    const spikeBin = 10; // rest-phase bin (low baseline)
    activity[spikeBin] = 5000;
    const report = detectArtifacts(activity, { resolution: 30, seed: 42 });
    expect(report.bins[spikeBin].flagged).toBe(true);
    expect(report.bins[spikeBin].kind).toMatch(/spike|anomaly/);
    expect(report.flaggedCount).toBeGreaterThanOrEqual(1);

    const { filtered } = applyBottom5PercentFilter(activity);
    expect(filtered[spikeBin]).toBeGreaterThan(0);
  });

  test('flags an active-phase dropout (flatline zeros)', () => {
    const activity = nocturnalDay();
    for (let i = 38; i <= 42; i += 1) {
      activity[i] = 0;
    }
    const report = detectArtifacts(activity, { resolution: 30, seed: 42 });
    const flaggedDropouts = [38, 39, 40, 41, 42].filter((i) => report.bins[i].flagged);
    expect(flaggedDropouts.length).toBeGreaterThanOrEqual(3);
  });
});

describe('ml: k-means adaptive thresholds', () => {
  test('orders suggestions so 0 < strong < moderate ≤ 1', () => {
    const rows = [
      { dayNumber: 1, features: { cdi: 0.20, resultantLengthR: 0.85, intradailyVariability: 0.4, bimodalityScore: 0.3, acrophaseHours: 0 } },
      { dayNumber: 2, features: { cdi: 0.22, resultantLengthR: 0.80, intradailyVariability: 0.5, bimodalityScore: 0.28, acrophaseHours: 1 } },
      { dayNumber: 3, features: { cdi: 0.25, resultantLengthR: 0.78, intradailyVariability: 0.45, bimodalityScore: 0.31, acrophaseHours: 23 } },
      { dayNumber: 4, features: { cdi: 0.50, resultantLengthR: 0.45, intradailyVariability: 1.1, bimodalityScore: 0.5, acrophaseHours: 4 } },
      { dayNumber: 5, features: { cdi: 0.52, resultantLengthR: 0.42, intradailyVariability: 1.2, bimodalityScore: 0.48, acrophaseHours: 5 } },
      { dayNumber: 6, features: { cdi: 0.48, resultantLengthR: 0.40, intradailyVariability: 1.0, bimodalityScore: 0.52, acrophaseHours: 6 } },
      { dayNumber: 7, features: { cdi: 0.82, resultantLengthR: 0.15, intradailyVariability: 2.0, bimodalityScore: 0.4, acrophaseHours: 12 } },
      { dayNumber: 8, features: { cdi: 0.78, resultantLengthR: 0.12, intradailyVariability: 1.8, bimodalityScore: 0.38, acrophaseHours: 11 } },
      { dayNumber: 9, features: { cdi: 0.85, resultantLengthR: 0.10, intradailyVariability: 2.2, bimodalityScore: 0.41, acrophaseHours: 13 } },
    ];
    const result = suggestAdaptiveThresholds(rows, { seed: 42 });
    expect(result.ok).toBe(true);
    expect(result.suggested.strong).toBeGreaterThan(0);
    expect(result.suggested.strong).toBeLessThan(result.suggested.moderate);
    expect(result.suggested.moderate).toBeLessThanOrEqual(1);
    expect(result.clusters[0].name).toBe('Strong');
  });

  test('seeded k-means is deterministic', () => {
    const points = [
      [0, 0], [0.1, 0.1], [0.2, 0],
      [5, 5], [5.1, 4.9], [4.8, 5.2],
      [10, 0], [10.2, 0.1], [9.8, -0.1],
    ];
    const a = kmeans(points, { k: 3, seed: 7 });
    const b = kmeans(points, { k: 3, seed: 7 });
    expect(a.labels).toEqual(b.labels);
  });

  test('returns a clear notice when fewer than 3 days/subjects', () => {
    const rows = [
      { dayNumber: 1, features: { cdi: 0.3, resultantLengthR: 0.7, intradailyVariability: 0.5, bimodalityScore: 0.3, acrophaseHours: 0 } },
      { dayNumber: 2, features: { cdi: 0.4, resultantLengthR: 0.6, intradailyVariability: 0.6, bimodalityScore: 0.3, acrophaseHours: 1 } },
    ];
    const result = suggestAdaptiveThresholds(rows);
    expect(result.ok).toBe(false);
    expect(result.notice).toMatch(/at least 3/i);
    expect(result.suggested).toBeNull();
  });
});

describe('ml: longitudinal CUSUM change-point detection', () => {
  test('detects a late increase in daily CDI (disruption onset)', () => {
    const series = [0.30, 0.31, 0.29, 0.30, 0.28, 0.31, 0.70, 0.72, 0.68, 0.71];
    const cusum = cusumChangePoints(series);
    expect(cusum.changePoints.length).toBeGreaterThanOrEqual(1);
    const first = cusum.changePoints[0];
    expect(first.index).toBeGreaterThanOrEqual(5);
    expect(first.direction).toBe('increase');
  });

  test('trackLongitudinal requires 3+ days and reports slope + trend', () => {
    const perDay = [
      { dayNumber: 1, features: { cdi: 0.70, acrophaseHours: 0 } },
      { dayNumber: 2, features: { cdi: 0.55, acrophaseHours: 0.2 } },
      { dayNumber: 3, features: { cdi: 0.40, acrophaseHours: 0.1 } },
      { dayNumber: 4, features: { cdi: 0.28, acrophaseHours: 0 } },
    ];
    const tracking = trackLongitudinal(perDay);
    expect(tracking.ok).toBe(true);
    expect(tracking.slope).toBeLessThan(0);
    expect(tracking.trend).toBe('recovery');
    expect(trackLongitudinal(perDay.slice(0, 2)).ok).toBe(false);
  });
});

describe('ml: unsupervised characterization + supervised JSON loader', () => {
  test('labels a nocturnal 0.333 series as Consolidated Nocturnal (unsupervised)', () => {
    const extracted = extractFeatures(nocturnalDay(), { resolution: 30 });
    const pattern = characterizePattern(extracted.features);
    expect(pattern.label).toBe('Consolidated Nocturnal');
    expect(pattern.source).toBe('unsupervised-rules');
    expect(pattern.disclaimer).toMatch(/unsupervised/i);
    expect(pattern.rationale.length).toBeGreaterThan(0);
  });

  test('labels a diurnal consolidated series as Consolidated Diurnal', () => {
    const extracted = extractFeatures(diurnalDay(), { resolution: 30 });
    expect(extracted.features.cdi).toBeCloseTo(0.333, 3);
    const pattern = characterizePattern(extracted.features);
    expect(pattern.label).toBe('Consolidated Diurnal');
  });

  test('labels a spread-out series as Arrhythmic', () => {
    const extracted = extractFeatures(arrhythmicDay(), { resolution: 30 });
    const pattern = characterizePattern(extracted.features);
    expect(extracted.features.cdi).toBeGreaterThanOrEqual(0.67);
    expect(pattern.label).toBe('Arrhythmic');
  });

  test('loads a tree-ensemble JSON and infers the expected class', () => {
    const model = loadSupervisedModel({
      modelType: 'random_forest',
      classes: ['Arrhythmic', 'Consolidated Nocturnal'],
      featureNames: ['cdi', 'resultantLengthR'],
      trees: [
        {
          childrenLeft: [1, -1, -1],
          childrenRight: [2, -1, -1],
          feature: [0, -2, -2],
          threshold: [0.4, -2, -2],
          value: [[[0, 0]], [[0, 10]], [[10, 0]]],
        },
      ],
    });
    const consolidated = inferSupervised(model, { cdi: 0.30, resultantLengthR: 0.8 });
    const arrhythmic = inferSupervised(model, { cdi: 0.80, resultantLengthR: 0.1 });
    expect(consolidated.label).toBe('Consolidated Nocturnal');
    expect(arrhythmic.label).toBe('Arrhythmic');
    expect(consolidated.source).toBe('supervised-json');
  });

  test('logistic regression JSON inference uses softmax probabilities', () => {
    const model = loadSupervisedModel({
      modelType: 'logistic_regression',
      classes: ['Arrhythmic', 'Consolidated Nocturnal'],
      featureNames: ['cdi', 'resultantLengthR'],
      coef: [
        [8, -4],
        [-8, 4],
      ],
      intercept: [0, 0],
    });
    const result = inferSupervised(model, { cdi: 0.25, resultantLengthR: 0.9 });
    expect(result.label).toBe('Consolidated Nocturnal');
    const total = result.probabilities.reduce((s, p) => s + p.probability, 0);
    expect(total).toBeCloseTo(1, 8);
  });

  test('rejects unsupported model JSON', () => {
    expect(() => loadSupervisedModel({ modelType: 'svm', classes: ['a'], featureNames: ['cdi'] })).toThrow(
      /Unsupported modelType/
    );
  });
});

describe('ml: CDI numerical parity through feature extraction', () => {
  test('extractFeatures CDI matches domain calculateCDI', () => {
    const activity = nocturnalDay();
    const domain = calculateCDI(activity, { resolution: 30 });
    const extracted = extractFeatures(activity, { resolution: 30 });
    expect(extracted.features.cdi).toBe(domain.cdi);
  });
});
