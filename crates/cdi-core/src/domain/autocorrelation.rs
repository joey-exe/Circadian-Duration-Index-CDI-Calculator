//! ClockLab-compatible autocorrelation period detection (paper §4.6).

use serde::{Deserialize, Serialize};

use super::constants::{
    AUTOCORRELATION_HIGH_CONFIDENCE, AUTOCORRELATION_MEDIUM_CONFIDENCE, AUTOCORRELATION_SIGNIFICANCE,
    AUTO_PERIOD_MIN_CORRELATION, AUTO_PERIOD_MIN_DAYS, CIRCADIAN_PERIOD_MAX_HOURS, CIRCADIAN_PERIOD_MIN_HOURS,
    STANDARD_PERIOD_HOURS,
};
use super::value_objects::CircadianPeriod;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedPeriod {
    pub period: f64,
    pub correlation: f64,
    pub confidence: String,
}

fn confidence_label(correlation: f64) -> &'static str {
    if correlation > AUTOCORRELATION_HIGH_CONFIDENCE {
        "high"
    } else if correlation > AUTOCORRELATION_MEDIUM_CONFIDENCE {
        "medium"
    } else {
        "low"
    }
}

pub fn detect_circadian_period(
    data: &[f64],
    resolution: u32,
    min_hours: Option<f64>,
    max_hours: Option<f64>,
    significance: Option<f64>,
) -> Option<DetectedPeriod> {
    if data.is_empty() {
        return None;
    }

    let min_period_hours = min_hours.unwrap_or(CIRCADIAN_PERIOD_MIN_HOURS);
    let max_period_hours = max_hours.unwrap_or(CIRCADIAN_PERIOD_MAX_HOURS);
    let significance = significance.unwrap_or(AUTOCORRELATION_SIGNIFICANCE);

    let bins_per_hour = 60.0 / f64::from(resolution);
    let min_period_bins = min_period_hours * bins_per_hour;
    let max_period_bins = max_period_hours * bins_per_hour;

    let mut best_period = STANDARD_PERIOD_HOURS;
    let mut best_correlation = 0.0;
    let max_activity = data.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if max_activity <= 0.0 {
        return None;
    }

    let mut period_bins = min_period_bins;
    while period_bins <= max_period_bins {
        let mut correlation = 0.0;
        let mut valid_comparisons = 0.0;
        let span = data.len() as f64 - period_bins;
        let limit = if span > 0.0 { span as usize } else { 0 };
        for i in 0..limit {
            let shifted_idx = (i as f64 + period_bins) as usize; // JS ToInt32 toward 0
            if shifted_idx >= data.len() {
                continue;
            }
            let current = data[i];
            let shifted = data[shifted_idx];
            if current > 0.0 && shifted > 0.0 {
                correlation += (current / max_activity) * (shifted / max_activity);
                valid_comparisons += 1.0;
            }
        }
        if valid_comparisons > 0.0 {
            correlation /= valid_comparisons;
            if correlation > best_correlation {
                best_correlation = correlation;
                best_period = period_bins / bins_per_hour;
            }
        }
        period_bins += bins_per_hour;
    }

    if best_correlation > significance {
        Some(DetectedPeriod {
            period: best_period,
            correlation: best_correlation,
            confidence: confidence_label(best_correlation).to_string(),
        })
    } else {
        None
    }
}

/// Choose the analysis period: locked 24h, manual lock, auto-applied high-confidence non-24h, or 24h default.
pub fn select_effective_period(
    detected: Option<&DetectedPeriod>,
    n_days: u32,
    auto_enabled: bool,
    manual_override: bool,
    manual_period: f64,
) -> (f64, &'static str) {
    if !auto_enabled {
        return (STANDARD_PERIOD_HOURS, "locked");
    }
    if manual_override {
        let hours = CircadianPeriod::try_new(manual_period)
            .map(|p| p.hours())
            .unwrap_or(STANDARD_PERIOD_HOURS);
        return (hours, "manual");
    }
    if n_days >= AUTO_PERIOD_MIN_DAYS {
        if let Some(det) = detected {
            if det.correlation >= AUTO_PERIOD_MIN_CORRELATION {
                return (det.period, "auto-applied");
            }
        }
    }
    (STANDARD_PERIOD_HOURS, "default")
}

/// Auto-enable per-day phase shift only for a high-confidence non-24h auto-applied period.
pub fn should_auto_phase_shift(
    detected: Option<&DetectedPeriod>,
    n_days: u32,
    auto_enabled: bool,
    period_mode: &str,
) -> bool {
    if !auto_enabled || period_mode != "auto-applied" || n_days < AUTO_PERIOD_MIN_DAYS {
        return false;
    }
    detected
        .map(|det| det.correlation >= AUTO_PERIOD_MIN_CORRELATION && (det.period - STANDARD_PERIOD_HOURS).abs() > 1e-6)
        .unwrap_or(false)
}

/// Autocorrelation peak over the circadian range, always returned (even if weak).
pub fn autocorrelation_peak(
    data: &[f64],
    resolution: u32,
    min_hours: Option<f64>,
    max_hours: Option<f64>,
) -> (f64, f64, String) {
    match detect_circadian_period(data, resolution, min_hours, max_hours, Some(f64::NEG_INFINITY)) {
        Some(detected) => (detected.period, detected.correlation, detected.confidence),
        None => (STANDARD_PERIOD_HOURS, 0.0, "low".to_string()),
    }
}
