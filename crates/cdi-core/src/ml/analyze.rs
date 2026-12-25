//! Orchestrates offline ML analysis for a parsed activity recording.

use serde::{Deserialize, Serialize};

use crate::domain::{average_across_days, calculate_cdi, split_into_days, CdiOptions, CdiResult};

use super::artifact::{detect_artifacts, exclude_artifact_bins, ArtifactReport};
use super::clustering::{suggest_adaptive_thresholds, ThresholdSuggestion};
use super::features::{
    build_feature_export, extract_features, extract_per_day_features, ExtractedFeatures, FeatureExport, FeatureOptions,
    PerDayFeatures,
};
use super::longitudinal::{track_longitudinal, LongitudinalReport};
use super::pattern::{characterize_with_optional_supervised, PatternBundle};
use super::prng::DEFAULT_ML_SEED;
use super::supervised::SupervisedModel;

#[derive(Clone, Debug)]
pub struct MlAnalysisInput {
    pub activity: Vec<f64>,
    pub resolution: u32,
    pub n_days: u32,
    pub period_hours: f64,
    pub strong_threshold: f64,
    pub moderate_threshold: f64,
    pub excluded_bins: Vec<usize>,
    pub artifact_detection_enabled: bool,
    pub supervised_model: Option<SupervisedModel>,
    pub seed: u32,
}

impl Default for MlAnalysisInput {
    fn default() -> Self {
        Self {
            activity: Vec::new(),
            resolution: 30,
            n_days: 1,
            period_hours: 24.0,
            strong_threshold: crate::domain::DEFAULT_STRONG_THRESHOLD,
            moderate_threshold: crate::domain::DEFAULT_MODERATE_THRESHOLD,
            excluded_bins: Vec::new(),
            artifact_detection_enabled: false,
            supervised_model: None,
            seed: DEFAULT_ML_SEED,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MlAnalysis {
    pub artifacts: ArtifactReport,
    pub excluded_bins: Vec<usize>,
    pub raw_cdi: Option<CdiResult>,
    pub cleaned_cdi: Option<CdiResult>,
    pub cdi_delta: Option<f64>,
    pub features: ExtractedFeatures,
    pub per_day: Vec<PerDayFeatures>,
    pub clustering: ThresholdSuggestion,
    pub longitudinal: LongitudinalReport,
    pub pattern: PatternBundle,
    pub export_payload: FeatureExport,
}

pub fn run_ml_analysis(input: MlAnalysisInput) -> Result<MlAnalysis, crate::domain::DomainError> {
    let days = if input.n_days > 1 && input.activity.len() % input.n_days as usize == 0 {
        input.n_days
    } else {
        1
    };
    let day_series = if days > 1 {
        split_into_days(&input.activity, days)?
    } else {
        vec![input.activity.clone()]
    };

    let artifacts = detect_artifacts(&input.activity, input.resolution, Some(input.seed));

    let mut effective_exclude: Vec<usize> = Vec::new();
    if input.artifact_detection_enabled {
        if !input.excluded_bins.is_empty() {
            effective_exclude = input.excluded_bins.clone();
        } else {
            effective_exclude = artifacts
                .flags
                .iter()
                .enumerate()
                .filter_map(|(i, flag)| if *flag { Some(i) } else { None })
                .collect();
        }
    }

    let cleaned_activity = if effective_exclude.is_empty() {
        input.activity.clone()
    } else {
        exclude_artifact_bins(&input.activity, &effective_exclude)
    };

    let cdi_options = CdiOptions {
        resolution: input.resolution,
        period_hours: input.period_hours,
        strong_threshold: input.strong_threshold,
        moderate_threshold: input.moderate_threshold,
        apply_bottom5_filter: true,
    };

    let raw_profile = if days > 1 {
        average_across_days(&day_series)
    } else {
        input.activity.clone()
    };
    let raw_cdi = calculate_cdi(&raw_profile, cdi_options);

    let cleaned_days = if days > 1 {
        split_into_days(&cleaned_activity, days)?
    } else {
        vec![cleaned_activity.clone()]
    };
    let cleaned_profile = if days > 1 {
        average_across_days(&cleaned_days)
    } else {
        cleaned_activity.clone()
    };
    let cleaned_cdi = calculate_cdi(&cleaned_profile, cdi_options);

    let series_for_features = if input.artifact_detection_enabled {
        &cleaned_activity
    } else {
        &input.activity
    };
    let days_for_features = if input.artifact_detection_enabled {
        &cleaned_days
    } else {
        &day_series
    };

    let feat_opts = FeatureOptions {
        resolution: input.resolution,
        n_days: days,
        period_hours: input.period_hours,
        day_series: Some(days_for_features.clone()),
        cdi_result: if input.artifact_detection_enabled {
            cleaned_cdi.clone()
        } else {
            raw_cdi.clone()
        },
        strong_threshold: input.strong_threshold,
        moderate_threshold: input.moderate_threshold,
        use_average_for_cdi: true,
    };

    let aggregate = extract_features(series_for_features, feat_opts.clone());
    let per_day = extract_per_day_features(days_for_features, &feat_opts);
    let clustering = suggest_adaptive_thresholds(&per_day, Some(input.seed));
    let longitudinal = track_longitudinal(&per_day);
    let pattern = characterize_with_optional_supervised(&aggregate.features, input.supervised_model.as_ref());

    let export_payload = build_feature_export(
        Some(&aggregate),
        &per_day,
        serde_json::json!({
            "resolutionMinutes": input.resolution,
            "nDays": days,
            "periodHours": input.period_hours,
            "artifactDetectionEnabled": input.artifact_detection_enabled,
            "excludedBinCount": effective_exclude.len(),
        }),
    );

    let cdi_delta = match (&raw_cdi, &cleaned_cdi) {
        (Some(r), Some(c)) => Some(c.cdi - r.cdi),
        _ => None,
    };

    let mut excluded = effective_exclude;
    excluded.sort_unstable();

    Ok(MlAnalysis {
        artifacts,
        excluded_bins: excluded,
        raw_cdi,
        cleaned_cdi,
        cdi_delta,
        features: aggregate,
        per_day,
        clustering,
        longitudinal,
        pattern,
        export_payload,
    })
}
