//! Application façade: typed commands consumed by Tauri IPC and the WASM fallback.

mod csv;
mod service;

pub use csv::{parse_activity_input, ParsedActivity};
pub use service::{
    analyze_activity, detect_artifacts_command, evaluate_supervised_model, export_report, suggest_thresholds,
    AnalyzeRequest, AnalyzeResponse, ExportReport, SupervisedEvalRequest,
};
