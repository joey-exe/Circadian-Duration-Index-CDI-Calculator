//! Multi-day averaging and period-lengthening alignment (paper §4.5).

use super::error::DomainError;
use super::phase_shift::cumulative_shift_bins;

pub fn split_into_days(data: &[f64], days: u32) -> Result<Vec<Vec<f64>>, DomainError> {
    if data.is_empty() || days < 1 {
        return Ok(Vec::new());
    }
    if data.len() % days as usize != 0 {
        return Err(DomainError::DaysNotDivisible {
            length: data.len(),
            days,
        });
    }
    let bins_per_day = data.len() / days as usize;
    Ok((0..days as usize)
        .map(|day| data[day * bins_per_day..day * bins_per_day + bins_per_day].to_vec())
        .collect())
}

pub fn average_across_days(day_series: &[Vec<f64>]) -> Vec<f64> {
    if day_series.is_empty() {
        return Vec::new();
    }
    let bins_per_day = day_series[0].len();
    let n_days = day_series.len() as f64;
    (0..bins_per_day)
        .map(|bin| day_series.iter().map(|day| day[bin]).sum::<f64>() / n_days)
        .collect()
}

/// Left rotation matching v3.3.0 `slice(shift) + slice(0, shift)`.
pub fn rotate_day(day_data: &[f64], shift_amount: i32) -> Vec<f64> {
    let n = day_data.len() as i32;
    if n == 0 {
        return Vec::new();
    }
    let mut shift = shift_amount % n;
    if shift < 0 {
        shift += n;
    }
    if shift == 0 {
        return day_data.to_vec();
    }
    let s = shift as usize;
    let mut out = Vec::with_capacity(day_data.len());
    out.extend_from_slice(&day_data[s..]);
    out.extend_from_slice(&day_data[..s]);
    out
}

pub fn align_days_by_phase_shift(day_series: &[Vec<f64>], shift_bins_per_day: i32) -> Vec<f64> {
    let bins_per_day = day_series.first().map(|d| d.len() as i32).unwrap_or(0);
    let mut shifted = Vec::new();
    for (day, series) in day_series.iter().enumerate() {
        let shift_amount = cumulative_shift_bins(day as i32, shift_bins_per_day, bins_per_day);
        shifted.extend(rotate_day(series, shift_amount));
    }
    shifted
}

pub fn parse_multi_day_data(
    data: &[f64],
    days: u32,
    enable_period_lengthening: bool,
    shift_bins_per_day: i32,
) -> Result<Vec<f64>, DomainError> {
    let day_series = split_into_days(data, days)?;
    if enable_period_lengthening {
        Ok(align_days_by_phase_shift(&day_series, shift_bins_per_day))
    } else {
        Ok(average_across_days(&day_series))
    }
}
