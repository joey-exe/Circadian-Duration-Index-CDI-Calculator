use thiserror::Error;

use super::constants::{CIRCADIAN_PERIOD_MAX_HOURS, CIRCADIAN_PERIOD_MIN_HOURS};

/// Recoverable domain validation failures (ubiquitous language).
#[derive(Debug, Error, Clone, PartialEq)]
pub enum DomainError {
    #[error("CDI score {0} is outside the closed unit interval [0, 1]")]
    InvalidCdiScore(f64),
    #[error(
        "circadian period {0} h is outside the ClockLab search window {min}–{max} h",
        min = CIRCADIAN_PERIOD_MIN_HOURS,
        max = CIRCADIAN_PERIOD_MAX_HOURS
    )]
    InvalidCircadianPeriod(f64),
    #[error("time resolution must be a positive number of minutes, got {0}")]
    InvalidTimeResolution(u32),
    #[error("threshold calibration requires 0 < strong < moderate ≤ 1 (got strong={strong}, moderate={moderate})")]
    InvalidThresholds { strong: f64, moderate: f64 },
    #[error("activity values must be finite and non-negative (bin {index} = {value})")]
    NegativeActivity { index: usize, value: f64 },
    #[error("activity series is empty")]
    EmptyActivity,
    #[error("data length ({length}) must be divisible by number of days ({days})")]
    DaysNotDivisible { length: usize, days: u32 },
    #[error("{0}")]
    InvalidInput(String),
    #[error("{0}")]
    SupervisedModel(String),
}

impl DomainError {
    pub fn invalid(msg: impl Into<String>) -> Self {
        Self::InvalidInput(msg.into())
    }
}
