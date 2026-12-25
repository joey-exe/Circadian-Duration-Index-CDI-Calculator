/**
 * Circadian Duration Index domain constants.
 * Thresholds follow Richardson et al. (2023) as implemented in the CDI Calculator.
 */

export const DEFAULT_STRONG_THRESHOLD = 0.33;
export const DEFAULT_MODERATE_THRESHOLD = 0.66;

export const CIRCADIAN_PERIOD_MIN_HOURS = 20;
export const CIRCADIAN_PERIOD_MAX_HOURS = 28;
export const STANDARD_PERIOD_HOURS = 24;

export const BOTTOM_PERCENTILE = 0.05;
export const ACTIVITY_TARGET_FRACTION = 0.95;

export const AUTOCORRELATION_SIGNIFICANCE = 0.3;
export const AUTOCORRELATION_HIGH_CONFIDENCE = 0.6;
export const AUTOCORRELATION_MEDIUM_CONFIDENCE = 0.4;

export const SUPPORTED_RESOLUTIONS_MINUTES = [15, 30, 45, 60];
export const MAX_DETECTION_DAYS = 14;
