/**
 * Pure circadian domain math — zero React/DOM dependencies.
 */

export {
  ACTIVITY_TARGET_FRACTION,
  AUTOCORRELATION_HIGH_CONFIDENCE,
  AUTOCORRELATION_MEDIUM_CONFIDENCE,
  AUTOCORRELATION_SIGNIFICANCE,
  BOTTOM_PERCENTILE,
  CIRCADIAN_PERIOD_MAX_HOURS,
  CIRCADIAN_PERIOD_MIN_HOURS,
  DEFAULT_MODERATE_THRESHOLD,
  DEFAULT_STRONG_THRESHOLD,
  MAX_DETECTION_DAYS,
  STANDARD_PERIOD_HOURS,
  SUPPORTED_RESOLUTIONS_MINUTES,
} from './constants';

export { applyBottom5PercentFilter, applyBottomPercentFilter } from './filtering';
export { calculateCDI, circularCdiSearch, formatClockTime } from './cdi';
export {
  computePhaseShiftHours,
  computeShiftBins,
  cumulativeShiftBins,
  getEffectiveHourShift,
} from './phaseShift';
export {
  alignDaysByPhaseShift,
  averageAcrossDays,
  parseMultiDayData,
  rotateDay,
  splitIntoDays,
} from './multiDay';
export { autocorrelationPeak, detectCircadianPeriod } from './autocorrelation';
export { findConsistentActivityStart } from './activityStart';
export {
  detectDaysFromData,
  expectedBinsForPeriod,
  normalizeToPeriod,
} from './detection';
