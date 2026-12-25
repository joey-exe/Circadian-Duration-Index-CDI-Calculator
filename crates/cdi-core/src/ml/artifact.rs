//! Unsupervised artifact & outlier detection (seasonal MAD + seeded Isolation Forest).

use serde::{Deserialize, Serialize};

use super::prng::{Mulberry32, DEFAULT_ML_SEED};
use super::stats::{mad, median, modified_z_scores};

const DEFAULT_MAD_CUTOFF: f64 = 3.5;
const DEFAULT_IFOREST_CUTOFF: f64 = 0.65;
const DEFAULT_TREES: usize = 40;
const EULER_GAMMA: f64 = 0.577_215_664_901_532_9;

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactBin {
    pub bin: usize,
    pub timestamp_hours: f64,
    pub activity: f64,
    pub neighbor_mean: f64,
    pub residual: f64,
    pub mad_score: f64,
    pub isolation_score: f64,
    pub flagged: bool,
    pub kind: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ArtifactReport {
    pub flags: Vec<bool>,
    pub scores: Vec<f64>,
    pub flagged_count: usize,
    pub bins: Vec<ArtifactBin>,
    pub residual_mad: f64,
    pub mad_cutoff: f64,
    pub iforest_cutoff: f64,
    pub method: String,
}

fn circular_moving_average(activity: &[f64], window_bins: usize) -> Vec<f64> {
    let n = activity.len();
    let radius = 1.max(window_bins / 2);
    let mut out = vec![0.0; n];
    for i in 0..n {
        let mut s = 0.0;
        let mut count = 0.0;
        for k in -(radius as i32)..=radius as i32 {
            if k == 0 {
                continue;
            }
            let idx = ((i as i32 + k).rem_euclid(n as i32)) as usize;
            s += activity[idx];
            count += 1.0;
        }
        out[i] = if count > 0.0 { s / count } else { activity[i] };
    }
    out
}

fn hours_for_bin(bin: usize, resolution: u32) -> f64 {
    ((bin as f64 * f64::from(resolution)) / 60.0) % 24.0
}

fn c_factor(n: usize) -> f64 {
    if n <= 1 {
        0.0
    } else if n == 2 {
        1.0
    } else {
        let nf = n as f64;
        2.0 * ((nf - 1.0).ln() + EULER_GAMMA) - (2.0 * (nf - 1.0)) / nf
    }
}

#[derive(Clone, Debug)]
enum IsoTree {
    Leaf {
        size: usize,
    },
    Node {
        feat: usize,
        split: f64,
        left: Box<IsoTree>,
        right: Box<IsoTree>,
    },
}

fn build_isolation_tree(points: &[Vec<f64>], rng: &mut Mulberry32, height: usize, height_limit: usize) -> IsoTree {
    if height >= height_limit || points.len() <= 1 {
        return IsoTree::Leaf { size: points.len() };
    }
    let dim = points[0].len();
    let feat = (rng.next_f64() * dim as f64).floor() as usize;
    let mut min = f64::INFINITY;
    let mut max = f64::NEG_INFINITY;
    for p in points {
        if p[feat] < min {
            min = p[feat];
        }
        if p[feat] > max {
            max = p[feat];
        }
    }
    if min == max || !min.is_finite() || !max.is_finite() {
        return IsoTree::Leaf { size: points.len() };
    }
    let split = min + rng.next_f64() * (max - min);
    let mut left = Vec::new();
    let mut right = Vec::new();
    for p in points {
        if p[feat] < split {
            left.push(p.clone());
        } else {
            right.push(p.clone());
        }
    }
    if left.is_empty() || right.is_empty() {
        return IsoTree::Leaf { size: points.len() };
    }
    IsoTree::Node {
        feat,
        split,
        left: Box::new(build_isolation_tree(&left, rng, height + 1, height_limit)),
        right: Box::new(build_isolation_tree(&right, rng, height + 1, height_limit)),
    }
}

fn path_length(tree: &IsoTree, point: &[f64], height: f64) -> f64 {
    match tree {
        IsoTree::Leaf { size } => height + c_factor(*size),
        IsoTree::Node {
            feat,
            split,
            left,
            right,
        } => {
            if point[*feat] < *split {
                path_length(left, point, height + 1.0)
            } else {
                path_length(right, point, height + 1.0)
            }
        }
    }
}

fn subsample(points: &[Vec<f64>], size: usize, rng: &mut Mulberry32) -> Vec<Vec<f64>> {
    if points.len() <= size {
        return points.to_vec();
    }
    let mut copy: Vec<usize> = (0..points.len()).collect();
    for i in (1..copy.len()).rev() {
        let j = (rng.next_f64() * (i as f64 + 1.0)).floor() as usize;
        copy.swap(i, j);
    }
    copy.into_iter().take(size).map(|i| points[i].clone()).collect()
}

pub fn isolation_forest_scores(feature_rows: &[Vec<f64>], seed: u32, n_trees: usize, sample_size: usize) -> Vec<f64> {
    let n = feature_rows.len();
    if n == 0 {
        return Vec::new();
    }
    let mut rng = Mulberry32::new(seed);
    let sample_size = sample_size.min(n);
    let height_limit = ((2.0f64).max(sample_size as f64)).log2().ceil() as usize;
    let mut trees = Vec::with_capacity(n_trees);
    for _ in 0..n_trees {
        let sample = subsample(feature_rows, sample_size, &mut rng);
        trees.push(build_isolation_tree(&sample, &mut rng, 0, height_limit));
    }
    let cn = c_factor(sample_size);
    feature_rows
        .iter()
        .map(|point| {
            let mut avg = 0.0;
            for tree in &trees {
                avg += path_length(tree, point, 0.0);
            }
            avg /= trees.len() as f64;
            if cn > 0.0 {
                2.0_f64.powf(-avg / cn)
            } else {
                0.0
            }
        })
        .collect()
}

fn build_bin_features(activity: &[f64], residuals: &[f64]) -> Vec<Vec<f64>> {
    let n = activity.len();
    let max_a = activity.iter().copied().fold(1e-9, f64::max);
    activity
        .iter()
        .enumerate()
        .map(|(i, &value)| {
            let prev = activity[(i + n - 1) % n];
            let next = activity[(i + 1) % n];
            vec![
                value / max_a,
                residuals[i] / max_a,
                (value - prev).abs() / max_a,
                (value - next).abs() / max_a,
            ]
        })
        .collect()
}

fn detect_flatline_runs(activity: &[f64], neighbor_mean: &[f64], min_run: usize) -> Vec<bool> {
    let n = activity.len();
    let mut flags = vec![false; n];
    if n == 0 {
        return flags;
    }
    let med = median(activity);
    let mut run_start = 0usize;
    for i in 1..=n {
        let same = i < n && activity[i] == activity[i - 1];
        if !same {
            let run_len = i - run_start;
            let value = activity[run_start];
            let local_expected = neighbor_mean[run_start];
            let stuck_nonzero = value > 0.0 && run_len >= min_run;
            let dropout_in_active = value == 0.0 && run_len >= min_run && local_expected > 0.0 && local_expected > med;
            if stuck_nonzero || dropout_in_active {
                for flag in flags.iter_mut().take(i).skip(run_start) {
                    *flag = true;
                }
            }
            run_start = i;
        }
    }
    flags
}

pub fn detect_artifacts(activity: &[f64], resolution: u32, seed: Option<u32>) -> ArtifactReport {
    detect_artifacts_opts(
        activity,
        resolution,
        seed,
        DEFAULT_MAD_CUTOFF,
        DEFAULT_IFOREST_CUTOFF,
        2.0,
    )
}

pub fn detect_artifacts_opts(
    activity: &[f64],
    resolution: u32,
    seed: Option<u32>,
    mad_cutoff: f64,
    iforest_cutoff: f64,
    window_hours: f64,
) -> ArtifactReport {
    let n = activity.len();
    if n == 0 {
        return ArtifactReport {
            flags: Vec::new(),
            scores: Vec::new(),
            flagged_count: 0,
            bins: Vec::new(),
            residual_mad: 0.0,
            mad_cutoff,
            iforest_cutoff,
            method: "circadian-MAD + isolation-forest".into(),
        };
    }

    let window_bins = 3.max(((window_hours * 60.0) / f64::from(resolution)).round() as usize);
    let neighbor_mean = circular_moving_average(activity, window_bins);
    let residuals: Vec<f64> = activity.iter().zip(neighbor_mean.iter()).map(|(v, m)| v - m).collect();
    let mad_scores = modified_z_scores(&residuals);
    let feature_rows = build_bin_features(activity, &residuals);
    let if_scores = isolation_forest_scores(&feature_rows, seed.unwrap_or(DEFAULT_ML_SEED), DEFAULT_TREES, 256);
    let flatline_flags = detect_flatline_runs(activity, &neighbor_mean, 4);
    let residual_mad = mad(&residuals);

    let mut bins = Vec::with_capacity(n);
    let mut flags = vec![false; n];

    for i in 0..n {
        let mad_score = mad_scores[i];
        let finite_mad = if mad_score.is_finite() {
            mad_score
        } else if residuals[i] == 0.0 {
            0.0
        } else {
            8.0
        };
        let if_score = if_scores[i];
        let spike = finite_mad >= mad_cutoff && activity[i] > neighbor_mean[i];
        let dropout = finite_mad <= -mad_cutoff && activity[i] < neighbor_mean[i];
        let iforest_hit = if_score >= iforest_cutoff && (spike || dropout || flatline_flags[i]);
        let flagged = spike || dropout || flatline_flags[i] || iforest_hit;

        let kind = if flatline_flags[i] && activity[i] == 0.0 {
            Some("dropout".into())
        } else if flatline_flags[i] {
            Some("stuck-sensor".into())
        } else if spike {
            Some("spike".into())
        } else if dropout {
            Some("dropout".into())
        } else if iforest_hit {
            Some("anomaly".into())
        } else {
            None
        };

        flags[i] = flagged;
        bins.push(ArtifactBin {
            bin: i,
            timestamp_hours: hours_for_bin(i, resolution),
            activity: activity[i],
            neighbor_mean: neighbor_mean[i],
            residual: residuals[i],
            mad_score: finite_mad,
            isolation_score: if_score,
            flagged,
            kind,
        });
    }

    let flagged_count = flags.iter().filter(|f| **f).count();
    let scores = bins
        .iter()
        .map(|b| (b.mad_score.abs() / mad_cutoff).max(b.isolation_score))
        .collect();

    ArtifactReport {
        flags,
        scores,
        flagged_count,
        bins,
        residual_mad,
        mad_cutoff,
        iforest_cutoff,
        method: "circadian-MAD + isolation-forest".into(),
    }
}

pub fn exclude_artifact_bins(activity: &[f64], excluded: &[usize]) -> Vec<f64> {
    let set: std::collections::HashSet<usize> = excluded.iter().copied().collect();
    activity
        .iter()
        .enumerate()
        .map(|(i, &v)| if set.contains(&i) { 0.0 } else { v })
        .collect()
}
