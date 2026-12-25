//! Auto-detect time resolution and day count; normalize to a circadian period.

use serde::{Deserialize, Serialize};

use super::constants::{MAX_DETECTION_DAYS, STANDARD_PERIOD_HOURS, SUPPORTED_RESOLUTIONS_MINUTES};
use super::js_math::js_mod;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayDetection {
    pub days: u32,
    pub resolution: u32,
}

pub fn detect_days_from_data(data: &[f64]) -> Option<DayDetection> {
    if data.is_empty() {
        return None;
    }

    let mut best_match: Option<DayDetection> = None;
    let mut best_score = f64::INFINITY;

    for &test_resolution in &SUPPORTED_RESOLUTIONS_MINUTES {
        let bins_per_hour = 60.0 / f64::from(test_resolution);
        let expected_bins_per_day = STANDARD_PERIOD_HOURS * bins_per_hour;

        // JS: `data.length % expectedBinsPerDay === 0`
        if js_mod(data.len() as f64, expected_bins_per_day) == 0.0 {
            let detected_days = data.len() as f64 / expected_bins_per_day;
            if (1.0..=f64::from(MAX_DETECTION_DAYS)).contains(&detected_days) {
                return Some(DayDetection {
                    days: detected_days as u32,
                    resolution: test_resolution,
                });
            }
        }

        let possible_days = (data.len() as f64 / expected_bins_per_day).round() as i32;
        if possible_days >= 1 && possible_days as u32 <= MAX_DETECTION_DAYS {
            let remainder = js_mod(data.len() as f64, expected_bins_per_day);
            let score = remainder.abs();
            if score < best_score {
                best_score = score;
                best_match = Some(DayDetection {
                    days: possible_days as u32,
                    resolution: test_resolution,
                });
            }
        }
    }

    best_match
}

/// `N_bins = P × 60 / r` (paper §4.1).
pub fn expected_bins_for_period(period_hours: f64, resolution_minutes: u32) -> f64 {
    period_hours * 60.0 / f64::from(resolution_minutes)
}

/// Normalize a series to the expected bin count for a period.
///
/// Special case (v3.3.0 parity): 24 values at 30-min resolution are treated as
/// hourly data and are not padded to 48 bins.
pub fn normalize_to_period(activity_data: &[f64], resolution_minutes: u32, period_hours: f64) -> Vec<f64> {
    let expected_bins = expected_bins_for_period(period_hours, resolution_minutes);
    let expected = expected_bins as usize; // JS truncates when used as a length comparison via `<`
                                           // JS: `normalizedData.length < expectedBins` with expectedBins as float (e.g. 48).
    let mut normalized = activity_data.to_vec();
    let expected_cmp = expected_bins;

    if (normalized.len() as f64) < expected_cmp && !(normalized.len() == 24 && resolution_minutes == 30) {
        while (normalized.len() as f64) < expected_cmp {
            normalized.push(0.0);
        }
    }

    if (normalized.len() as f64) > expected_cmp {
        normalized.truncate(expected);
        // If expectedBins is 48.0, truncate to 48. If 47.9, JS slice(0, 47.9) uses ToInteger 47.
        if expected_bins.fract() != 0.0 {
            normalized.truncate(js_to_integer(expected_bins) as usize);
        }
    }

    normalized
}

fn js_to_integer(n: f64) -> i64 {
    n.trunc() as i64
}
