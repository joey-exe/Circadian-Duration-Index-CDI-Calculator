//! CSV / manual activity parsers matching v3.3.0 `CDICalculator.js`.

use serde::{Deserialize, Serialize};

use crate::domain::{detect_days_from_data, DayDetection, DomainError};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ParsedActivity {
    pub activity: Vec<f64>,
    pub detection: Option<DayDetectionDto>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DayDetectionDto {
    pub days: u32,
    pub resolution: u32,
}

impl From<DayDetection> for DayDetectionDto {
    fn from(value: DayDetection) -> Self {
        Self {
            days: value.days,
            resolution: value.resolution,
        }
    }
}

pub fn parse_manual_data(text: &str) -> Vec<f64> {
    text.split(|c: char| c == ',' || c.is_whitespace())
        .filter_map(|tok| {
            let t = tok.trim();
            if t.is_empty() {
                None
            } else {
                t.parse::<f64>().ok().filter(|v| v.is_finite())
            }
        })
        .collect()
}

pub fn parse_csv(csv_text: &str) -> Vec<f64> {
    let lines: Vec<&str> = csv_text.trim().lines().collect();
    if lines.is_empty() {
        return Vec::new();
    }
    let header = lines[0].to_ascii_lowercase();
    if header.contains("day 1") && header.contains("day 2") && header.contains("day 3") {
        let mut day1 = Vec::new();
        let mut day2 = Vec::new();
        let mut day3 = Vec::new();
        for line in lines.iter().skip(1) {
            let values: Vec<f64> = line
                .split(['\t', ','])
                .filter_map(|v| v.trim().parse::<f64>().ok())
                .collect();
            if values.len() >= 3 {
                day1.push(values[0]);
                day2.push(values[1]);
                day3.push(values[2]);
            }
        }
        day1.extend(day2);
        day1.extend(day3);
        day1
    } else {
        let mut time_bin_map: Vec<(String, Vec<f64>)> = Vec::new();
        for line in lines.iter().skip(1) {
            let values: Vec<&str> = line.split(',').map(str::trim).collect();
            if values.len() >= 2 {
                if let Ok(activity) = values[1].parse::<f64>() {
                    let time_bin = values[0].to_string();
                    if let Some((_, bucket)) = time_bin_map.iter_mut().find(|(k, _)| *k == time_bin) {
                        bucket.push(activity);
                    } else {
                        time_bin_map.push((time_bin, vec![activity]));
                    }
                }
            }
        }
        time_bin_map
            .into_iter()
            .map(|(_, activities)| activities.iter().sum::<f64>() / activities.len() as f64)
            .collect()
    }
}

pub fn parse_activity_input(text: &str, kind: &str) -> Result<ParsedActivity, DomainError> {
    let activity = if kind.eq_ignore_ascii_case("csv") {
        parse_csv(text)
    } else {
        parse_manual_data(text)
    };
    if activity.is_empty() {
        return Err(DomainError::invalid("Please provide valid activity data"));
    }
    let detection = detect_days_from_data(&activity).map(DayDetectionDto::from);
    Ok(ParsedActivity { activity, detection })
}

pub const SAMPLE_CSV: &str = "day 1\tday 2\tday 3
45\t35\t24
65\t65\t24
56\t35\t35
56\t24\t14
54\t54\t35
32\t24\t24
32\t15\t35
56\t45\t45
43\t43\t43
67\t67\t35
54\t35\t35
33\t33\t35
45\t35\t35
33\t6\t6
23\t6\t6
3\t3\t3
4\t4\t4
5\t5\t5
1\t1\t1
2\t2\t2
3\t3\t3
67\t56\t56
78\t78\t78
65\t65\t65";
