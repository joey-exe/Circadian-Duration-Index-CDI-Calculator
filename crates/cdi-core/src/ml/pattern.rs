//! Transparent unsupervised pattern characterization.

use serde::{Deserialize, Serialize};

use super::features::CircadianFeatures;
use super::stats::clamp;
use super::supervised::{infer_supervised, SupervisedInference, SupervisedModel};

const BIMODAL_SCORE_CUTOFF: f64 = 0.4;

pub const PATTERN_LABELS: [&str; 6] = [
    "Consolidated Nocturnal",
    "Consolidated Diurnal",
    "Bimodal",
    "Phase-Shifted",
    "Fragmented",
    "Arrhythmic",
];

pub const UNSUPERVISED_DISCLAIMER: &str = "Algorithmic / unsupervised characterization based on CDI and rhythm features. Not a clinical diagnosis and not validated against labeled cohorts unless a supervised model is loaded.";

fn hour_in_night(h: f64) -> bool {
    !(6.0..18.0).contains(&h)
}

fn in_nocturnal_core(h: f64) -> bool {
    !(3.0..21.0).contains(&h)
}

fn in_diurnal_core(h: f64) -> bool {
    (9.0..15.0).contains(&h)
}

fn clamp01(v: f64) -> f64 {
    clamp(v, 0.0, 1.0)
}

fn distance_confidence(value: f64, threshold: f64, margin: f64) -> f64 {
    clamp01(0.5 + (value - threshold) / (2.0 * margin))
}

fn js_mod_positive(h: f64, n: f64) -> f64 {
    ((h % n) + n) % n
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FeatureRole {
    pub name: String,
    pub value: f64,
    pub role: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatternCharacterization {
    pub label: String,
    pub confidence: f64,
    pub source: String,
    pub disclaimer: String,
    pub rationale: Vec<String>,
    pub feature_breakdown: Vec<FeatureRole>,
}

pub fn characterize_pattern(features: &CircadianFeatures) -> PatternCharacterization {
    let cdi = features.cdi.unwrap_or(1.0);
    let r = features.resultant_length_r;
    let iv = features.intradaily_variability;
    let bc = features.bimodality_score;
    let peaks = features.peak_count;
    let acro = js_mod_positive(features.acrophase_hours, 24.0);
    let period = features.detected_period_hours;
    let period_offset = (period - 24.0).abs();

    let mut rationale = Vec::new();
    let label;
    let confidence;

    if cdi >= 0.67 && r < 0.35 {
        label = "Arrhythmic".into();
        confidence = clamp01(0.55 + (cdi - 0.67) + (0.35 - r));
        rationale.push(format!(
            "CDI {cdi:.3} ≥ 0.67 (weak consolidation) and resultant length R {r:.3} < 0.35 (diffuse phase)."
        ));
    } else if bc >= BIMODAL_SCORE_CUTOFF && peaks >= 2.0 && cdi < 0.85 {
        label = "Bimodal".into();
        confidence = clamp01(0.55 + (bc - BIMODAL_SCORE_CUTOFF) + 0.1 * (peaks - 1.0).min(2.0));
        rationale.push(format!(
            "Time-domain bimodality {bc:.3} ≥ {BIMODAL_SCORE_CUTOFF} with {peaks} distinct activity bouts separated around the circadian cycle."
        ));
    } else if iv >= 1.2 && cdi > 0.45 {
        label = "Fragmented".into();
        confidence = clamp01(0.5 + (iv - 1.2) / 2.0 + (cdi - 0.45));
        rationale.push(format!(
            "Intradaily variability IV {iv:.3} ≥ 1.2 with CDI {cdi:.3} > 0.45, indicating fragmented activity."
        ));
    } else if cdi <= 0.45 && r >= 0.4 && in_nocturnal_core(acro) {
        label = "Consolidated Nocturnal".into();
        confidence = clamp01(0.55 + (0.45 - cdi) + (r - 0.4));
        rationale.push(format!(
            "Strong consolidation (CDI {cdi:.3} ≤ 0.45), concentrated phase (R {r:.3}), acrophase {acro:.2} h in the nocturnal core (21:00–03:00)."
        ));
    } else if cdi <= 0.45 && r >= 0.4 && in_diurnal_core(acro) {
        label = "Consolidated Diurnal".into();
        confidence = clamp01(0.55 + (0.45 - cdi) + (r - 0.4));
        rationale.push(format!(
            "Strong consolidation (CDI {cdi:.3} ≤ 0.45), concentrated phase (R {r:.3}), acrophase {acro:.2} h in the diurnal core (09:00–15:00)."
        ));
    } else if r >= 0.35 && (period_offset >= 1.0 || (!in_nocturnal_core(acro) && !in_diurnal_core(acro))) {
        label = "Phase-Shifted".into();
        confidence = clamp01(0.5 + (period_offset / 4.0).min(0.3) + (r - 0.35));
        let extra = if period_offset >= 1.0 {
            format!(" and detected period {period:.1} h (Δ{period_offset:.1} h from 24 h).")
        } else {
            ".".into()
        };
        rationale.push(format!(
            "Rhythmic activity (R {r:.3}) with acrophase {acro:.2} h outside nocturnal/diurnal cores{extra}"
        ));
    } else if cdi <= 0.45 && r >= 0.4 && hour_in_night(acro) {
        label = "Consolidated Nocturnal".into();
        confidence = 0.55;
        rationale.push(format!(
            "CDI {cdi:.3} and R {r:.3} indicate consolidation; acrophase {acro:.2} h falls in the night window."
        ));
    } else if cdi <= 0.45 && r >= 0.4 {
        label = "Consolidated Diurnal".into();
        confidence = 0.55;
        rationale.push(format!(
            "CDI {cdi:.3} and R {r:.3} indicate consolidation; acrophase {acro:.2} h falls in the day window."
        ));
    } else if cdi >= 0.67 {
        label = "Arrhythmic".into();
        confidence = distance_confidence(cdi, 0.67, 0.15);
        rationale.push(format!("CDI {cdi:.3} ≥ 0.67 (weak / absent consolidation)."));
    } else {
        label = "Fragmented".into();
        confidence = 0.5;
        rationale.push(format!(
            "No stronger rule fired (CDI {cdi:.3}, R {r:.3}, IV {iv:.3}). Defaulting to fragmented."
        ));
    }

    let feature_breakdown = vec![
        FeatureRole {
            name: "CDI".into(),
            value: cdi,
            role: "consolidation (lower is stronger)".into(),
        },
        FeatureRole {
            name: "Resultant length R".into(),
            value: r,
            role: "phase concentration (0–1)".into(),
        },
        FeatureRole {
            name: "Intradaily variability IV".into(),
            value: iv,
            role: "fragmentation".into(),
        },
        FeatureRole {
            name: "Bimodality score".into(),
            value: bc,
            role: "two-bout evidence (time domain)".into(),
        },
        FeatureRole {
            name: "Peak count".into(),
            value: peaks,
            role: "distinct activity bouts".into(),
        },
        FeatureRole {
            name: "Acrophase (h)".into(),
            value: acro,
            role: "circular mean time".into(),
        },
        FeatureRole {
            name: "Detected period (h)".into(),
            value: period,
            role: "autocorrelation peak".into(),
        },
    ];

    PatternCharacterization {
        label,
        confidence,
        source: "unsupervised-rules".into(),
        disclaimer: UNSUPERVISED_DISCLAIMER.into(),
        rationale,
        feature_breakdown,
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PatternBundle {
    pub unsupervised: PatternCharacterization,
    pub supervised: Option<serde_json::Value>,
    pub primary: serde_json::Value,
}

pub fn characterize_with_optional_supervised(
    features: &CircadianFeatures,
    supervised_model: Option<&SupervisedModel>,
) -> PatternBundle {
    let unsupervised = characterize_pattern(features);
    if let Some(model) = supervised_model {
        match infer_supervised(model, features) {
            Ok(supervised) => {
                let primary = serde_json::to_value(&supervised).unwrap_or(serde_json::Value::Null);
                PatternBundle {
                    unsupervised,
                    supervised: serde_json::to_value(&supervised).ok(),
                    primary,
                }
            }
            Err(error) => PatternBundle {
                unsupervised: unsupervised.clone(),
                supervised: Some(serde_json::json!({ "error": error.to_string() })),
                primary: serde_json::to_value(&unsupervised).unwrap_or(serde_json::Value::Null),
            },
        }
    } else {
        let primary = serde_json::to_value(&unsupervised).unwrap_or(serde_json::Value::Null);
        PatternBundle {
            unsupervised,
            supervised: None,
            primary,
        }
    }
}

impl From<SupervisedInference> for PatternCharacterization {
    fn from(value: SupervisedInference) -> Self {
        Self {
            label: value.label,
            confidence: value.confidence,
            source: value.source,
            disclaimer: value.disclaimer,
            rationale: Vec::new(),
            feature_breakdown: Vec::new(),
        }
    }
}
