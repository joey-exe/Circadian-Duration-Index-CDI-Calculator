//! Numeric helpers matching `src/ml/stats.js`.

use crate::domain::js_mod;

pub fn sum(values: &[f64]) -> f64 {
    values.iter().sum()
}

pub fn mean(values: &[f64]) -> f64 {
    if values.is_empty() {
        0.0
    } else {
        sum(values) / values.len() as f64
    }
}

pub fn variance(values: &[f64], ddof: usize) -> f64 {
    if values.len() <= ddof {
        return 0.0;
    }
    let m = mean(values);
    let acc: f64 = values
        .iter()
        .map(|v| {
            let d = v - m;
            d * d
        })
        .sum();
    acc / (values.len() - ddof) as f64
}

pub fn std(values: &[f64], ddof: usize) -> f64 {
    variance(values, ddof).sqrt()
}

pub fn median(values: &[f64]) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let mid = sorted.len() / 2;
    if sorted.len() % 2 == 0 {
        (sorted[mid - 1] + sorted[mid]) / 2.0
    } else {
        sorted[mid]
    }
}

pub fn mad(values: &[f64]) -> f64 {
    let med = median(values);
    let deviations: Vec<f64> = values.iter().map(|v| (v - med).abs()).collect();
    median(&deviations)
}

pub fn modified_z_scores(values: &[f64]) -> Vec<f64> {
    let med = median(values);
    let mad_val = mad(values);
    if mad_val == 0.0 {
        return values
            .iter()
            .map(|&v| {
                if v == med {
                    0.0
                } else {
                    let sign = if v - med > 0.0 {
                        1.0
                    } else if v - med < 0.0 {
                        -1.0
                    } else {
                        0.0
                    };
                    let inf = f64::INFINITY * sign;
                    if inf == 0.0 {
                        0.0
                    } else {
                        inf
                    }
                }
            })
            .collect();
    }
    values.iter().map(|&v| (0.6745 * (v - med)) / mad_val).collect()
}

pub fn linear_regression(x: &[f64], y: &[f64]) -> (f64, f64, f64) {
    let n = x.len().min(y.len());
    if n < 2 {
        return (0.0, y.first().copied().unwrap_or(0.0), 0.0);
    }
    let mut sum_x = 0.0;
    let mut sum_y = 0.0;
    let mut sum_xy = 0.0;
    let mut sum_xx = 0.0;
    let mut sum_yy = 0.0;
    for i in 0..n {
        sum_x += x[i];
        sum_y += y[i];
        sum_xy += x[i] * y[i];
        sum_xx += x[i] * x[i];
        sum_yy += y[i] * y[i];
    }
    let n_f = n as f64;
    let denom = n_f * sum_xx - sum_x * sum_x;
    let slope = if denom == 0.0 {
        0.0
    } else {
        (n_f * sum_xy - sum_x * sum_y) / denom
    };
    let intercept = (sum_y - slope * sum_x) / n_f;
    let ss_tot = sum_yy - (sum_y * sum_y) / n_f;
    let mut ss_res = 0.0;
    for i in 0..n {
        let pred = slope * x[i] + intercept;
        let r = y[i] - pred;
        ss_res += r * r;
    }
    let r2 = if ss_tot == 0.0 { 1.0 } else { 1.0 - ss_res / ss_tot };
    (slope, intercept, r2)
}

pub fn clamp(value: f64, min: f64, max: f64) -> f64 {
    value.max(min).min(max)
}

pub fn circular_hour_difference(a: f64, b: f64) -> f64 {
    let mut d = js_mod(a - b + 18.0, 24.0) - 12.0;
    if d == -12.0 {
        d = 12.0;
    }
    d
}
