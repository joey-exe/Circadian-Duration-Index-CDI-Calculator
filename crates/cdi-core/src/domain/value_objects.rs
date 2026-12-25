//! Self-validating value objects (ubiquitous language).

use serde::{Deserialize, Serialize};

use super::constants::{
    CIRCADIAN_PERIOD_MAX_HOURS, CIRCADIAN_PERIOD_MIN_HOURS, DEFAULT_MODERATE_THRESHOLD, DEFAULT_STRONG_THRESHOLD,
    STANDARD_PERIOD_HOURS, SUPPORTED_RESOLUTIONS_MINUTES,
};
use super::error::DomainError;

/// Circadian Duration Index in `[0, 1]`. Lower is stronger consolidation.
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd, Serialize, Deserialize)]
pub struct CdiScore(f64);

impl CdiScore {
    pub fn try_new(value: f64) -> Result<Self, DomainError> {
        if !value.is_finite() || !(0.0..=1.0).contains(&value) {
            return Err(DomainError::InvalidCdiScore(value));
        }
        Ok(Self(value))
    }

    #[inline]
    pub fn get(self) -> f64 {
        self.0
    }
}

/// Intrinsic circadian period τ, constrained to the ClockLab 20–28 h window
/// used by this calculator (and the paper's non-24 h normalization).
#[derive(Clone, Copy, Debug, PartialEq, PartialOrd, Serialize, Deserialize)]
pub struct CircadianPeriod(f64);

impl CircadianPeriod {
    pub fn standard() -> Self {
        Self(STANDARD_PERIOD_HOURS)
    }

    pub fn try_new(hours: f64) -> Result<Self, DomainError> {
        if !hours.is_finite() || !(CIRCADIAN_PERIOD_MIN_HOURS..=CIRCADIAN_PERIOD_MAX_HOURS).contains(&hours) {
            return Err(DomainError::InvalidCircadianPeriod(hours));
        }
        Ok(Self(hours))
    }

    #[inline]
    pub fn hours(self) -> f64 {
        self.0
    }
}

impl Default for CircadianPeriod {
    fn default() -> Self {
        Self::standard()
    }
}

/// Bin width in minutes. Auto-detection uses 15/30/45/60; analysis accepts any
/// positive minute resolution so uploaded ClockLab exports keep their native binning.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub struct TimeResolution(u32);

impl TimeResolution {
    pub const MINUTES_60: Self = Self(60);
    pub const MINUTES_30: Self = Self(30);
    pub const MINUTES_15: Self = Self(15);
    pub const MINUTES_45: Self = Self(45);

    pub fn try_new(minutes: u32) -> Result<Self, DomainError> {
        if minutes == 0 {
            return Err(DomainError::InvalidTimeResolution(minutes));
        }
        Ok(Self(minutes))
    }

    pub fn supported() -> &'static [u32] {
        &SUPPORTED_RESOLUTIONS_MINUTES
    }

    #[inline]
    pub fn minutes(self) -> u32 {
        self.0
    }

    #[inline]
    pub fn bins_per_hour(self) -> f64 {
        60.0 / f64::from(self.0)
    }
}

impl Default for TimeResolution {
    fn default() -> Self {
        Self::MINUTES_30
    }
}

/// Custom Strong / Moderate CDI boundaries.
/// Invariant: `0 < strong < moderate ≤ 1`.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct ThresholdCalibration {
    strong: f64,
    moderate: f64,
}

impl ThresholdCalibration {
    pub fn paper_defaults() -> Self {
        Self {
            strong: DEFAULT_STRONG_THRESHOLD,
            moderate: DEFAULT_MODERATE_THRESHOLD,
        }
    }

    pub fn try_new(strong: f64, moderate: f64) -> Result<Self, DomainError> {
        if !(strong.is_finite() && moderate.is_finite() && strong > 0.0 && strong < moderate && moderate <= 1.0) {
            return Err(DomainError::InvalidThresholds { strong, moderate });
        }
        Ok(Self { strong, moderate })
    }

    #[inline]
    pub fn strong(self) -> f64 {
        self.strong
    }

    #[inline]
    pub fn moderate(self) -> f64 {
        self.moderate
    }

    /// Displayed weak bound: just above moderate (paper default 0.67).
    pub fn weak_display(self) -> f64 {
        (self.moderate + 0.01).min(1.0)
    }
}

impl Default for ThresholdCalibration {
    fn default() -> Self {
        Self::paper_defaults()
    }
}

/// Non-negative finite activity counts for one recording (concatenated days allowed).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct ActivitySeries(Vec<f64>);

impl ActivitySeries {
    pub fn try_new(values: Vec<f64>) -> Result<Self, DomainError> {
        if values.is_empty() {
            return Err(DomainError::EmptyActivity);
        }
        for (index, &value) in values.iter().enumerate() {
            if !value.is_finite() || value < 0.0 {
                return Err(DomainError::NegativeActivity { index, value });
            }
        }
        Ok(Self(values))
    }

    pub fn as_slice(&self) -> &[f64] {
        &self.0
    }

    pub fn to_vec(&self) -> Vec<f64> {
        self.0.clone()
    }

    pub fn len(&self) -> usize {
        self.0.len()
    }

    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl AsRef<[f64]> for ActivitySeries {
    fn as_ref(&self) -> &[f64] {
        self.as_slice()
    }
}
