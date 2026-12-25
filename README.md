# Circadian Duration Index (CDI) Calculator

Offline research workbench for the Circadian Duration Index method of Richardson et al. (2023). **v4.0.0** ships as a **Rust-powered Tauri v2 desktop app** (downloadable Windows `.exe`) with a Mycelium UI frontend. The circadian math and ML modules live in a pure Rust crate — no Python runtime, no network calls.

**Tool created by Joey Taylor | Methodology by Dr. Melissa E. Richardson PhD**

**Live web app (WASM):** https://joey-exe.github.io/Circadian-Duration-Index-CDI-Calculator/

---

## Download the Windows `.exe`

GitHub Actions builds an NSIS installer **and** a standalone portable `cdi-calculator.exe` on every push to `main`, every `v*` tag, and on `workflow_dispatch`.

1. Open **Actions → Build Windows EXE** and download the `cdi-calculator-windows` artifact, **or**
2. On a version tag, grab the files attached to the GitHub Release.

Run `cdi-calculator.exe` (portable) or the NSIS installer. The app is self-contained and **offline-ready**.

The Windows / desktop icon is the circadian ring artwork in `src-tauri/icons/` (source `src-tauri/app-icon.png`). To regenerate: `npx tauri icon src-tauri/app-icon.png -o src-tauri/icons`.

---

## Quickstart (development)

**Prerequisites:** Rust stable (1.82+; Tauri v2 currently needs ~1.92), Node 22+, system WebView (WebView2 on Windows).

```bash
npm install
cargo test --workspace
cargo clippy --workspace --all-targets -- -D warnings
npm test
npm run build          # Vite UI + WASM browser fallback
```

### Desktop (Tauri v2)

```bash
npm run tauri:dev      # or: cargo tauri dev
npm run tauri:build    # or: cargo tauri build
```

Windows bundles (Cargo workspace root `target/`): NSIS installer under `target/release/bundle/nsis/` and portable `target/release/cdi-calculator.exe`.

A Linux checkout can `cargo check -p cdi-core -p cdi-cli --target x86_64-pc-windows-gnu` when that rustup target is installed. Producing a real `.exe` still needs a Windows linker (MSVC on `windows-latest`, or MinGW/`cargo-xwin`). This repo’s GitHub Actions workflow is the supported Windows binary path.

### Browser preview (WASM fallback)

```bash
npm run build
npm run preview        # http://localhost:4173
```

The UI calls Tauri `invoke` inside the `.exe` and the same `cdi-core` engine compiled to WASM in a normal browser. Both paths are local; nothing is sent to a server.

### CLI

```bash
cargo run -p cdi-cli -- --sample
cargo run -p cdi-cli -- --csv path/to/activity.csv
```

---

## Architecture (Domain-Driven Design)

```
crates/cdi-core/     Pure domain + offline ML (zero UI/Tauri deps)
crates/cdi-cli/      JSON CLI
crates/cdi-wasm/     wasm-bindgen wrapper for the browser fallback
src-tauri/           Tauri v2 host, typed IPC commands
src/                 Mycelium UI (Vite + React)
ml/                  Optional Python training scaffold (unchanged JSON schema v1.0)
```

**Domain value objects:** `CdiScore`, `CircadianPeriod` (20–28 h), `TimeResolution`, `ThresholdCalibration` (`0 < strong < moderate ≤ 1`), `ActivitySeries`.

**Circadian algorithms** match v3.3.0 / the CDI paper: bottom 5% filtering, circular CDI (Appendix A: 48 bins, 16-bin bout → `16/48 = 0.333`), non-24 h normalization, free-running phase shift `Δφ = τ − 24 h`, multi-day averaging & alignment, ClockLab-compatible autocorrelation.

**Offline ML** (deterministic, seeded, no Python at runtime): feature schema v1.0, MAD + Isolation Forest artifacts (opt-in, off by default), k-means++ (k=3) adaptive thresholds, CUSUM longitudinal tracking, unsupervised pattern labels, JSON Random Forest / Gradient Boosting / logistic regression loader compatible with `ml/train_classifier.py`.

---

## Mycelium UI

Daylight Technical (default) and Command Dark. Dark Slate command deck (`#0f172a` / `#0b1324`) with Orbital Cyan accents (`#0284c7` / `#38bdf8`). IBM Plex Sans + Mono. GovCon strip: `RESEARCH WORKBENCH · OFFLINE-READY · LOCAL RUST ENGINE`.

The **CDI Interpretation** card uses a fixed **4-column grid** so Strong / Moderate / Weak rows align (badge, operator, input, description).

Semantic color: Emerald = Strong, Amber = Moderate/artifacts, Crimson = Weak/arrhythmic/error, Orbital Cyan = informational.

---

## Data

Paste counts, upload CSV, or click **Sample** (3-day hourly table, CDI ≈ 0.708 Weak). Auto-detects 15/30/45/60 min bins and 1–14 days.

Cite Richardson, M.E.S., et al. (2023). *Scientific Reports* 13:14423. https://doi.org/10.1038/s41598-023-41029-0

Technical support: joey.taylor.exe@gmail.com · Research support: mrichardson@oakwood.edu
