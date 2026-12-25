//! Circadian domain: value objects and paper-faithful algorithms.
//!
//! This module has zero UI, Tauri, or network dependencies.

mod activity_start;
mod autocorrelation;
mod cdi;
mod constants;
mod detection;
mod error;
mod filtering;
mod js_math;
mod multi_day;
mod phase_shift;
mod value_objects;

pub use activity_start::find_consistent_activity_start;
pub use autocorrelation::{
    autocorrelation_peak, detect_circadian_period, select_effective_period, should_auto_phase_shift, DetectedPeriod,
};
pub use cdi::{
    calculate_cdi, circular_cdi_search, format_clock_time, CdiOptions, CdiResult, CircularSearch, Consolidation,
    FilterOut, HourlyBin, ThresholdsOut, TimeRange95,
};
pub use constants::{
    ACTIVITY_TARGET_FRACTION, AUTOCORRELATION_HIGH_CONFIDENCE, AUTOCORRELATION_MEDIUM_CONFIDENCE,
    AUTOCORRELATION_SIGNIFICANCE, AUTO_PERIOD_MIN_CORRELATION, AUTO_PERIOD_MIN_DAYS, BOTTOM_PERCENTILE,
    CIRCADIAN_PERIOD_MAX_HOURS, CIRCADIAN_PERIOD_MIN_HOURS, DEFAULT_MODERATE_THRESHOLD, DEFAULT_STRONG_THRESHOLD,
    FEATURE_SCHEMA_VERSION, MAX_DETECTION_DAYS, STANDARD_PERIOD_HOURS, SUPPORTED_RESOLUTIONS_MINUTES,
};
pub use detection::{detect_days_from_data, expected_bins_for_period, normalize_to_period, DayDetection};
pub use error::DomainError;
pub use filtering::{apply_bottom5_percent_filter, apply_bottom_percent_filter, FilterResult};
pub use js_math::{js_floor, js_imul, js_mod, js_round, js_ushr};
pub use multi_day::{
    align_days_by_phase_shift, average_across_days, parse_multi_day_data, rotate_day, split_into_days,
};
pub use phase_shift::{
    compute_phase_shift_hours, compute_shift_bins, cumulative_shift_bins, get_effective_hour_shift, PhaseShiftConfig,
};
pub use value_objects::{ActivitySeries, CdiScore, CircadianPeriod, ThresholdCalibration, TimeResolution};
