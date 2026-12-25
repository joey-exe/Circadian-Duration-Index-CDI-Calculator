use cdi_core::{
    analyze_activity as core_analyze, detect_artifacts_command, evaluate_supervised_model as core_eval,
    export_report as core_export, parse_activity_input, suggest_thresholds as core_suggest, AnalyzeRequest,
    AnalyzeResponse, CircadianFeatures, ExportReport, ParsedActivity, APP_VERSION,
};

#[tauri::command]
fn app_version() -> String {
    APP_VERSION.to_string()
}

#[tauri::command]
fn analyze_activity(request: AnalyzeRequest) -> Result<AnalyzeResponse, String> {
    core_analyze(request).map_err(|e| e.to_string())
}

#[tauri::command]
fn detect_artifacts(request: AnalyzeRequest) -> Result<cdi_core::ml::ArtifactReport, String> {
    detect_artifacts_command(request).map_err(|e| e.to_string())
}

#[tauri::command]
fn suggest_thresholds(request: AnalyzeRequest) -> Result<cdi_core::ml::ThresholdSuggestion, String> {
    core_suggest(request).map_err(|e| e.to_string())
}

#[tauri::command]
fn evaluate_supervised_model(
    model: serde_json::Value,
    features: CircadianFeatures,
) -> Result<cdi_core::ml::SupervisedInference, String> {
    core_eval(&model, &features).map_err(|e| e.to_string())
}

#[tauri::command]
fn export_report(response: AnalyzeResponse) -> Result<ExportReport, String> {
    Ok(core_export(&response))
}

#[tauri::command]
fn parse_activity(text: String, kind: String) -> Result<ParsedActivity, String> {
    parse_activity_input(&text, &kind).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            app_version,
            analyze_activity,
            detect_artifacts,
            suggest_thresholds,
            evaluate_supervised_model,
            export_report,
            parse_activity,
        ])
        .run(tauri::generate_context!())
        .expect("error while running CDI Calculator");
}
