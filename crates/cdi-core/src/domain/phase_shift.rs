//! Free-running phase shift: Δφ = τ − 24 h (paper §4.4).

use super::constants::STANDARD_PERIOD_HOURS;
use super::js_math::js_round;

pub fn compute_phase_shift_hours(tau_hours: f64, reference_hours: f64) -> f64 {
    tau_hours - reference_hours
}

/// `Shift_bins = round(Δφ × 60 / r)` (JS `Math.round`).
pub fn compute_shift_bins(hour_shift: f64, resolution_minutes: u32) -> i32 {
    let bins_per_hour = 60.0 / f64::from(resolution_minutes);
    js_round(hour_shift * bins_per_hour) as i32
}

#[derive(Clone, Debug, Default)]
pub struct PhaseShiftConfig {
    pub auto_calculate_shift: bool,
    pub enable_custom_period: bool,
    pub custom_period: f64,
    pub hour_shift_per_day: f64,
}

pub fn get_effective_hour_shift(config: &PhaseShiftConfig) -> f64 {
    if config.auto_calculate_shift && config.enable_custom_period {
        compute_phase_shift_hours(config.custom_period, STANDARD_PERIOD_HOURS)
    } else {
        config.hour_shift_per_day
    }
}

/// Cumulative shift for 0-indexed day d: `(d × Shift_bins) mod bins_per_day`.
pub fn cumulative_shift_bins(day_index_zero_based: i32, shift_bins_per_day: i32, bins_per_day: i32) -> i32 {
    if bins_per_day == 0 {
        return 0;
    }
    let product = day_index_zero_based.wrapping_mul(shift_bins_per_day);
    // JS `%` on negatives yields a negative remainder; `rotate_day` normalizes it.
    product % bins_per_day
}
