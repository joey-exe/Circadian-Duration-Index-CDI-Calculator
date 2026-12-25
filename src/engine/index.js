/**
 * Engine adapter: Tauri IPC inside the desktop .exe, WASM in a standard browser.
 */

function isTauri() {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__ || window.__TAURI__);
}

let wasmApi = null;

async function getWasm() {
  if (wasmApi) return wasmApi;
  const mod = await import('../wasm/cdi_wasm.js');
  await mod.default();
  wasmApi = mod;
  return wasmApi;
}

async function viaJson(fnName, payload) {
  const wasm = await getWasm();
  const fn = wasm[fnName];
  if (typeof fn !== 'function') {
    throw new Error(`WASM engine is missing ${fnName}`);
  }
  return JSON.parse(fn(typeof payload === 'string' ? payload : JSON.stringify(payload)));
}

export async function analyzeActivity(request) {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('analyze_activity', { request });
  }
  return viaJson('analyze_activity_json', request);
}

export async function detectArtifacts(request) {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('detect_artifacts', { request });
  }
  return viaJson('detect_artifacts_json', request);
}

export async function suggestThresholds(request) {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('suggest_thresholds', { request });
  }
  return viaJson('suggest_thresholds_json', request);
}

export async function evaluateSupervisedModel(model, features) {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('evaluate_supervised_model', { model, features });
  }
  const wasm = await getWasm();
  return JSON.parse(
    wasm.evaluate_supervised_model_json(JSON.stringify(model), JSON.stringify(features)),
  );
}

export async function exportReport(response) {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('export_report', { response });
  }
  return viaJson('export_report_json', response);
}

export async function parseActivity(text, kind) {
  if (isTauri()) {
    const { invoke } = await import('@tauri-apps/api/core');
    return invoke('parse_activity', { text, kind });
  }
  const wasm = await getWasm();
  return JSON.parse(wasm.parse_activity_json(text, kind));
}

export function engineMode() {
  return isTauri() ? 'tauri' : 'wasm';
}

export const APP_VERSION = '4.0.0';
