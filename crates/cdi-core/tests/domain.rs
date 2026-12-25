use cdi_core::domain::DetectedPeriod;
use cdi_core::{
    apply_bottom5_percent_filter, autocorrelation_peak, calculate_cdi, compute_phase_shift_hours, compute_shift_bins,
    detect_circadian_period, detect_days_from_data, parse_multi_day_data, select_effective_period,
    should_auto_phase_shift, CdiOptions,
};

fn paper_48_bin_series() -> Vec<f64> {
    let mut data = vec![1.0; 48];
    for i in 0..16 {
        data[(36 + i) % 48] = 50.0;
    }
    data
}

#[test]
fn bottom5_matches_algorithm_1() {
    let activity = vec![1.0, 2.0, 2.0, 3.0, 45.0, 65.0, 56.0, 54.0, 67.0, 43.0];
    let result = apply_bottom5_percent_filter(&activity);
    assert_eq!(result.index, ((10.0_f64 * 0.05).floor()) as usize);
    assert_eq!(result.index, 0);
    assert!((result.threshold - 1.0).abs() < 1e-12);
    assert_eq!(result.filtered[0], 0.0);
    assert_eq!(&result.filtered[1..], &activity[1..]);
}

#[test]
fn bottom5_zeros_noise_on_48_bin_bout() {
    let data = paper_48_bin_series();
    let result = apply_bottom5_percent_filter(&data);
    assert_eq!(result.index, 2);
    let active: Vec<f64> = result.filtered.iter().copied().filter(|v| *v > 0.0).collect();
    assert_eq!(active.len(), 16);
    assert!(active.iter().all(|v| *v == 50.0));
}

#[test]
fn appendix_a_circular_cdi_is_one_third() {
    let result = calculate_cdi(
        &paper_48_bin_series(),
        CdiOptions {
            resolution: 30,
            period_hours: 24.0,
            ..CdiOptions::default()
        },
    )
    .expect("CDI");
    assert!((result.cdi - 16.0 / 48.0).abs() < 1e-12);
    assert!((result.cdi - 0.333).abs() < 5e-4);
    assert_eq!(result.bins_to95_percent, 16);
    assert_eq!(result.onset_bin, 36);
    assert_eq!(result.time_range95_percent.start_time_formatted, "18:00");
    assert_eq!(format!("{:.3}", result.cdi), "0.333");
    // Existing calculator uses CDI <= 0.33 for Strong; 16/48 = 0.333… is Moderate.
    assert_eq!(result.consolidation.as_str(), "Moderate");
    assert!((result.hours_to95_percent - 8.0).abs() < 1e-5);
}

#[test]
fn empty_or_zero_series_returns_none() {
    assert!(calculate_cdi(
        &[],
        CdiOptions {
            resolution: 30,
            ..CdiOptions::default()
        }
    )
    .is_none());
    assert!(calculate_cdi(
        &[0.0, 0.0, 0.0, 0.0],
        CdiOptions {
            resolution: 60,
            period_hours: 4.0,
            ..CdiOptions::default()
        }
    )
    .is_none());
}

#[test]
fn custom_thresholds_reclassify_without_changing_cdi() {
    let data = paper_48_bin_series();
    let a = calculate_cdi(
        &data,
        CdiOptions {
            resolution: 30,
            strong_threshold: 0.33,
            moderate_threshold: 0.66,
            ..CdiOptions::default()
        },
    )
    .unwrap();
    let b = calculate_cdi(
        &data,
        CdiOptions {
            resolution: 30,
            strong_threshold: 0.2,
            moderate_threshold: 0.4,
            ..CdiOptions::default()
        },
    )
    .unwrap();
    assert_eq!(a.cdi, b.cdi);
    assert_eq!(a.consolidation.as_str(), "Moderate");
    assert_eq!(b.consolidation.as_str(), "Moderate");
}

#[test]
fn phase_shift_delta_phi() {
    assert_eq!(compute_phase_shift_hours(25.0, 24.0), 1.0);
    assert!((compute_phase_shift_hours(23.7, 24.0) + 0.3).abs() < 1e-12);
    assert_eq!(compute_phase_shift_hours(21.0, 24.0), -3.0);
    assert_eq!(compute_phase_shift_hours(27.0, 24.0), 3.0);
    assert_eq!(compute_phase_shift_hours(24.0, 24.0), 0.0);
}

#[test]
fn shift_bins_js_round() {
    assert_eq!(compute_shift_bins(1.0, 30), 2);
    assert_eq!(compute_shift_bins(-0.5, 30), -1);
    assert_eq!(compute_shift_bins(1.0, 60), 1);
}

#[test]
fn cumulative_shift_days() {
    use cdi_core::domain::cumulative_shift_bins;
    let shift_bins = compute_shift_bins(1.0, 30);
    assert_eq!(cumulative_shift_bins(0, shift_bins, 48), 0);
    assert_eq!(cumulative_shift_bins(1, shift_bins, 48), 2);
    assert_eq!(cumulative_shift_bins(2, shift_bins, 48), 4);
}

#[test]
fn multi_day_averaging() {
    let data = vec![1.0, 3.0, 5.0, 7.0];
    let averaged = parse_multi_day_data(&data, 2, false, 1).unwrap();
    assert_eq!(averaged, vec![3.0, 5.0]);
}

#[test]
fn period_lengthening_rotates() {
    let day1 = [10.0, 20.0, 30.0, 40.0];
    let day2 = [10.0, 20.0, 30.0, 40.0];
    let mut data = day1.to_vec();
    data.extend_from_slice(&day2);
    let aligned = parse_multi_day_data(&data, 2, true, 1).unwrap();
    assert_eq!(&aligned[..4], &day1);
    assert_eq!(&aligned[4..], &[20.0, 30.0, 40.0, 10.0]);
}

#[test]
fn auto_period_requires_high_r_and_three_days() {
    let high = DetectedPeriod {
        period: 25.0,
        correlation: 0.84,
        confidence: "high".into(),
    };
    let medium = DetectedPeriod {
        period: 22.0,
        correlation: 0.496,
        confidence: "medium".into(),
    };
    let (period, mode) = select_effective_period(Some(&high), 3, true, false, 24.0);
    assert!((period - 25.0).abs() < 1e-12);
    assert_eq!(mode, "auto-applied");

    let (period, mode) = select_effective_period(Some(&medium), 3, true, false, 24.0);
    assert!((period - 24.0).abs() < 1e-12);
    assert_eq!(mode, "default");

    let (period, mode) = select_effective_period(Some(&high), 2, true, false, 24.0);
    assert!((period - 24.0).abs() < 1e-12);
    assert_eq!(mode, "default");

    let (period, mode) = select_effective_period(Some(&high), 3, true, true, 23.7);
    assert!((period - 23.7).abs() < 1e-12);
    assert_eq!(mode, "manual");

    let (period, mode) = select_effective_period(Some(&high), 3, false, true, 23.7);
    assert!((period - 24.0).abs() < 1e-12);
    assert_eq!(mode, "locked");

    assert!(should_auto_phase_shift(Some(&high), 3, true, "auto-applied"));
    assert!(!should_auto_phase_shift(Some(&medium), 3, true, "default"));
    assert!(!should_auto_phase_shift(Some(&high), 3, false, "locked"));
    let tau24 = DetectedPeriod {
        period: 24.0,
        correlation: 0.84,
        confidence: "high".into(),
    };
    assert!(!should_auto_phase_shift(Some(&tau24), 3, true, "auto-applied"));
}

#[test]
fn autocorrelation_detects_24h() {
    let mut day = Vec::new();
    for h in 0..24 {
        day.push(if (18..24).contains(&h) || h < 6 { 40.0 } else { 2.0 });
    }
    let mut data = day.clone();
    data.extend_from_slice(&day);
    data.extend_from_slice(&day);
    let detected = detect_circadian_period(&data, 60, None, None, None).unwrap();
    assert_eq!(detected.period, 24.0);
    assert!(detected.correlation > 0.3);
    let (period, peak, _) = autocorrelation_peak(&data, 60, None, None);
    assert_eq!(period, 24.0);
    assert!(peak > 0.0);
}

#[test]
fn auto_detect_resolution_and_days() {
    let data = vec![1.0; 72];
    let det = detect_days_from_data(&data).unwrap();
    assert_eq!(det.days, 3);
    assert_eq!(det.resolution, 60);

    let data = vec![1.0; 48];
    let det = detect_days_from_data(&data).unwrap();
    assert_eq!(det.days, 1);
    assert_eq!(det.resolution, 30);
}

#[test]
fn threshold_calibration_enforces_invariant() {
    use cdi_core::ThresholdCalibration;
    assert!(ThresholdCalibration::try_new(0.0, 0.66).is_err());
    assert!(ThresholdCalibration::try_new(0.7, 0.66).is_err());
    assert!(ThresholdCalibration::try_new(0.33, 0.66).is_ok());
    assert!(ThresholdCalibration::try_new(0.2, 1.0).is_ok());
}
