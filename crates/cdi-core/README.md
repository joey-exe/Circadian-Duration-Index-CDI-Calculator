# cdi-core

Pure Rust domain crate for the Circadian Duration Index (Richardson et al., 2023).

- `domain/` — value objects and circadian algorithms (zero UI/Tauri dependencies)
- `ml/` — offline feature extraction, artifact detection, clustering, CUSUM, pattern labels, supervised JSON models
- `application/` — analysis façade consumed by the Tauri desktop app and the WASM/browser fallback

Numerical behavior matches the v3.3.0 calculator engine (now shipped as CDI Calculator v4.0.1).
