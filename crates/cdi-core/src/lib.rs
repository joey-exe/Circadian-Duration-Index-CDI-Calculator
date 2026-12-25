//! Circadian Duration Index domain engine.
//!
//! Layering follows Domain-Driven Design:
//! - [`domain`] — ubiquitous language, value objects, and pure circadian algorithms
//! - [`ml`] — offline, deterministic pattern-analysis modules
//! - [`application`] — analysis commands serialized over Tauri IPC / WASM

pub mod application;
pub mod domain;
pub mod ml;

pub use application::{
    analyze_activity, detect_artifacts_command, evaluate_supervised_model, export_report, parse_activity_input,
    suggest_thresholds, AnalyzeRequest, AnalyzeResponse, ExportReport, ParsedActivity, SupervisedEvalRequest,
};
pub use domain::{
    apply_bottom5_percent_filter, apply_bottom_percent_filter, autocorrelation_peak, calculate_cdi,
    circular_cdi_search, compute_phase_shift_hours, compute_shift_bins, detect_circadian_period, detect_days_from_data,
    format_clock_time, get_effective_hour_shift, parse_multi_day_data, select_effective_period,
    should_auto_phase_shift, ActivitySeries, CdiOptions, CdiResult, CircadianPeriod, Consolidation, DetectedPeriod,
    DomainError, FilterResult, ThresholdCalibration, TimeResolution, ACTIVITY_TARGET_FRACTION, BOTTOM_PERCENTILE,
    DEFAULT_MODERATE_THRESHOLD, DEFAULT_STRONG_THRESHOLD, FEATURE_SCHEMA_VERSION, STANDARD_PERIOD_HOURS,
};
pub use ml::{
    characterize_pattern, detect_artifacts, extract_features, infer_supervised, kmeans, load_supervised_model,
    run_ml_analysis, suggest_adaptive_thresholds, track_longitudinal, CircadianFeatures, FEATURE_NAMES,
};

pub const APP_VERSION: &str = env!("CARGO_PKG_VERSION");
