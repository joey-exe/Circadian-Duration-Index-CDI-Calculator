//! Circadian Duration Index domain constants (Richardson et al., 2023).

pub const DEFAULT_STRONG_THRESHOLD: f64 = 0.33;
pub const DEFAULT_MODERATE_THRESHOLD: f64 = 0.66;

pub const CIRCADIAN_PERIOD_MIN_HOURS: f64 = 20.0;
pub const CIRCADIAN_PERIOD_MAX_HOURS: f64 = 28.0;
pub const STANDARD_PERIOD_HOURS: f64 = 24.0;

pub const BOTTOM_PERCENTILE: f64 = 0.05;
pub const ACTIVITY_TARGET_FRACTION: f64 = 0.95;

pub const AUTOCORRELATION_SIGNIFICANCE: f64 = 0.3;
pub const AUTOCORRELATION_HIGH_CONFIDENCE: f64 = 0.6;
pub const AUTOCORRELATION_MEDIUM_CONFIDENCE: f64 = 0.4;
/// Auto-apply a detected non-24h period only with strong evidence on multi-day recordings.
pub const AUTO_PERIOD_MIN_CORRELATION: f64 = 0.70;
pub const AUTO_PERIOD_MIN_DAYS: u32 = 3;

pub const SUPPORTED_RESOLUTIONS_MINUTES: [u32; 4] = [15, 30, 45, 60];
pub const MAX_DETECTION_DAYS: u32 = 14;

/// Feature schema version shared with `ml/feature_schema.json` and `ml/train_classifier.py`.
pub const FEATURE_SCHEMA_VERSION: &str = "1.0";
