#!/usr/bin/env python3
"""Offline supervised pattern-classifier training for the CDI Calculator.

Reads the feature schema exported by the app (CSV or JSON), trains a
scikit-learn RandomForest or GradientBoosting classifier with stratified
k-fold cross-validation, reports macro-F1 and a confusion matrix, and
exports a pure-JSON tree ensemble that ``crates/cdi-core``
can load in the Tauri desktop app / WASM browser fallback. There is no
runtime Python dependency in the calculator itself.

Example
-------
    python ml/train_classifier.py \\
        --input exported_features.csv \\
        --label-column label \\
        --model random_forest \\
        --output ml/supervised_model.json

The CSV must include the columns listed in ``ml/feature_schema.json``
plus a label column. Empty cells (e.g. interdailyStability on single-day
rows) are treated as missing and filled with 0, matching the JS loader.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import GradientBoostingClassifier, RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.metrics import classification_report, confusion_matrix, f1_score
from sklearn.model_selection import StratifiedKFold, cross_val_predict
from sklearn.pipeline import Pipeline

SCHEMA_PATH = Path(__file__).resolve().parent / "feature_schema.json"

DEFAULT_FEATURE_NAMES = [
    "cdi",
    "acrophaseHours",
    "resultantLengthR",
    "interdailyStability",
    "intradailyVariability",
    "bimodalityScore",
    "peakCount",
    "autocorrelationPeak",
    "detectedPeriodHours",
    "lowActivityNoiseRatio",
]


def load_schema():
    if SCHEMA_PATH.exists():
        with SCHEMA_PATH.open() as fh:
            return json.load(fh)
    return {"schemaVersion": "1.0", "featureNames": DEFAULT_FEATURE_NAMES, "labelColumn": "label"}


def read_table(path: Path) -> pd.DataFrame:
    if path.suffix.lower() == ".json":
        payload = json.loads(path.read_text())
        if isinstance(payload, dict) and "rows" in payload:
            return pd.DataFrame(payload["rows"])
        if isinstance(payload, list):
            return pd.DataFrame(payload)
        raise ValueError("JSON must be a list of records or an object with a 'rows' array.")
    return pd.read_csv(path)


def export_tree(estimator) -> dict:
    tree = estimator.tree_
    return {
        "childrenLeft": tree.children_left.tolist(),
        "childrenRight": tree.children_right.tolist(),
        "feature": tree.feature.tolist(),
        "threshold": tree.threshold.tolist(),
        "value": tree.value.tolist(),
    }


def export_random_forest(model: RandomForestClassifier, classes, feature_names, schema_version) -> dict:
    return {
        "schemaVersion": schema_version,
        "modelType": "random_forest",
        "classes": list(classes),
        "featureNames": list(feature_names),
        "nEstimators": int(model.n_estimators),
        "trees": [export_tree(est) for est in model.estimators_],
    }


def export_gradient_boosting(model: GradientBoostingClassifier, classes, feature_names, schema_version) -> dict:
    estimators = []
    for round_estimators in model.estimators_:
        estimators.append([export_tree(est) for est in np.atleast_1d(round_estimators)])
    init_score = [0.0] * len(classes)
    return {
        "schemaVersion": schema_version,
        "modelType": "gradient_boosting",
        "classes": list(classes),
        "featureNames": list(feature_names),
        "learningRate": float(model.learning_rate),
        "initScore": init_score,
        "estimators": estimators,
    }


def build_estimator(kind: str, random_state: int):
    if kind == "random_forest":
        clf = RandomForestClassifier(
            n_estimators=200,
            max_depth=6,
            min_samples_leaf=2,
            class_weight="balanced",
            random_state=random_state,
        )
    elif kind == "gradient_boosting":
        clf = GradientBoostingClassifier(
            n_estimators=120,
            max_depth=3,
            learning_rate=0.1,
            random_state=random_state,
        )
    else:
        raise ValueError(f"Unknown model kind: {kind}")
    return Pipeline(
        [
            ("imputer", SimpleImputer(strategy="constant", fill_value=0.0)),
            ("clf", clf),
        ]
    )


def main(argv=None) -> int:
    schema = load_schema()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, help="CSV or JSON feature export from the CDI Calculator")
    parser.add_argument("--label-column", default=schema.get("labelColumn", "label"))
    parser.add_argument("--model", choices=("random_forest", "gradient_boosting"), default="random_forest")
    parser.add_argument("--folds", type=int, default=5)
    parser.add_argument("--seed", type=int, default=42)
    parser.add_argument("--output", default="supervised_model.json")
    args = parser.parse_args(argv)

    feature_names = schema.get("featureNames", DEFAULT_FEATURE_NAMES)
    frame = read_table(Path(args.input))
    missing = [name for name in feature_names if name not in frame.columns]
    if missing:
        print(f"ERROR: input is missing feature columns: {missing}", file=sys.stderr)
        print(f"Expected schema {feature_names}", file=sys.stderr)
        return 2
    if args.label_column not in frame.columns:
        print(
            f"ERROR: label column '{args.label_column}' not found. "
            "Add a 'label' column (or pass --label-column) with pattern names "
            "from the app's unsupervised set or your lab's codebook.",
            file=sys.stderr,
        )
        return 2

    labeled = frame.dropna(subset=[args.label_column]).copy()
    if labeled.empty:
        print("ERROR: no labeled rows to train on.", file=sys.stderr)
        return 2

    x = labeled[feature_names].apply(pd.to_numeric, errors="coerce")
    y = labeled[args.label_column].astype(str)
    classes, y_idx = np.unique(y, return_inverse=True)
    if len(classes) < 2:
        print("ERROR: need at least two classes in the label column.", file=sys.stderr)
        return 2

    min_class = int(np.min(np.bincount(y_idx)))
    folds = max(2, min(args.folds, min_class))
    pipeline = build_estimator(args.model, args.seed)
    cv = StratifiedKFold(n_splits=folds, shuffle=True, random_state=args.seed)
    y_pred = cross_val_predict(pipeline, x, y, cv=cv)
    macro_f1 = f1_score(y, y_pred, average="macro")
    labels = list(classes)
    matrix = confusion_matrix(y, y_pred, labels=labels)

    print(f"Rows: {len(labeled)}  Classes: {labels}  Folds: {folds}")
    print(f"Macro-F1: {macro_f1:.4f}")
    print("Confusion matrix (rows = true, columns = predicted):")
    print(pd.DataFrame(matrix, index=labels, columns=labels).to_string())
    print()
    print(classification_report(y, y_pred, digits=3))

    pipeline.fit(x, y)
    clf = pipeline.named_steps["clf"]
    if args.model == "random_forest":
        payload = export_random_forest(clf, clf.classes_, feature_names, schema.get("schemaVersion", "1.0"))
    else:
        payload = export_gradient_boosting(clf, clf.classes_, feature_names, schema.get("schemaVersion", "1.0"))

    payload["metrics"] = {
        "macroF1": float(macro_f1),
        "nRows": int(len(labeled)),
        "folds": int(folds),
        "confusionMatrix": matrix.tolist(),
        "confusionLabels": labels,
    }
    payload["disclaimer"] = (
        "Supervised model trained on labeled lab data. Predictions are not a "
        "clinical diagnosis. Validity is limited to the training cohort."
    )

    out = Path(args.output)
    out.write_text(json.dumps(payload, indent=2))
    print(f"Wrote {out.resolve()}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
