//! Bottom 5% activity filtering (paper Algorithm 1 / v3.3.0 calculator).
//!
//! Sort A, T = A_sorted[floor(0.05 * n)], then keep a_i only if a_i > T.

use serde::{Deserialize, Serialize};

use super::constants::{ACTIVITY_TARGET_FRACTION, BOTTOM_PERCENTILE};
use super::js_math::js_floor;

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilterResult {
    pub filtered: Vec<f64>,
    pub threshold: f64,
    pub index: usize,
    pub total: f64,
    pub target95: f64,
}

pub fn apply_bottom_percent_filter(activity: &[f64], percentile: f64) -> FilterResult {
    if activity.is_empty() {
        return FilterResult {
            filtered: Vec::new(),
            threshold: 0.0,
            index: 0,
            total: 0.0,
            target95: 0.0,
        };
    }

    let mut sorted = activity.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let index = js_floor(sorted.len() as f64 * percentile) as usize;
    let index = index.min(sorted.len().saturating_sub(1));
    let threshold = sorted[index];
    let filtered: Vec<f64> = activity
        .iter()
        .map(|&val| if val > threshold { val } else { 0.0 })
        .collect();
    let total: f64 = filtered.iter().sum();
    FilterResult {
        filtered,
        threshold,
        index,
        total,
        target95: total * ACTIVITY_TARGET_FRACTION,
    }
}

pub fn apply_bottom5_percent_filter(activity: &[f64]) -> FilterResult {
    apply_bottom_percent_filter(activity, BOTTOM_PERCENTILE)
}
