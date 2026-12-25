//! Offline ML modules — pure Rust, deterministic, no network or Python runtime.

mod analyze;
mod artifact;
mod clustering;
mod features;
mod longitudinal;
mod pattern;
mod prng;
mod stats;
mod supervised;

pub use analyze::{run_ml_analysis, MlAnalysis, MlAnalysisInput};
pub use artifact::{detect_artifacts, exclude_artifact_bins, isolation_forest_scores, ArtifactReport};
pub use clustering::{kmeans, suggest_adaptive_thresholds, KMeansResult, ThresholdSuggestion, CLUSTER_LABELS};
pub use features::{
    build_feature_export, circadian_bimodality_score, circular_mean_and_r, count_activity_peaks, extract_features,
    extract_per_day_features, features_to_row, interdaily_stability, intradaily_variability, low_activity_noise_ratio,
    rows_to_csv, CircadianFeatures, ExtractedFeatures, FeatureMeta, FeatureOptions, PerDayFeatures,
    FEATURE_DESCRIPTIONS, FEATURE_NAMES,
};
pub use longitudinal::{cusum_change_points, track_longitudinal, LongitudinalReport, MIN_LONGITUDINAL_DAYS};
pub use pattern::{
    characterize_pattern, characterize_with_optional_supervised, PatternCharacterization, PATTERN_LABELS,
    UNSUPERVISED_DISCLAIMER,
};
pub use prng::{Mulberry32, DEFAULT_ML_SEED};
pub use supervised::{infer_supervised, load_supervised_model, SupervisedInference, SupervisedModel};
