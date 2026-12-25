# Offline CDI Pattern Classifier (Step 3)

This folder is the **lab-side training scaffold**. The CDI Calculator itself stays 100% client-side (Rust `cdi-core` in the Tauri `.exe` or WASM browser fallback). It never calls a backend and never requires this Python environment at runtime.

## Workflow

1. In the app, calculate CDI on a recording (or several), open **ML & Pattern Analysis**, and export features as CSV or JSON.
2. Add a `label` column using your lab codebook. Suggested names (matching the unsupervised characterizer):
   - `Consolidated Nocturnal`
   - `Consolidated Diurnal`
   - `Bimodal`
   - `Phase-Shifted`
   - `Fragmented`
   - `Arrhythmic`
3. Train a tree ensemble and export a JSON model:

```bash
python -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r ml/requirements.txt

python ml/train_classifier.py \
  --input path/to/exported_features.csv \
  --label-column label \
  --model random_forest \
  --folds 5 \
  --output supervised_model.json
```

4. In the app, load `supervised_model.json`. Inference runs in `crates/cdi-core` (Random Forest, Gradient Boosting, or logistic-regression weights). No Python is shipped with the Tauri `.exe`.

## Feature schema

See `feature_schema.json`. Columns exported by the app:

| Column | Meaning |
|---|---|
| `cdi` | Circadian Duration Index (0–1, lower = stronger consolidation) |
| `acrophaseHours` | Circular mean activity time (hours) |
| `resultantLengthR` | Circular resultant length \(R\) (0–1) |
| `interdailyStability` | IS (blank on single-day rows) |
| `intradailyVariability` | IV (fragmentation) |
| `bimodalityScore` | Time-domain two-bout score (0–1) |
| `peakCount` | Distinct circadian activity peaks |
| `autocorrelationPeak` | ClockLab-compatible autocorrelation peak |
| `detectedPeriodHours` | Period at that peak |
| `lowActivityNoiseRatio` | Fraction of activity removed by bottom 5% filtering |

Empty cells are imputed as `0` during training, matching the JS loader.

## Models

- **`random_forest`** (default): 200 trees, `max_depth=6`, balanced class weights. JSON `trees[]` is a sklearn-style node table (`childrenLeft`, `childrenRight`, `feature`, `threshold`, `value`).
- **`gradient_boosting`**: 120 trees, `max_depth=3`. JSON `estimators[iteration][class]` uses the same node table; the JS loader applies `learningRate` and softmax.

Both are evaluated with **stratified k-fold** cross-validation. The script prints **macro-F1**, a **confusion matrix**, and a per-class report, and stores those metrics on the JSON under `metrics`.

## Caveats (paper §8.2 / §8.3)

The unsupervised labels in the app are **algorithmic**, not clinically validated. A supervised JSON model is only as good as the labeled cohort you train it on. Do not describe either as a medical diagnosis.
