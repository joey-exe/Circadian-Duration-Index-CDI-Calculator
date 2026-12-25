//! Seeded k-means++ (k=3) adaptive threshold clustering.

use serde::{Deserialize, Serialize};

use crate::domain::{DEFAULT_MODERATE_THRESHOLD, DEFAULT_STRONG_THRESHOLD};

use super::features::PerDayFeatures;
use super::prng::{Mulberry32, DEFAULT_ML_SEED};
use super::stats::{clamp, mean, std};

pub const CLUSTER_LABELS: [&str; 3] = ["Strong", "Moderate", "Weak"];
pub const MIN_CLUSTER_SAMPLES: usize = 3;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct KMeansResult {
    pub labels: Vec<usize>,
    pub centroids: Vec<Vec<f64>>,
    pub counts: Vec<usize>,
}

fn squared_distance(a: &[f64], b: &[f64]) -> f64 {
    a.iter()
        .zip(b.iter())
        .map(|(x, y)| {
            let d = x - y;
            d * d
        })
        .sum()
}

fn standardize_columns(matrix: &[Vec<f64>]) -> Vec<Vec<f64>> {
    if matrix.is_empty() {
        return Vec::new();
    }
    let dim = matrix[0].len();
    let mut means = vec![0.0; dim];
    let mut stds = vec![1.0; dim];
    for (j, mean_j) in means.iter_mut().enumerate().take(dim) {
        let col: Vec<f64> = matrix.iter().map(|row| row[j]).collect();
        *mean_j = mean(&col);
        let s = std(&col, 0);
        stds[j] = if s == 0.0 { 1.0 } else { s };
    }
    matrix
        .iter()
        .map(|row| row.iter().enumerate().map(|(j, v)| (v - means[j]) / stds[j]).collect())
        .collect()
}

fn kmeans_plus_plus_init(points: &[Vec<f64>], k: usize, rng: &mut Mulberry32) -> Vec<Vec<f64>> {
    let mut centroids = Vec::new();
    let first = (rng.next_f64() * points.len() as f64).floor() as usize;
    centroids.push(points[first].clone());
    while centroids.len() < k {
        let distances: Vec<f64> = points
            .iter()
            .map(|p| {
                centroids
                    .iter()
                    .map(|c| squared_distance(p, c))
                    .fold(f64::INFINITY, f64::min)
            })
            .collect();
        let total: f64 = distances.iter().sum();
        if total == 0.0 {
            centroids.push(points[centroids.len() % points.len()].clone());
            continue;
        }
        let mut r = rng.next_f64() * total;
        let mut chosen = distances.len() - 1;
        for (i, d) in distances.iter().enumerate() {
            r -= d;
            if r <= 0.0 {
                chosen = i;
                break;
            }
        }
        centroids.push(points[chosen].clone());
    }
    centroids
}

fn assign(points: &[Vec<f64>], centroids: &[Vec<f64>]) -> Vec<usize> {
    points
        .iter()
        .map(|p| {
            let mut best = 0usize;
            let mut best_d = f64::INFINITY;
            for (c, centroid) in centroids.iter().enumerate() {
                let d = squared_distance(p, centroid);
                if d < best_d {
                    best_d = d;
                    best = c;
                }
            }
            best
        })
        .collect()
}

fn update_centroids(points: &[Vec<f64>], labels: &[usize], k: usize, dim: usize) -> (Vec<Vec<f64>>, Vec<usize>) {
    let mut sums = vec![vec![0.0; dim]; k];
    let mut counts = vec![0usize; k];
    for (i, p) in points.iter().enumerate() {
        let lab = labels[i];
        counts[lab] += 1;
        for (j, value) in p.iter().enumerate().take(dim) {
            sums[lab][j] += value;
        }
    }
    let centroids = (0..k)
        .map(|c| {
            if counts[c] == 0 {
                vec![0.0; dim]
            } else {
                sums[c].iter().map(|s| s / counts[c] as f64).collect()
            }
        })
        .collect();
    (centroids, counts)
}

pub fn kmeans(points: &[Vec<f64>], k: usize, seed: u32, max_iter: usize) -> KMeansResult {
    if points.is_empty() {
        return KMeansResult {
            labels: Vec::new(),
            centroids: Vec::new(),
            counts: Vec::new(),
        };
    }
    let dim = points[0].len();
    let mut rng = Mulberry32::new(seed);
    let k = k.min(points.len());
    let mut centroids = kmeans_plus_plus_init(points, k, &mut rng);
    let mut labels = assign(points, &centroids);
    for _ in 0..max_iter {
        let (updated, _) = update_centroids(points, &labels, centroids.len(), dim);
        centroids = updated;
        let next_labels = assign(points, &centroids);
        let changed = labels.iter().zip(next_labels.iter()).any(|(a, b)| a != b);
        labels = next_labels;
        if !changed {
            break;
        }
    }
    let (_, counts) = update_centroids(points, &labels, centroids.len(), dim);
    KMeansResult {
        labels,
        centroids,
        counts,
    }
}

fn feature_vector_from_extracted(extracted: &PerDayFeatures) -> Vec<f64> {
    let f = &extracted.extracted.features;
    vec![
        f.cdi.unwrap_or(0.5),
        f.resultant_length_r,
        f.intradaily_variability,
        f.bimodality_score,
        f.acrophase_hours / 24.0,
    ]
}

fn round4(value: f64) -> f64 {
    (value * 10_000.0).round() / 10_000.0
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterGroup {
    pub id: usize,
    pub name: String,
    pub members: Vec<ClusterMember>,
    pub mean_cdi: Option<f64>,
    pub count: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClusterMember {
    pub index: usize,
    pub day_number: u32,
    pub cdi: Option<f64>,
    pub label_index: usize,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SuggestedThresholds {
    pub strong: f64,
    pub moderate: f64,
    pub defaults: DefaultsOut,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DefaultsOut {
    pub strong: f64,
    pub moderate: f64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ThresholdSuggestion {
    pub ok: bool,
    pub sample_size: usize,
    pub min_required: usize,
    pub notice: Option<String>,
    pub suggested: Option<SuggestedThresholds>,
    pub clusters: Vec<ClusterGroup>,
    pub labels: Vec<usize>,
}

pub fn suggest_adaptive_thresholds(per_day: &[PerDayFeatures], seed: Option<u32>) -> ThresholdSuggestion {
    let n = per_day.len();
    if n < MIN_CLUSTER_SAMPLES {
        let notice = if n == 0 {
            "No recordings available for clustering.".to_string()
        } else {
            format!(
                "Need at least {MIN_CLUSTER_SAMPLES} days or subjects to cluster into Strong / Moderate / Weak groups (currently {n})."
            )
        };
        return ThresholdSuggestion {
            ok: false,
            sample_size: n,
            min_required: MIN_CLUSTER_SAMPLES,
            notice: Some(notice),
            suggested: None,
            clusters: Vec::new(),
            labels: Vec::new(),
        };
    }

    let raw_vectors: Vec<Vec<f64>> = per_day.iter().map(feature_vector_from_extracted).collect();
    let scaled = standardize_columns(&raw_vectors);
    let km = kmeans(&scaled, 3, seed.unwrap_or(DEFAULT_ML_SEED), 50);
    let labels = km.labels.clone();

    let mut groups: Vec<ClusterGroup> = (0..3)
        .map(|id| {
            let mut members = Vec::new();
            for (i, row) in per_day.iter().enumerate() {
                if labels[i] == id {
                    members.push(ClusterMember {
                        index: i,
                        day_number: row.day_number,
                        cdi: row.extracted.features.cdi,
                        label_index: id,
                    });
                }
            }
            let cdis: Vec<f64> = members.iter().filter_map(|m| m.cdi).filter(|v| v.is_finite()).collect();
            ClusterGroup {
                id,
                name: String::new(),
                members,
                mean_cdi: if cdis.is_empty() { None } else { Some(mean(&cdis)) },
                count: 0,
            }
        })
        .collect();
    for g in &mut groups {
        g.count = g.members.len();
    }

    let mut occupied: Vec<ClusterGroup> = groups
        .into_iter()
        .filter(|g| g.count > 0 && g.mean_cdi.is_some())
        .collect();
    occupied.sort_by(|a, b| a.mean_cdi.partial_cmp(&b.mean_cdi).unwrap_or(std::cmp::Ordering::Equal));
    for (idx, g) in occupied.iter_mut().enumerate() {
        g.name = CLUSTER_LABELS[idx.min(CLUSTER_LABELS.len() - 1)].to_string();
    }

    if occupied.len() < 2 {
        return ThresholdSuggestion {
            ok: false,
            sample_size: n,
            min_required: MIN_CLUSTER_SAMPLES,
            notice: Some(
                "Recordings are too similar to form distinct Strong / Moderate / Weak clusters. Custom thresholds were not changed."
                    .into(),
            ),
            suggested: None,
            clusters: occupied,
            labels,
        };
    }

    let strong_mean = occupied[0].mean_cdi.unwrap();
    let mid_mean = if occupied.len() == 3 {
        occupied[1].mean_cdi.unwrap()
    } else {
        occupied[0].mean_cdi.unwrap()
    };
    let weak_mean = occupied.last().unwrap().mean_cdi.unwrap();

    let mut strong = round4((strong_mean + mid_mean) / 2.0);
    let mut moderate = round4((mid_mean + weak_mean) / 2.0);
    strong = clamp(strong, 0.0001, 0.9998);
    moderate = clamp(moderate, 0.0002, 1.0);
    if strong >= moderate {
        moderate = clamp(round4(strong + 0.01), strong + 0.0001, 1.0);
    }
    if !(strong > 0.0 && strong < moderate && moderate <= 1.0) {
        return ThresholdSuggestion {
            ok: false,
            sample_size: n,
            min_required: MIN_CLUSTER_SAMPLES,
            notice: Some("Could not derive ordered thresholds (0 < strong < moderate ≤ 1) from this sample.".into()),
            suggested: None,
            clusters: occupied,
            labels,
        };
    }

    ThresholdSuggestion {
        ok: true,
        sample_size: n,
        min_required: MIN_CLUSTER_SAMPLES,
        notice: None,
        suggested: Some(SuggestedThresholds {
            strong,
            moderate,
            defaults: DefaultsOut {
                strong: DEFAULT_STRONG_THRESHOLD,
                moderate: DEFAULT_MODERATE_THRESHOLD,
            },
        }),
        clusters: occupied,
        labels,
    }
}
