//! Typed analysis commands (Tauri IPC / WASM JSON).

use serde::{Deserialize, Serialize};

use crate::domain::{
    calculate_cdi, detect_circadian_period, get_effective_hour_shift, js_round, parse_multi_day_data,
    select_effective_period, should_auto_phase_shift, CdiOptions, CdiResult, DomainError, PhaseShiftConfig,
    ThresholdCalibration, ThresholdsOut,
};
use crate::ml::{
    detect_artifacts, infer_supervised, load_supervised_model, run_ml_analysis, CircadianFeatures, MlAnalysis,
    MlAnalysisInput, SupervisedInference, SupervisedModel, DEFAULT_ML_SEED,
};

use super::csv::{parse_activity_input, ParsedActivity, SAMPLE_CSV};

const fn app_version() -> &'static str {
    env!("CARGO_PKG_VERSION")
}

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeRequest {
    #[serde(default)]
    pub csv_text: Option<String>,
    #[serde(default)]
    pub manual_text: Option<String>,
    #[serde(default)]
    pub activity: Option<Vec<f64>>,
    #[serde(default)]
    pub input_kind: Option<String>,
    #[serde(default)]
    pub resolution_minutes: Option<u32>,
    #[serde(default)]
    pub n_days: Option<u32>,
    #[serde(default)]
    pub period_hours: Option<f64>,
    #[serde(default)]
    pub strong_threshold: Option<f64>,
    #[serde(default)]
    pub moderate_threshold: Option<f64>,
    /// `None` lets the engine auto-enable phase shift for high-confidence non-24h periods.
    #[serde(default)]
    pub enable_period_lengthening: Option<bool>,
    #[serde(default)]
    pub auto_calculate_shift: bool,
    /// When omitted, auto non-24h period detection is on.
    #[serde(default)]
    pub auto_non24_period: Option<bool>,
    #[serde(default)]
    pub enable_custom_period: bool,
    #[serde(default)]
    pub hour_shift_per_day: f64,
    #[serde(default)]
    pub artifact_detection_enabled: bool,
    #[serde(default)]
    pub excluded_bins: Option<Vec<usize>>,
    #[serde(default)]
    pub supervised_model: Option<serde_json::Value>,
    #[serde(default)]
    pub seed: Option<u32>,
    #[serde(default)]
    pub load_sample: bool,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AnalyzeResponse {
    pub version: String,
    pub parsed: ParsedActivity,
    pub processed: Vec<f64>,
    pub resolution: u32,
    pub n_days: u32,
    pub period_hours: f64,
    pub detected_period: Option<crate::domain::DetectedPeriod>,
    pub period_mode: String,
    pub phase_shift_applied: bool,
    pub phase_shift_auto: bool,
    pub cdi: Option<CdiResult>,
    pub ml: MlAnalysis,
    pub thresholds: ThresholdsOut,
}

fn load_optional_model(value: Option<&serde_json::Value>) -> Result<Option<SupervisedModel>, DomainError> {
    match value {
        Some(v) if !v.is_null() => Ok(Some(load_supervised_model(v)?)),
        _ => Ok(None),
    }
}

fn resolve_activity(request: &AnalyzeRequest) -> Result<ParsedActivity, DomainError> {
    if request.load_sample {
        return parse_activity_input(SAMPLE_CSV, "csv");
    }
    if let Some(activity) = &request.activity {
        if activity.is_empty() {
            return Err(DomainError::invalid("Please provide valid activity data"));
        }
        let detection = crate::domain::detect_days_from_data(activity).map(super::csv::DayDetectionDto::from);
        return Ok(ParsedActivity {
            activity: activity.clone(),
            detection,
        });
    }
    if let Some(csv) = &request.csv_text {
        if request.input_kind.as_deref() != Some("manual") {
            return parse_activity_input(csv, "csv");
        }
    }
    if let Some(manual) = &request.manual_text {
        return parse_activity_input(manual, "manual");
    }
    if let Some(csv) = &request.csv_text {
        return parse_activity_input(csv, "csv");
    }
    Err(DomainError::invalid("Please provide valid activity data"))
}

pub fn analyze_activity(request: AnalyzeRequest) -> Result<AnalyzeResponse, DomainError> {
    let parsed = resolve_activity(&request)?;
    let concatenated = parsed.activity.clone();

    let mut resolution = request
        .resolution_minutes
        .or_else(|| parsed.detection.as_ref().map(|d| d.resolution))
        .unwrap_or(30);
    let mut n_days = request
        .n_days
        .or_else(|| parsed.detection.as_ref().map(|d| d.days))
        .unwrap_or(1);

    if concatenated.len() % n_days as usize != 0 {
        if let Some(det) = &parsed.detection {
            n_days = det.days;
            resolution = det.resolution;
        } else {
            n_days = 1;
        }
    }

    let strong = request
        .strong_threshold
        .unwrap_or(crate::domain::DEFAULT_STRONG_THRESHOLD);
    let moderate = request
        .moderate_threshold
        .unwrap_or(crate::domain::DEFAULT_MODERATE_THRESHOLD);
    let _ = ThresholdCalibration::try_new(strong, moderate)?;

    let period_hours = request.period_hours.unwrap_or(24.0);
    let multi_day = n_days > 1;

    // ClockLab peak on the unshifted daily profile (matches v3.3.0: 3-day sample → 22.0h, r≈0.496).
    let unshifted = if multi_day {
        parse_multi_day_data(&concatenated, n_days, false, 0)?
    } else {
        concatenated.clone()
    };
    let detected_period = if unshifted.is_empty() {
        None
    } else {
        detect_circadian_period(&unshifted, resolution, None, None, None)
    };
    let auto_enabled = request.auto_non24_period.unwrap_or(true);
    let (effective_period, period_mode) = select_effective_period(
        detected_period.as_ref(),
        n_days,
        auto_enabled,
        request.enable_custom_period,
        period_hours,
    );
    let auto_phase = should_auto_phase_shift(detected_period.as_ref(), n_days, auto_enabled, period_mode);
    let (apply_phase, phase_shift_auto) = match request.enable_period_lengthening {
        Some(explicit) => (explicit, false),
        None => (auto_phase, auto_phase),
    };

    let mut processed = concatenated.clone();
    if multi_day {
        let bins_per_hour = 60.0 / f64::from(resolution);
        let effective_shift = get_effective_hour_shift(&PhaseShiftConfig {
            auto_calculate_shift: request.auto_calculate_shift,
            custom_period: effective_period,
            hour_shift_per_day: request.hour_shift_per_day,
        });
        let shift_bins = js_round(effective_shift * bins_per_hour) as i32;
        processed = parse_multi_day_data(&concatenated, n_days, apply_phase, shift_bins)?;
    }

    let cdi = calculate_cdi(
        &processed,
        CdiOptions {
            resolution,
            period_hours: effective_period,
            strong_threshold: strong,
            moderate_threshold: moderate,
            apply_bottom5_filter: true,
        },
    );

    let model = load_optional_model(request.supervised_model.as_ref())?;
    let ml = run_ml_analysis(MlAnalysisInput {
        activity: concatenated.clone(),
        resolution,
        n_days,
        period_hours: effective_period,
        strong_threshold: strong,
        moderate_threshold: moderate,
        excluded_bins: request.excluded_bins.clone().unwrap_or_default(),
        artifact_detection_enabled: request.artifact_detection_enabled,
        supervised_model: model,
        seed: request.seed.unwrap_or(DEFAULT_ML_SEED),
    })?;

    Ok(AnalyzeResponse {
        version: app_version().to_string(),
        parsed,
        processed,
        resolution,
        n_days,
        period_hours: effective_period,
        detected_period,
        period_mode: period_mode.to_string(),
        phase_shift_applied: apply_phase,
        phase_shift_auto,
        cdi,
        ml,
        thresholds: ThresholdsOut { strong, moderate },
    })
}

pub fn detect_artifacts_command(request: AnalyzeRequest) -> Result<crate::ml::ArtifactReport, DomainError> {
    let parsed = resolve_activity(&request)?;
    let resolution = request
        .resolution_minutes
        .or_else(|| parsed.detection.as_ref().map(|d| d.resolution))
        .unwrap_or(30);
    Ok(detect_artifacts(
        &parsed.activity,
        resolution,
        Some(request.seed.unwrap_or(DEFAULT_ML_SEED)),
    ))
}

pub fn suggest_thresholds(request: AnalyzeRequest) -> Result<crate::ml::ThresholdSuggestion, DomainError> {
    let analysis = analyze_activity(request)?;
    Ok(analysis.ml.clustering)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SupervisedEvalRequest {
    pub model: serde_json::Value,
    pub features: CircadianFeatures,
}

pub fn evaluate_supervised_model(
    model: &serde_json::Value,
    features: &CircadianFeatures,
) -> Result<SupervisedInference, DomainError> {
    let loaded = load_supervised_model(model)?;
    infer_supervised(&loaded, features)
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportReport {
    pub version: String,
    pub timestamp: String,
    pub cdi: Option<CdiResult>,
    pub resolution: u32,
    pub n_days: u32,
    pub period_hours: f64,
    pub detected_period: Option<crate::domain::DetectedPeriod>,
    pub period_mode: String,
    pub thresholds: ThresholdsOut,
    pub ml: serde_json::Value,
}

pub fn export_report(response: &AnalyzeResponse) -> ExportReport {
    ExportReport {
        version: response.version.clone(),
        timestamp: String::new(),
        cdi: response.cdi.clone(),
        resolution: response.resolution,
        n_days: response.n_days,
        period_hours: response.period_hours,
        detected_period: response.detected_period.clone(),
        period_mode: response.period_mode.clone(),
        thresholds: response.thresholds,
        ml: serde_json::to_value(&response.ml).unwrap_or(serde_json::Value::Null),
    }
}
