//! Circadian feature extraction matching `ml/feature_schema.json` v1.0.

use serde::{Deserialize, Serialize};

use crate::domain::{
    apply_bottom5_percent_filter, autocorrelation_peak, calculate_cdi, split_into_days, CdiOptions, CdiResult,
    FEATURE_SCHEMA_VERSION, STANDARD_PERIOD_HOURS,
};

use super::stats::{mean, sum};

pub const FEATURE_NAMES: [&str; 10] = [
    "cdi",
    "acrophaseHours",
    "resultantLengthR",
    "interdailyStability",
    "intradailyVariability",
    "bimodalityScore",
    "peakCount",
    "autocorrelationPeak",
    "detectedPeriodHours",
    "lowActivityNoiseRatio",
];

pub const FEATURE_DESCRIPTIONS: [(&str, &str); 10] = [
    ("cdi", "Circadian Duration Index (0–1, lower = stronger consolidation)"),
    ("acrophaseHours", "Circular mean activity time (hours, 0–24)"),
    (
        "resultantLengthR",
        "Circular resultant length R (0–1, higher = more concentrated phase)",
    ),
    (
        "interdailyStability",
        "Interdaily stability IS (multi-day only; null if < 2 days)",
    ),
    (
        "intradailyVariability",
        "Intradaily variability IV (higher = more fragmented)",
    ),
    (
        "bimodalityScore",
        "Circadian time-domain bimodality (0–1; two comparable bouts ≥ 6 h apart)",
    ),
    ("peakCount", "Number of distinct activity peaks in the circadian cycle"),
    (
        "autocorrelationPeak",
        "Peak ClockLab-compatible autocorrelation in the 20–28 h range",
    ),
    ("detectedPeriodHours", "Period (hours) at the autocorrelation peak"),
    (
        "lowActivityNoiseRatio",
        "Fraction of total activity removed by bottom 5% filtering",
    ),
];

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CircadianFeatures {
    pub cdi: Option<f64>,
    pub acrophase_hours: f64,
    pub circular_mean_hours: f64,
    pub resultant_length_r: f64,
    pub interdaily_stability: Option<f64>,
    pub intradaily_variability: f64,
    pub bimodality_score: f64,
    pub peak_count: f64,
    pub autocorrelation_peak: f64,
    pub detected_period_hours: f64,
    pub low_activity_noise_ratio: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureMeta {
    pub n_days: u32,
    pub n_bins: usize,
    pub resolution_minutes: u32,
    pub period_hours: f64,
    pub total_activity: f64,
    pub consolidation: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractedFeatures {
    pub schema_version: String,
    pub features: CircadianFeatures,
    pub vector: Vec<serde_json::Value>,
    pub meta: FeatureMeta,
    pub cdi_result: Option<CdiResult>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PerDayFeatures {
    pub day_index: usize,
    pub day_number: u32,
    #[serde(flatten)]
    pub extracted: ExtractedFeatures,
}

pub fn circular_mean_and_r(activity: &[f64], period_hours: f64) -> (f64, f64) {
    let total = sum(activity);
    if total <= 0.0 || activity.is_empty() {
        return (0.0, 0.0);
    }
    let n = activity.len() as f64;
    let mut c = 0.0;
    let mut s = 0.0;
    for (i, &a) in activity.iter().enumerate() {
        let theta = 2.0 * std::f64::consts::PI * i as f64 / n;
        c += a * theta.cos();
        s += a * theta.sin();
    }
    let r = (c * c + s * s).sqrt() / total;
    let mut angle = s.atan2(c);
    if angle < 0.0 {
        angle += 2.0 * std::f64::consts::PI;
    }
    let acrophase_hours = (angle / (2.0 * std::f64::consts::PI)) * period_hours;
    (acrophase_hours, r)
}

pub fn interdaily_stability(day_series: &[Vec<f64>]) -> Option<f64> {
    if day_series.len() < 2 {
        return None;
    }
    let p = day_series[0].len();
    if p == 0 {
        return None;
    }
    let flat: Vec<f64> = day_series.iter().flatten().copied().collect();
    let n = flat.len() as f64;
    let grand = mean(&flat);
    let denom: f64 = flat
        .iter()
        .map(|x| {
            let d = x - grand;
            d * d
        })
        .sum();
    if denom == 0.0 {
        return Some(1.0);
    }
    let mut num = 0.0;
    for h in 0..p {
        let hour_sum: f64 = day_series.iter().map(|d| d[h]).sum();
        let mh = hour_sum / day_series.len() as f64;
        let d = mh - grand;
        num += d * d;
    }
    Some((n * num) / (p as f64 * denom))
}

pub fn intradaily_variability(activity: &[f64]) -> f64 {
    let n = activity.len();
    if n < 2 {
        return 0.0;
    }
    let m = mean(activity);
    let denom: f64 = activity
        .iter()
        .map(|x| {
            let d = x - m;
            d * d
        })
        .sum();
    if denom == 0.0 {
        return 0.0;
    }
    let mut diff_sq = 0.0;
    for i in 0..n - 1 {
        let d = activity[i + 1] - activity[i];
        diff_sq += d * d;
    }
    (n as f64 * diff_sq) / ((n as f64 - 1.0) * denom)
}

fn smooth_circular(activity: &[f64]) -> Vec<f64> {
    let n = activity.len();
    activity
        .iter()
        .enumerate()
        .map(|(i, _)| {
            let prev = activity[(i + n - 1) % n];
            let next = activity[(i + 1) % n];
            (prev + activity[i] + next) / 3.0
        })
        .collect()
}

#[derive(Clone, Copy, Debug)]
pub struct Peak {
    pub index: usize,
    pub value: f64,
}

pub fn find_activity_peaks(activity: &[f64], min_prominence_fraction: f64) -> Vec<Peak> {
    let n = activity.len();
    if n < 3 {
        return Vec::new();
    }
    let smoothed = smooth_circular(activity);
    let max_val = smoothed.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    if max_val <= 0.0 {
        return Vec::new();
    }
    let prominence = max_val * min_prominence_fraction;
    let mut peaks = Vec::new();
    for i in 0..n {
        let prev = smoothed[(i + n - 1) % n];
        let next = smoothed[(i + 1) % n];
        if smoothed[i] >= prominence && smoothed[i] >= next && smoothed[i] > prev {
            peaks.push(Peak {
                index: i,
                value: smoothed[i],
            });
        }
    }
    peaks
}

pub fn count_activity_peaks(activity: &[f64], min_prominence_fraction: f64) -> usize {
    find_activity_peaks(activity, min_prominence_fraction).len()
}

pub fn circadian_bimodality_score(activity: &[f64]) -> f64 {
    let mut peaks = find_activity_peaks(activity, 0.15);
    if peaks.len() < 2 {
        return 0.0;
    }
    peaks.sort_by(|a, b| b.value.partial_cmp(&a.value).unwrap_or(std::cmp::Ordering::Equal));
    let n = activity.len();
    let mut sep = (peaks[0].index as i32 - peaks[1].index as i32).unsigned_abs() as usize;
    sep = sep.min(n - sep);
    let sep_hours = (sep as f64 / n as f64) * 24.0;
    if sep_hours < 6.0 {
        return 0.0;
    }
    let height_ratio = if peaks[0].value > 0.0 {
        peaks[1].value / peaks[0].value
    } else {
        0.0
    };
    height_ratio * (sep_hours / 12.0).min(1.0)
}

pub fn low_activity_noise_ratio(activity: &[f64]) -> f64 {
    let total = sum(activity);
    if total <= 0.0 {
        return 0.0;
    }
    let filtered_total = apply_bottom5_percent_filter(activity).total;
    (total - filtered_total) / total
}

fn mean_profile(day_series: &[Vec<f64>]) -> Vec<f64> {
    crate::domain::average_across_days(day_series)
}

fn nullable_number(value: Option<f64>) -> serde_json::Value {
    match value {
        Some(v) if v.is_finite() => serde_json::json!(v),
        Some(_) | None => serde_json::Value::String(String::new()),
    }
}

#[derive(Clone, Debug)]
pub struct FeatureOptions {
    pub resolution: u32,
    pub n_days: u32,
    pub period_hours: f64,
    pub day_series: Option<Vec<Vec<f64>>>,
    pub cdi_result: Option<CdiResult>,
    pub strong_threshold: f64,
    pub moderate_threshold: f64,
    pub use_average_for_cdi: bool,
}

impl Default for FeatureOptions {
    fn default() -> Self {
        Self {
            resolution: 30,
            n_days: 1,
            period_hours: STANDARD_PERIOD_HOURS,
            day_series: None,
            cdi_result: None,
            strong_threshold: crate::domain::DEFAULT_STRONG_THRESHOLD,
            moderate_threshold: crate::domain::DEFAULT_MODERATE_THRESHOLD,
            use_average_for_cdi: true,
        }
    }
}

pub fn extract_features(activity: &[f64], options: FeatureOptions) -> ExtractedFeatures {
    let mut day_series = options.day_series.clone();
    if day_series.is_none() && options.n_days > 1 && activity.len() % options.n_days as usize == 0 {
        day_series = split_into_days(activity, options.n_days).ok();
    }

    let series_for_cdi: Vec<f64> = if let Some(ref days) = day_series {
        if days.len() > 1 && options.use_average_for_cdi {
            mean_profile(days)
        } else {
            activity.to_vec()
        }
    } else {
        activity.to_vec()
    };

    let cdi_result = options.cdi_result.clone().or_else(|| {
        calculate_cdi(
            &series_for_cdi,
            CdiOptions {
                resolution: options.resolution,
                period_hours: options.period_hours,
                strong_threshold: options.strong_threshold,
                moderate_threshold: options.moderate_threshold,
                apply_bottom5_filter: true,
            },
        )
    });

    let profile = series_for_cdi.as_slice();
    let (acrophase, r) = circular_mean_and_r(profile, options.period_hours);
    let iv_series: Vec<f64> = if options.n_days > 1 {
        if let Some(ref days) = day_series {
            days.iter().flatten().copied().collect()
        } else {
            profile.to_vec()
        }
    } else {
        profile.to_vec()
    };
    let iv = intradaily_variability(&iv_series);
    let is = day_series.as_ref().and_then(|d| interdaily_stability(d));
    let bimodality_score = circadian_bimodality_score(profile);
    let peak_count = count_activity_peaks(profile, 0.15) as f64;
    let auto_series: Vec<f64> = if options.n_days > 1 {
        if let Some(ref days) = day_series {
            days.iter().flatten().copied().collect()
        } else {
            profile.to_vec()
        }
    } else {
        profile.to_vec()
    };
    let (period_hours, peak, _) = autocorrelation_peak(&auto_series, options.resolution, None, None);
    let noise = low_activity_noise_ratio(profile);

    let features = CircadianFeatures {
        cdi: cdi_result.as_ref().map(|r| r.cdi),
        acrophase_hours: acrophase,
        circular_mean_hours: acrophase,
        resultant_length_r: r,
        interdaily_stability: is,
        intradaily_variability: iv,
        bimodality_score,
        peak_count,
        autocorrelation_peak: peak,
        detected_period_hours: period_hours,
        low_activity_noise_ratio: noise,
    };

    let vector = vec![
        nullable_number(features.cdi),
        nullable_number(Some(features.acrophase_hours)),
        nullable_number(Some(features.resultant_length_r)),
        nullable_number(features.interdaily_stability),
        nullable_number(Some(features.intradaily_variability)),
        nullable_number(Some(features.bimodality_score)),
        nullable_number(Some(features.peak_count)),
        nullable_number(Some(features.autocorrelation_peak)),
        nullable_number(Some(features.detected_period_hours)),
        nullable_number(Some(features.low_activity_noise_ratio)),
    ];

    ExtractedFeatures {
        schema_version: FEATURE_SCHEMA_VERSION.to_string(),
        features: features.clone(),
        vector,
        meta: FeatureMeta {
            n_days: options.n_days,
            n_bins: profile.len(),
            resolution_minutes: options.resolution,
            period_hours: options.period_hours,
            total_activity: cdi_result
                .as_ref()
                .map(|r| r.total_activity)
                .unwrap_or_else(|| sum(profile)),
            consolidation: cdi_result.as_ref().map(|r| r.consolidation.as_str().to_string()),
        },
        cdi_result,
    }
}

pub fn extract_per_day_features(day_series: &[Vec<f64>], options: &FeatureOptions) -> Vec<PerDayFeatures> {
    day_series
        .iter()
        .enumerate()
        .map(|(index, day)| {
            let extracted = extract_features(
                day,
                FeatureOptions {
                    resolution: options.resolution,
                    n_days: 1,
                    period_hours: options.period_hours,
                    day_series: None,
                    cdi_result: None,
                    strong_threshold: options.strong_threshold,
                    moderate_threshold: options.moderate_threshold,
                    use_average_for_cdi: true,
                },
            );
            PerDayFeatures {
                day_index: index,
                day_number: (index + 1) as u32,
                extracted,
            }
        })
        .collect()
}

pub fn features_to_row(extracted: &ExtractedFeatures) -> serde_json::Map<String, serde_json::Value> {
    let f = &extracted.features;
    let mut row = serde_json::Map::new();
    let pairs: [(&str, Option<f64>); 10] = [
        ("cdi", f.cdi),
        ("acrophaseHours", Some(f.acrophase_hours)),
        ("resultantLengthR", Some(f.resultant_length_r)),
        ("interdailyStability", f.interdaily_stability),
        ("intradailyVariability", Some(f.intradaily_variability)),
        ("bimodalityScore", Some(f.bimodality_score)),
        ("peakCount", Some(f.peak_count)),
        ("autocorrelationPeak", Some(f.autocorrelation_peak)),
        ("detectedPeriodHours", Some(f.detected_period_hours)),
        ("lowActivityNoiseRatio", Some(f.low_activity_noise_ratio)),
    ];
    for (name, value) in pairs {
        row.insert(
            name.to_string(),
            match value {
                Some(v) => serde_json::json!(v),
                None => serde_json::Value::String(String::new()),
            },
        );
    }
    row
}

pub fn rows_to_csv(rows: &[serde_json::Map<String, serde_json::Value>]) -> String {
    if rows.is_empty() {
        return String::new();
    }
    let columns: Vec<String> = rows[0].keys().cloned().collect();
    let mut lines = vec![columns.join(",")];
    for row in rows {
        let line = columns
            .iter()
            .map(|col| {
                let v = row.get(col).cloned().unwrap_or(serde_json::Value::Null);
                match v {
                    serde_json::Value::Null => String::new(),
                    serde_json::Value::String(s) => {
                        if s.contains(['"', ',', '\n']) {
                            format!("\"{}\"", s.replace('"', "\"\""))
                        } else {
                            s
                        }
                    }
                    other => {
                        let s = match other {
                            serde_json::Value::Number(n) => n.to_string(),
                            serde_json::Value::Bool(b) => b.to_string(),
                            rest => rest.to_string(),
                        };
                        if s.contains(['"', ',', '\n']) {
                            format!("\"{}\"", s.replace('"', "\"\""))
                        } else {
                            s
                        }
                    }
                }
            })
            .collect::<Vec<_>>()
            .join(",");
        lines.push(line);
    }
    lines.join("\n")
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureExport {
    pub schema_version: String,
    pub feature_names: Vec<String>,
    pub feature_descriptions: serde_json::Value,
    pub meta: serde_json::Value,
    pub rows: Vec<serde_json::Map<String, serde_json::Value>>,
    pub csv: String,
}

pub fn build_feature_export(
    aggregate: Option<&ExtractedFeatures>,
    per_day: &[PerDayFeatures],
    meta: serde_json::Value,
) -> FeatureExport {
    let mut rows = Vec::new();
    if let Some(agg) = aggregate {
        let mut row = features_to_row(agg);
        row.insert("record".into(), serde_json::json!("aggregate"));
        row.insert("day".into(), serde_json::json!(""));
        row.insert("label".into(), serde_json::json!(""));
        rows.push(row);
    }
    for day in per_day {
        let mut row = features_to_row(&day.extracted);
        row.insert("record".into(), serde_json::json!("day"));
        row.insert("day".into(), serde_json::json!(day.day_number));
        row.insert("label".into(), serde_json::json!(""));
        rows.push(row);
    }
    let descriptions: serde_json::Map<String, serde_json::Value> = FEATURE_DESCRIPTIONS
        .iter()
        .map(|(k, v)| ((*k).to_string(), serde_json::json!(v)))
        .collect();
    let csv = rows_to_csv(&rows);
    FeatureExport {
        schema_version: FEATURE_SCHEMA_VERSION.to_string(),
        feature_names: FEATURE_NAMES.iter().map(|s| (*s).to_string()).collect(),
        feature_descriptions: serde_json::Value::Object(descriptions),
        meta,
        rows,
        csv,
    }
}
