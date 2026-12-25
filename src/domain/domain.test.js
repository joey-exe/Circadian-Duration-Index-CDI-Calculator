import {
  applyBottom5PercentFilter,
  autocorrelationPeak,
  calculateCDI,
  computePhaseShiftHours,
  computeShiftBins,
  cumulativeShiftBins,
  detectCircadianPeriod,
  detectDaysFromData,
  parseMultiDayData,
} from './index';

/** Paper Appendix A: 48 bins, nocturnal bout of 16 bins starting at 18:00 (bin 36). */
function paper48BinSeries() {
  const data = new Array(48).fill(1);
  for (let i = 0; i < 16; i += 1) {
    data[(36 + i) % 48] = 50;
  }
  return data;
}

describe('domain: bottom 5% filtering', () => {
  test('matches Algorithm 1 (floor(0.05 n) index, keep values strictly above T)', () => {
    const activity = [1, 2, 2, 3, 45, 65, 56, 54, 67, 43];
    const { filtered, threshold, index } = applyBottom5PercentFilter(activity);
    expect(index).toBe(Math.floor(10 * 0.05));
    expect(index).toBe(0);
    expect(threshold).toBe(1);
    expect(filtered[0]).toBe(0);
    expect(filtered.slice(1)).toEqual(activity.slice(1));
  });

  test('zeros the bottom 5% of a 48-bin series without touching the active bout', () => {
    const data = paper48BinSeries();
    const { filtered, index } = applyBottom5PercentFilter(data);
    expect(index).toBe(2);
    const active = filtered.filter((v) => v > 0);
    expect(active).toHaveLength(16);
    expect(active.every((v) => v === 50)).toBe(true);
  });
});

describe('domain: circular CDI (paper Appendix A)', () => {
  test('48-bin circular CDI = 0.333 with onset at 18:00 (bin 36)', () => {
    const result = calculateCDI(paper48BinSeries(), {
      resolution: 30,
      periodHours: 24,
    });
    expect(result).not.toBeNull();
    expect(result.cdi).toBeCloseTo(16 / 48, 10);
    expect(result.cdi).toBeCloseTo(0.333, 3);
    expect(result.binsTo95Percent).toBe(16);
    expect(result.onsetBin).toBe(36);
    expect(result.timeRange95Percent.startTimeFormatted).toBe('18:00');
    expect(result.cdi.toFixed(3)).toBe('0.333');
    // Existing calculator uses CDI <= 0.33 for Strong; 16/48 = 0.333… is Moderate.
    expect(result.consolidation).toBe('Moderate');
    expect(result.hoursTo95Percent).toBeCloseTo(8, 5);
  });

  test('returns null for empty or all-zero series', () => {
    expect(calculateCDI([], { resolution: 30 })).toBeNull();
    expect(calculateCDI([0, 0, 0, 0], { resolution: 60, periodHours: 4 })).toBeNull();
  });

  test('custom thresholds reclassify without changing the CDI value', () => {
    const data = paper48BinSeries();
    const a = calculateCDI(data, { resolution: 30, strongThreshold: 0.33, moderateThreshold: 0.66 });
    const b = calculateCDI(data, { resolution: 30, strongThreshold: 0.2, moderateThreshold: 0.4 });
    expect(a.cdi).toBe(b.cdi);
    expect(a.consolidation).toBe('Moderate');
    expect(b.consolidation).toBe('Moderate');
  });
});

describe('domain: free-running phase shift (paper §4.4 / Appendix B)', () => {
  test('Δφ = τ − 24 h', () => {
    expect(computePhaseShiftHours(25)).toBe(1);
    expect(computePhaseShiftHours(23.7)).toBeCloseTo(-0.3, 10);
    expect(computePhaseShiftHours(21)).toBe(-3);
    expect(computePhaseShiftHours(27)).toBe(3);
    expect(computePhaseShiftHours(24)).toBe(0);
  });

  test('Shift_bins = round(Δφ × 60 / r)', () => {
    expect(computeShiftBins(1, 30)).toBe(2);
    expect(computeShiftBins(-0.5, 30)).toBe(-1);
    expect(computeShiftBins(1, 60)).toBe(1);
  });

  test('cumulative shift for day d is (d − 1) × Shift_bins', () => {
    const shiftBins = computeShiftBins(1, 30);
    expect(cumulativeShiftBins(0, shiftBins, 48)).toBe(0);
    expect(cumulativeShiftBins(1, shiftBins, 48)).toBe(2);
    expect(cumulativeShiftBins(2, shiftBins, 48)).toBe(4);
  });
});

describe('domain: multi-day averaging and alignment', () => {
  test('averaging mode takes the per-bin mean', () => {
    const data = [1, 3, 5, 7];
    expect(parseMultiDayData(data, 2, false)).toEqual([3, 5]);
  });

  test('period-lengthening rotates each subsequent day', () => {
    const day1 = [10, 20, 30, 40];
    const day2 = [10, 20, 30, 40];
    const aligned = parseMultiDayData([...day1, ...day2], 2, true, 1);
    expect(aligned.slice(0, 4)).toEqual(day1);
    expect(aligned.slice(4)).toEqual([20, 30, 40, 10]);
  });
});

describe('domain: ClockLab-compatible autocorrelation', () => {
  test('detects a 24 h period in a 3-day nocturnal series', () => {
    const day = [];
    for (let h = 0; h < 24; h += 1) {
      day.push(h >= 18 || h < 6 ? 40 : 2);
    }
    const data = [...day, ...day, ...day];
    const detected = detectCircadianPeriod(data, 60);
    expect(detected).not.toBeNull();
    expect(detected.period).toBe(24);
    expect(detected.correlation).toBeGreaterThan(0.3);

    const peak = autocorrelationPeak(data, 60);
    expect(peak.periodHours).toBe(24);
    expect(peak.peak).toBeGreaterThan(0);
  });
});

describe('domain: resolution / day auto-detection', () => {
  test('detects 3 days of 60-min data', () => {
    const data = new Array(72).fill(1);
    expect(detectDaysFromData(data)).toEqual({ days: 3, resolution: 60 });
  });

  test('detects 1 day of 30-min data (48 bins)', () => {
    const data = new Array(48).fill(1);
    expect(detectDaysFromData(data)).toEqual({ days: 1, resolution: 30 });
  });
});
