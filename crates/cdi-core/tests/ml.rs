use cdi_core::ml::{
    characterize_pattern, cusum_change_points, detect_artifacts, extract_features, infer_supervised, kmeans,
    load_supervised_model, suggest_adaptive_thresholds, track_longitudinal, CircadianFeatures, PerDayFeatures,
    FEATURE_NAMES,
};
use cdi_core::{apply_bottom5_percent_filter, calculate_cdi, CdiOptions};

use cdi_core::ml::{ExtractedFeatures, FeatureMeta, FeatureOptions};

fn nocturnal_day(bins: usize, bout_bins: usize, start: usize, high: f64, low: f64) -> Vec<f64> {
    let mut data = vec![low; bins];
    for i in 0..bout_bins {
        data[(start + i) % bins] = high;
    }
    data
}

fn diurnal_day() -> Vec<f64> {
    let mut data = vec![1.0; 48];
    for i in 0..16 {
        data[(20 + i) % 48] = 50.0;
    }
    data
}

fn arrhythmic_day() -> Vec<f64> {
    (0..48)
        .map(|i| 8.0 + ((i * 7) % 11) as f64 + ((i * 3) % 5) as f64)
        .collect()
}

fn per_day_from_features(day_number: u32, features: CircadianFeatures) -> PerDayFeatures {
    PerDayFeatures {
        day_index: day_number as usize - 1,
        day_number,
        extracted: ExtractedFeatures {
            schema_version: "1.0".into(),
            features,
            vector: vec![],
            meta: FeatureMeta {
                n_days: 1,
                n_bins: 48,
                resolution_minutes: 30,
                period_hours: 24.0,
                total_activity: 0.0,
                consolidation: None,
            },
            cdi_result: None,
        },
    }
}

fn feat(cdi: f64, r: f64, iv: f64, bc: f64, acro: f64) -> CircadianFeatures {
    CircadianFeatures {
        cdi: Some(cdi),
        acrophase_hours: acro,
        circular_mean_hours: acro,
        resultant_length_r: r,
        interdaily_stability: None,
        intradaily_variability: iv,
        bimodality_score: bc,
        peak_count: 1.0,
        autocorrelation_peak: 0.5,
        detected_period_hours: 24.0,
        low_activity_noise_ratio: 0.01,
    }
}

#[test]
fn feature_schema_bounded_metrics() {
    let activity = nocturnal_day(48, 16, 36, 50.0, 1.0);
    let extracted = extract_features(
        &activity,
        FeatureOptions {
            resolution: 30,
            n_days: 1,
            period_hours: 24.0,
            ..FeatureOptions::default()
        },
    );
    assert_eq!(extracted.schema_version, "1.0");
    assert_eq!(FEATURE_NAMES.len(), 10);
    assert_eq!(extracted.vector.len(), FEATURE_NAMES.len());
    assert!((extracted.features.cdi.unwrap() - 0.333).abs() < 5e-4);
    assert!(extracted.features.resultant_length_r > 0.0);
    assert!(extracted.features.resultant_length_r <= 1.0);
    assert!(extracted.features.acrophase_hours >= 0.0);
    assert!(extracted.features.acrophase_hours < 24.0);
    assert!(extracted.features.intradaily_variability > 0.0);
    assert!(extracted.features.interdaily_stability.is_none());
    assert!(extracted.features.low_activity_noise_ratio >= 0.0);
    assert!(extracted.features.low_activity_noise_ratio <= 1.0);
    assert!(extracted.features.detected_period_hours >= 20.0);
}

#[test]
fn feature_names_match_python_schema_v1() {
    let raw = include_str!("../../../ml/feature_schema.json");
    let schema: serde_json::Value = serde_json::from_str(raw).expect("feature_schema.json");
    assert_eq!(schema["schemaVersion"].as_str(), Some("1.0"));
    let names: Vec<&str> = schema["featureNames"]
        .as_array()
        .expect("featureNames")
        .iter()
        .map(|v| v.as_str().expect("name"))
        .collect();
    assert_eq!(names, FEATURE_NAMES);
}

#[test]
fn interdaily_stability_multi_day() {
    let days = vec![
        nocturnal_day(48, 16, 36, 50.0, 1.0),
        nocturnal_day(48, 16, 36, 50.0, 1.0),
        nocturnal_day(48, 16, 36, 50.0, 1.0),
    ];
    let flat: Vec<f64> = days.iter().flatten().copied().collect();
    let extracted = extract_features(
        &flat,
        FeatureOptions {
            resolution: 30,
            n_days: 3,
            day_series: Some(days),
            ..FeatureOptions::default()
        },
    );
    assert!(extracted.features.interdaily_stability.is_some());
    assert!(extracted.features.interdaily_stability.unwrap() > 0.5);
}

#[test]
fn artifact_flags_sensor_spike() {
    let mut activity = nocturnal_day(48, 16, 36, 50.0, 1.0);
    let spike_bin = 10;
    activity[spike_bin] = 5000.0;
    let report = detect_artifacts(&activity, 30, Some(42));
    assert!(report.bins[spike_bin].flagged);
    let kind = report.bins[spike_bin].kind.clone().unwrap_or_default();
    assert!(kind.contains("spike") || kind.contains("anomaly"));
    assert!(report.flagged_count >= 1);
    let filtered = apply_bottom5_percent_filter(&activity);
    assert!(filtered.filtered[spike_bin] > 0.0);
}

#[test]
fn artifact_flags_active_phase_dropout() {
    let mut activity = nocturnal_day(48, 16, 36, 50.0, 1.0);
    activity[38..=42].fill(0.0);
    let report = detect_artifacts(&activity, 30, Some(42));
    let flagged: Vec<usize> = (38..=42).filter(|&i| report.bins[i].flagged).collect();
    assert!(flagged.len() >= 3);
}

#[test]
fn kmeans_threshold_order() {
    let rows = vec![
        per_day_from_features(1, feat(0.20, 0.85, 0.4, 0.3, 0.0)),
        per_day_from_features(2, feat(0.22, 0.80, 0.5, 0.28, 1.0)),
        per_day_from_features(3, feat(0.25, 0.78, 0.45, 0.31, 23.0)),
        per_day_from_features(4, feat(0.50, 0.45, 1.1, 0.5, 4.0)),
        per_day_from_features(5, feat(0.52, 0.42, 1.2, 0.48, 5.0)),
        per_day_from_features(6, feat(0.48, 0.40, 1.0, 0.52, 6.0)),
        per_day_from_features(7, feat(0.82, 0.15, 2.0, 0.4, 12.0)),
        per_day_from_features(8, feat(0.78, 0.12, 1.8, 0.38, 11.0)),
        per_day_from_features(9, feat(0.85, 0.10, 2.2, 0.41, 13.0)),
    ];
    let result = suggest_adaptive_thresholds(&rows, Some(42));
    assert!(result.ok);
    let suggested = result.suggested.unwrap();
    assert!(suggested.strong > 0.0);
    assert!(suggested.strong < suggested.moderate);
    assert!(suggested.moderate <= 1.0);
    assert_eq!(result.clusters[0].name, "Strong");
}

#[test]
fn seeded_kmeans_is_deterministic() {
    let points = vec![
        vec![0.0, 0.0],
        vec![0.1, 0.1],
        vec![0.2, 0.0],
        vec![5.0, 5.0],
        vec![5.1, 4.9],
        vec![4.8, 5.2],
        vec![10.0, 0.0],
        vec![10.2, 0.1],
        vec![9.8, -0.1],
    ];
    let a = kmeans(&points, 3, 7, 50);
    let b = kmeans(&points, 3, 7, 50);
    assert_eq!(a.labels, b.labels);
}

#[test]
fn clustering_notice_when_few_days() {
    let rows = vec![
        per_day_from_features(1, feat(0.3, 0.7, 0.5, 0.3, 0.0)),
        per_day_from_features(2, feat(0.4, 0.6, 0.6, 0.3, 1.0)),
    ];
    let result = suggest_adaptive_thresholds(&rows, None);
    assert!(!result.ok);
    assert!(result.notice.unwrap().to_ascii_lowercase().contains("at least 3"));
    assert!(result.suggested.is_none());
}

#[test]
fn cusum_detects_disruption() {
    let series = vec![0.30, 0.31, 0.29, 0.30, 0.28, 0.31, 0.70, 0.72, 0.68, 0.71];
    let cusum = cusum_change_points(&series);
    assert!(!cusum.change_points.is_empty());
    let first = &cusum.change_points[0];
    assert!(first.index >= 5);
    assert_eq!(first.direction, "increase");
}

#[test]
fn longitudinal_recovery_slope() {
    let per_day = vec![
        per_day_from_features(1, feat(0.70, 0.2, 1.0, 0.2, 0.0)),
        per_day_from_features(2, feat(0.55, 0.3, 0.9, 0.2, 0.2)),
        per_day_from_features(3, feat(0.40, 0.4, 0.8, 0.2, 0.1)),
        per_day_from_features(4, feat(0.28, 0.5, 0.7, 0.2, 0.0)),
    ];
    let tracking = track_longitudinal(&per_day);
    assert!(tracking.ok);
    assert!(tracking.slope.unwrap() < 0.0);
    assert_eq!(tracking.trend.as_deref(), Some("recovery"));
    assert!(!track_longitudinal(&per_day[..2]).ok);
}

#[test]
fn unsupervised_nocturnal_label() {
    let extracted = extract_features(
        &nocturnal_day(48, 16, 36, 50.0, 1.0),
        FeatureOptions {
            resolution: 30,
            ..FeatureOptions::default()
        },
    );
    let pattern = characterize_pattern(&extracted.features);
    assert_eq!(pattern.label, "Consolidated Nocturnal");
    assert_eq!(pattern.source, "unsupervised-rules");
    assert!(pattern.disclaimer.to_ascii_lowercase().contains("unsupervised"));
    assert!(!pattern.rationale.is_empty());
}

#[test]
fn unsupervised_diurnal_label() {
    let extracted = extract_features(
        &diurnal_day(),
        FeatureOptions {
            resolution: 30,
            ..FeatureOptions::default()
        },
    );
    assert!((extracted.features.cdi.unwrap() - 0.333).abs() < 5e-4);
    let pattern = characterize_pattern(&extracted.features);
    assert_eq!(pattern.label, "Consolidated Diurnal");
}

#[test]
fn unsupervised_arrhythmic_label() {
    let extracted = extract_features(
        &arrhythmic_day(),
        FeatureOptions {
            resolution: 30,
            ..FeatureOptions::default()
        },
    );
    let pattern = characterize_pattern(&extracted.features);
    assert!(extracted.features.cdi.unwrap() >= 0.67);
    assert_eq!(pattern.label, "Arrhythmic");
}

#[test]
fn random_forest_json_inference() {
    let json = serde_json::json!({
        "modelType": "random_forest",
        "classes": ["Arrhythmic", "Consolidated Nocturnal"],
        "featureNames": ["cdi", "resultantLengthR"],
        "trees": [{
            "childrenLeft": [1, -1, -1],
            "childrenRight": [2, -1, -1],
            "feature": [0, -2, -2],
            "threshold": [0.4, -2, -2],
            "value": [[[0, 0]], [[0, 10]], [[10, 0]]]
        }]
    });
    let model = load_supervised_model(&json).unwrap();
    let consolidated = infer_supervised(&model, &feat(0.30, 0.8, 0.4, 0.2, 22.0)).unwrap();
    let arrhythmic = infer_supervised(&model, &feat(0.80, 0.1, 1.5, 0.2, 12.0)).unwrap();
    assert_eq!(consolidated.label, "Consolidated Nocturnal");
    assert_eq!(arrhythmic.label, "Arrhythmic");
    assert_eq!(consolidated.source, "supervised-json");
}

#[test]
fn logistic_regression_softmax() {
    let json = serde_json::json!({
        "modelType": "logistic_regression",
        "classes": ["Arrhythmic", "Consolidated Nocturnal"],
        "featureNames": ["cdi", "resultantLengthR"],
        "coef": [[8, -4], [-8, 4]],
        "intercept": [0, 0]
    });
    let model = load_supervised_model(&json).unwrap();
    let result = infer_supervised(&model, &feat(0.25, 0.9, 0.4, 0.2, 22.0)).unwrap();
    assert_eq!(result.label, "Consolidated Nocturnal");
    let total: f64 = result.probabilities.iter().map(|p| p.probability).sum();
    assert!((total - 1.0).abs() < 1e-8);
}

#[test]
fn rejects_unsupported_model() {
    let json = serde_json::json!({
        "modelType": "svm",
        "classes": ["a"],
        "featureNames": ["cdi"]
    });
    let err = load_supervised_model(&json).unwrap_err().to_string();
    assert!(err.contains("Unsupported modelType"));
}

#[test]
fn extract_features_cdi_matches_domain() {
    let activity = nocturnal_day(48, 16, 36, 50.0, 1.0);
    let domain = calculate_cdi(
        &activity,
        CdiOptions {
            resolution: 30,
            ..CdiOptions::default()
        },
    )
    .unwrap();
    let extracted = extract_features(
        &activity,
        FeatureOptions {
            resolution: 30,
            ..FeatureOptions::default()
        },
    );
    assert_eq!(extracted.features.cdi.unwrap(), domain.cdi);
}

#[test]
fn sample_csv_appendix_style_pipeline() {
    use cdi_core::analyze_activity;
    use cdi_core::application::AnalyzeRequest;
    let response = analyze_activity(AnalyzeRequest {
        load_sample: true,
        seed: Some(42),
        ..AnalyzeRequest::default()
    })
    .unwrap();
    let cdi = response.cdi.unwrap().cdi;
    assert!((cdi - 0.708).abs() < 0.01, "sample CDI was {cdi}");
    assert_eq!(response.ml.features.schema_version, "1.0");
    assert_eq!(response.period_mode, "default");
    assert!((response.period_hours - 24.0).abs() < 1e-12);
    assert!(!response.phase_shift_applied);
    assert!(!response.phase_shift_auto);
    let detected = response.detected_period.as_ref().expect("sample ClockLab peak");
    assert!((detected.period - 22.0).abs() < 1e-9, "detected {}", detected.period);
    assert!(
        (detected.correlation - 0.496).abs() < 0.01,
        "r={}",
        detected.correlation
    );
    assert_eq!(detected.confidence, "medium");

    let locked = analyze_activity(AnalyzeRequest {
        load_sample: true,
        seed: Some(42),
        auto_non24_period: Some(false),
        ..AnalyzeRequest::default()
    })
    .unwrap();
    assert_eq!(locked.period_mode, "locked");
    assert!((locked.period_hours - 24.0).abs() < 1e-12);
}

#[test]
fn gradient_boosting_json_inference() {
    let json = serde_json::json!({
        "modelType": "gradient_boosting",
        "classes": ["Arrhythmic", "Consolidated Nocturnal"],
        "featureNames": ["cdi"],
        "learningRate": 0.1,
        "initScore": [0.0, 0.0],
        "estimators": [[
            {
                "childrenLeft": [1, -1, -1],
                "childrenRight": [2, -1, -1],
                "feature": [0, -2, -2],
                "threshold": [0.5, -2, -2],
                "value": [[0.0], [1.0], [-1.0]]
            },
            {
                "childrenLeft": [1, -1, -1],
                "childrenRight": [2, -1, -1],
                "feature": [0, -2, -2],
                "threshold": [0.5, -2, -2],
                "value": [[0.0], [-1.0], [1.0]]
            }
        ]]
    });
    let model = load_supervised_model(&json).unwrap();
    let low = infer_supervised(&model, &feat(0.2, 0.8, 0.3, 0.1, 22.0)).unwrap();
    let high = infer_supervised(&model, &feat(0.8, 0.1, 1.5, 0.2, 12.0)).unwrap();
    let total: f64 = low.probabilities.iter().map(|p| p.probability).sum();
    assert!((total - 1.0).abs() < 1e-8);
    assert_ne!(low.label, high.label);
    assert!(["Arrhythmic", "Consolidated Nocturnal"].contains(&low.label.as_str()));
}
