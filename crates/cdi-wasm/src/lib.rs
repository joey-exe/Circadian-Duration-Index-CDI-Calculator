//! Browser fallback: the same `cdi-core` engine compiled to WebAssembly.

use cdi_core::{
    analyze_activity, detect_artifacts_command, evaluate_supervised_model, export_report, parse_activity_input,
    suggest_thresholds, AnalyzeRequest, CircadianFeatures, APP_VERSION,
};
use wasm_bindgen::prelude::*;

fn js_err(err: impl ToString) -> JsValue {
    JsValue::from_str(&err.to_string())
}

#[wasm_bindgen]
pub fn version() -> String {
    APP_VERSION.to_string()
}

#[wasm_bindgen]
pub fn analyze_activity_json(json: &str) -> Result<String, JsValue> {
    let request: AnalyzeRequest = serde_json::from_str(json).map_err(js_err)?;
    let response = analyze_activity(request).map_err(js_err)?;
    serde_json::to_string(&response).map_err(js_err)
}

#[wasm_bindgen]
pub fn detect_artifacts_json(json: &str) -> Result<String, JsValue> {
    let request: AnalyzeRequest = serde_json::from_str(json).map_err(js_err)?;
    let report = detect_artifacts_command(request).map_err(js_err)?;
    serde_json::to_string(&report).map_err(js_err)
}

#[wasm_bindgen]
pub fn suggest_thresholds_json(json: &str) -> Result<String, JsValue> {
    let request: AnalyzeRequest = serde_json::from_str(json).map_err(js_err)?;
    let suggestion = suggest_thresholds(request).map_err(js_err)?;
    serde_json::to_string(&suggestion).map_err(js_err)
}

#[wasm_bindgen]
pub fn evaluate_supervised_model_json(model_json: &str, features_json: &str) -> Result<String, JsValue> {
    let model: serde_json::Value = serde_json::from_str(model_json).map_err(js_err)?;
    let features: CircadianFeatures = serde_json::from_str(features_json).map_err(js_err)?;
    let inference = evaluate_supervised_model(&model, &features).map_err(js_err)?;
    serde_json::to_string(&inference).map_err(js_err)
}

#[wasm_bindgen]
pub fn export_report_json(analysis_json: &str) -> Result<String, JsValue> {
    let response: cdi_core::AnalyzeResponse = serde_json::from_str(analysis_json).map_err(js_err)?;
    let report = export_report(&response);
    serde_json::to_string(&report).map_err(js_err)
}

#[wasm_bindgen]
pub fn parse_activity_json(text: &str, kind: &str) -> Result<String, JsValue> {
    let parsed = parse_activity_input(text, kind).map_err(js_err)?;
    serde_json::to_string(&parsed).map_err(js_err)
}
