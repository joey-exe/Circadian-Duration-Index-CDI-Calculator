//! Circular Circadian Duration Index (paper Algorithms 1–2 / v3.3.0 calculator).
//!
//! `CDI = (minimum consecutive bins to reach 95% of filtered activity) / N`

use serde::{Deserialize, Serialize};

use super::activity_start::find_consistent_activity_start;
use super::constants::{
    ACTIVITY_TARGET_FRACTION, DEFAULT_MODERATE_THRESHOLD, DEFAULT_STRONG_THRESHOLD, STANDARD_PERIOD_HOURS,
};
use super::detection::normalize_to_period;
use super::filtering::apply_bottom5_percent_filter;
use super::js_math::js_round;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "PascalCase")]
pub enum Consolidation {
    Strong,
    Moderate,
    #[serde(rename = "Weak/Absent")]
    WeakAbsent,
}

impl Consolidation {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Strong => "Strong",
            Self::Moderate => "Moderate",
            Self::WeakAbsent => "Weak/Absent",
        }
    }

    pub fn level(self) -> u8 {
        match self {
            Self::Strong => 0,
            Self::Moderate => 1,
            Self::WeakAbsent => 2,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CircularSearch {
    pub min_bins: usize,
    pub optimal_start: usize,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TimeRange95 {
    pub start_time: f64,
    pub end_time: f64,
    pub start_time_formatted: String,
    pub end_time_formatted: String,
    pub duration: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HourlyBin {
    pub bin: usize,
    pub hour: i32,
    pub activity: f64,
    #[serde(rename = "inCDIWindow")]
    pub in_cdi_window: bool,
    pub cumulative_percent: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CdiResult {
    pub cdi: f64,
    pub total_activity: f64,
    pub bins_to95_percent: usize,
    pub hours_to95_percent: f64,
    pub onset_bin: usize,
    pub onset_hour: f64,
    pub consolidation: Consolidation,
    pub consolidation_level: u8,
    pub hourly_data: Vec<HourlyBin>,
    pub period_hours: f64,
    pub consistent_start_bin: usize,
    pub time_range95_percent: TimeRange95,
    pub thresholds: ThresholdsOut,
    pub filter: FilterOut,
}

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThresholdsOut {
    pub strong: f64,
    pub moderate: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FilterOut {
    pub applied: bool,
    pub threshold: f64,
    pub filtered_total: f64,
    pub target95: f64,
}

#[derive(Clone, Copy, Debug)]
pub struct CdiOptions {
    pub resolution: u32,
    pub period_hours: f64,
    pub strong_threshold: f64,
    pub moderate_threshold: f64,
    pub apply_bottom5_filter: bool,
}

impl Default for CdiOptions {
    fn default() -> Self {
        Self {
            resolution: 30,
            period_hours: STANDARD_PERIOD_HOURS,
            strong_threshold: DEFAULT_STRONG_THRESHOLD,
            moderate_threshold: DEFAULT_MODERATE_THRESHOLD,
            apply_bottom5_filter: true,
        }
    }
}

pub fn format_clock_time(hours: f64) -> String {
    let hour = hours.floor();
    let minute = js_round((hours - hour) * 60.0);
    let mut h = hour as i32;
    let mut m = minute as i32;
    if m == 60 {
        m = 0;
        h += 1;
    }
    format!("{h:02}:{m:02}")
}

pub fn circular_cdi_search(filtered: &[f64], target95: f64) -> CircularSearch {
    let n = filtered.len();
    let mut min_bins = n;
    let mut optimal_start = 0usize;

    for start_bin in 0..n {
        let mut cumulative = 0.0;
        let mut bins_needed = 0usize;
        for i in 0..n {
            let bin_index = (start_bin + i) % n;
            cumulative += filtered[bin_index];
            bins_needed += 1;
            if cumulative >= target95 {
                break;
            }
        }
        if bins_needed < min_bins {
            min_bins = bins_needed;
            optimal_start = start_bin;
        }
    }

    CircularSearch {
        min_bins,
        optimal_start,
    }
}

fn is_bin_in_window(i: usize, optimal_start: usize, min_bins: usize, n: usize) -> bool {
    if min_bins >= n {
        return true;
    }
    let end_bin = optimal_start + min_bins;
    if end_bin <= n {
        i >= optimal_start && i < end_bin
    } else {
        i >= optimal_start || i < (end_bin % n)
    }
}

fn classify_consolidation(cdi: f64, strong_threshold: f64, moderate_threshold: f64) -> Consolidation {
    if cdi <= strong_threshold {
        Consolidation::Strong
    } else if cdi <= moderate_threshold {
        Consolidation::Moderate
    } else {
        Consolidation::WeakAbsent
    }
}

pub fn calculate_cdi(activity_data: &[f64], options: CdiOptions) -> Option<CdiResult> {
    if activity_data.is_empty() {
        return None;
    }

    let normalized = normalize_to_period(activity_data, options.resolution, options.period_hours);
    let total_activity: f64 = normalized.iter().sum();
    if total_activity == 0.0 {
        return None;
    }

    let (filtered, filter_threshold, filter_total, target95) = if options.apply_bottom5_filter {
        let r = apply_bottom5_percent_filter(&normalized);
        (r.filtered, r.threshold, r.total, r.target95)
    } else {
        (
            normalized.clone(),
            0.0,
            total_activity,
            total_activity * ACTIVITY_TARGET_FRACTION,
        )
    };

    let consistent_start_bin = find_consistent_activity_start(&normalized, 0.1);
    let search = circular_cdi_search(&filtered, target95);
    let n = normalized.len();
    let cdi = search.min_bins as f64 / n as f64;
    let start_time = (search.optimal_start as f64 * f64::from(options.resolution)) / 60.0;
    let end_time = ((search.optimal_start + search.min_bins) as f64 * f64::from(options.resolution)) / 60.0;
    let start_clock = start_time % 24.0;
    let end_clock = end_time % 24.0;
    let consolidation = classify_consolidation(cdi, options.strong_threshold, options.moderate_threshold);

    let mut hourly_data = Vec::with_capacity(n);
    let mut cum_sum = 0.0;
    for (i, &activity) in normalized.iter().enumerate() {
        let hour = ((i as f64 * f64::from(options.resolution)) / 60.0) % 24.0;
        let in_cdi_window = is_bin_in_window(i, search.optimal_start, search.min_bins, n);
        cum_sum += activity;
        hourly_data.push(HourlyBin {
            bin: i,
            hour: js_round(hour) as i32,
            activity,
            in_cdi_window,
            cumulative_percent: (cum_sum / total_activity) * 100.0,
        });
    }

    let duration = end_clock - start_clock
        + if end_clock < start_clock {
            options.period_hours
        } else {
            0.0
        };

    Some(CdiResult {
        cdi,
        total_activity,
        bins_to95_percent: search.min_bins,
        hours_to95_percent: (search.min_bins as f64 * f64::from(options.resolution)) / 60.0,
        onset_bin: search.optimal_start,
        onset_hour: start_clock,
        consolidation,
        consolidation_level: consolidation.level(),
        hourly_data,
        period_hours: options.period_hours,
        consistent_start_bin,
        time_range95_percent: TimeRange95 {
            start_time: start_clock,
            end_time: end_clock,
            start_time_formatted: format_clock_time(start_clock),
            end_time_formatted: format_clock_time(end_clock),
            duration,
        },
        thresholds: ThresholdsOut {
            strong: options.strong_threshold,
            moderate: options.moderate_threshold,
        },
        filter: FilterOut {
            applied: options.apply_bottom5_filter,
            threshold: filter_threshold,
            filtered_total: filter_total,
            target95,
        },
    })
}
