/**
 * Transparent unsupervised pattern characterization plus a plug-in loader
 * for exported supervised model JSON (tree ensembles / logistic regression).
 *
 * Unsupervised labels are algorithmic only — never claimed as clinical or
 * supervised-validated without labeled training data.
 */

const BIMODAL_SCORE_CUTOFF = 0.4;

export const PATTERN_LABELS = [
  'Consolidated Nocturnal',
  'Consolidated Diurnal',
  'Bimodal',
  'Phase-Shifted',
  'Fragmented',
  'Arrhythmic',
];

export const UNSUPERVISED_DISCLAIMER =
  'Algorithmic / unsupervised characterization based on CDI and rhythm features. Not a clinical diagnosis and not validated against labeled cohorts unless a supervised model is loaded.';

function hourInNight(h) {
  return h >= 18 || h < 6;
}

function inNocturnalCore(h) {
  return h >= 21 || h < 3;
}

function inDiurnalCore(h) {
  return h >= 9 && h < 15;
}

function clamp01(v) {
  if (v < 0) return 0;
  if (v > 1) return 1;
  return v;
}

function distanceConfidence(value, threshold, margin) {
  return clamp01(0.5 + (value - threshold) / (2 * margin));
}

/**
 * Rule-based unsupervised pattern characterization with an explicit rationale.
 * @param {{ cdi: number, resultantLengthR: number, intradailyVariability: number, bimodalityScore: number, peakCount: number, acrophaseHours: number, detectedPeriodHours: number }} features
 */
export function characterizePattern(features) {
  const cdi = features.cdi ?? 1;
  const r = features.resultantLengthR ?? 0;
  const iv = features.intradailyVariability ?? 0;
  const bc = features.bimodalityScore ?? 0;
  const peaks = features.peakCount ?? 0;
  const acro = ((features.acrophaseHours % 24) + 24) % 24;
  const period = features.detectedPeriodHours ?? 24;
  const periodOffset = Math.abs(period - 24);

  const rationale = [];
  let label = 'Fragmented';
  let confidence = 0.5;

  if (cdi >= 0.67 && r < 0.35) {
    label = 'Arrhythmic';
    confidence = clamp01(0.55 + (cdi - 0.67) + (0.35 - r));
    rationale.push(
      `CDI ${cdi.toFixed(3)} ≥ 0.67 (weak consolidation) and resultant length R ${r.toFixed(3)} < 0.35 (diffuse phase).`
    );
  } else if (bc >= BIMODAL_SCORE_CUTOFF && peaks >= 2 && cdi < 0.85) {
    label = 'Bimodal';
    confidence = clamp01(0.55 + (bc - BIMODAL_SCORE_CUTOFF) + 0.1 * Math.min(peaks - 1, 2));
    rationale.push(
      `Time-domain bimodality ${bc.toFixed(3)} ≥ ${BIMODAL_SCORE_CUTOFF} with ${peaks} distinct activity bouts separated around the circadian cycle.`
    );
  } else if (iv >= 1.2 && cdi > 0.45) {
    label = 'Fragmented';
    confidence = clamp01(0.5 + (iv - 1.2) / 2 + (cdi - 0.45));
    rationale.push(
      `Intradaily variability IV ${iv.toFixed(3)} ≥ 1.2 with CDI ${cdi.toFixed(3)} > 0.45, indicating fragmented activity.`
    );
  } else if (cdi <= 0.45 && r >= 0.4 && inNocturnalCore(acro)) {
    label = 'Consolidated Nocturnal';
    confidence = clamp01(0.55 + (0.45 - cdi) + (r - 0.4));
    rationale.push(
      `Strong consolidation (CDI ${cdi.toFixed(3)} ≤ 0.45), concentrated phase (R ${r.toFixed(3)}), acrophase ${acro.toFixed(2)} h in the nocturnal core (21:00–03:00).`
    );
  } else if (cdi <= 0.45 && r >= 0.4 && inDiurnalCore(acro)) {
    label = 'Consolidated Diurnal';
    confidence = clamp01(0.55 + (0.45 - cdi) + (r - 0.4));
    rationale.push(
      `Strong consolidation (CDI ${cdi.toFixed(3)} ≤ 0.45), concentrated phase (R ${r.toFixed(3)}), acrophase ${acro.toFixed(2)} h in the diurnal core (09:00–15:00).`
    );
  } else if (r >= 0.35 && (periodOffset >= 1.0 || (!inNocturnalCore(acro) && !inDiurnalCore(acro)))) {
    label = 'Phase-Shifted';
    confidence = clamp01(0.5 + Math.min(periodOffset / 4, 0.3) + (r - 0.35));
    rationale.push(
      `Rhythmic activity (R ${r.toFixed(3)}) with acrophase ${acro.toFixed(2)} h outside nocturnal/diurnal cores` +
        (periodOffset >= 1 ? ` and detected period ${period.toFixed(1)} h (Δ${periodOffset.toFixed(1)} h from 24 h).` : '.')
    );
  } else if (cdi <= 0.45 && r >= 0.4 && hourInNight(acro)) {
    label = 'Consolidated Nocturnal';
    confidence = 0.55;
    rationale.push(
      `CDI ${cdi.toFixed(3)} and R ${r.toFixed(3)} indicate consolidation; acrophase ${acro.toFixed(2)} h falls in the night window.`
    );
  } else if (cdi <= 0.45 && r >= 0.4) {
    label = 'Consolidated Diurnal';
    confidence = 0.55;
    rationale.push(
      `CDI ${cdi.toFixed(3)} and R ${r.toFixed(3)} indicate consolidation; acrophase ${acro.toFixed(2)} h falls in the day window.`
    );
  } else if (cdi >= 0.67) {
    label = 'Arrhythmic';
    confidence = distanceConfidence(cdi, 0.67, 0.15);
    rationale.push(`CDI ${cdi.toFixed(3)} ≥ 0.67 (weak / absent consolidation).`);
  } else {
    label = 'Fragmented';
    confidence = 0.5;
    rationale.push(
      `No stronger rule fired (CDI ${cdi.toFixed(3)}, R ${r.toFixed(3)}, IV ${iv.toFixed(3)}). Defaulting to fragmented.`
    );
  }

  const featureBreakdown = [
    { name: 'CDI', value: cdi, role: 'consolidation (lower is stronger)' },
    { name: 'Resultant length R', value: r, role: 'phase concentration (0–1)' },
    { name: 'Intradaily variability IV', value: iv, role: 'fragmentation' },
    { name: 'Bimodality score', value: bc, role: 'two-bout evidence (time domain)' },
    { name: 'Peak count', value: peaks, role: 'distinct activity bouts' },
    { name: 'Acrophase (h)', value: acro, role: 'circular mean time' },
    { name: 'Detected period (h)', value: period, role: 'autocorrelation peak' },
  ];

  return {
    label,
    confidence,
    source: 'unsupervised-rules',
    disclaimer: UNSUPERVISED_DISCLAIMER,
    rationale,
    featureBreakdown,
  };
}

function assertModelShape(model) {
  if (!model || typeof model !== 'object') {
    throw new Error('Supervised model JSON must be an object.');
  }
  const type = model.modelType || model.type;
  if (!type) {
    throw new Error('Supervised model JSON is missing modelType.');
  }
  const allowed = ['random_forest', 'gradient_boosting', 'logistic_regression'];
  if (!allowed.includes(type)) {
    throw new Error(`Unsupported modelType "${type}". Expected one of: ${allowed.join(', ')}.`);
  }
  if (!Array.isArray(model.classes) || model.classes.length === 0) {
    throw new Error('Supervised model JSON must include a non-empty classes array.');
  }
  if (!Array.isArray(model.featureNames) || model.featureNames.length === 0) {
    throw new Error('Supervised model JSON must include featureNames.');
  }
  return type;
}

/**
 * Validate and normalize an exported supervised model.
 * @param {object|string} json
 */
export function loadSupervisedModel(json) {
  const model = typeof json === 'string' ? JSON.parse(json) : json;
  const modelType = assertModelShape(model);
  return {
    ...model,
    modelType,
    loadedAt: new Date().toISOString(),
  };
}

function treePredictProba(tree, x, nClasses) {
  let node = 0;
  const left = tree.childrenLeft || tree.children_left;
  const right = tree.childrenRight || tree.children_right;
  const feature = tree.feature;
  const threshold = tree.threshold;
  const values = tree.value;
  while (left[node] !== -1 && right[node] !== -1) {
    const f = feature[node];
    const t = threshold[node];
    node = x[f] <= t ? left[node] : right[node];
  }
  const leaf = values[node];
  const counts = Array.isArray(leaf[0]) ? leaf[0] : leaf;
  const total = counts.reduce((a, b) => a + b, 0) || 1;
  const proba = new Array(nClasses).fill(0);
  for (let c = 0; c < Math.min(nClasses, counts.length); c += 1) {
    proba[c] = counts[c] / total;
  }
  return proba;
}

function meanProba(all, nClasses) {
  const acc = new Array(nClasses).fill(0);
  for (const p of all) {
    for (let c = 0; c < nClasses; c += 1) acc[c] += p[c] || 0;
  }
  const n = all.length || 1;
  return acc.map((v) => v / n);
}

function softmax(logits) {
  const max = Math.max(...logits);
  const exps = logits.map((z) => Math.exp(z - max));
  const s = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((e) => e / s);
}

function vectorFromFeatures(featureNames, features) {
  return featureNames.map((name) => {
    const v = features[name];
    if (v === null || v === undefined || v === '') return 0;
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  });
}

function argmax(arr) {
  let best = 0;
  for (let i = 1; i < arr.length; i += 1) {
    if (arr[i] > arr[best]) best = i;
  }
  return best;
}

/**
 * Infer class probabilities from a loaded supervised model.
 * @param {object} model
 * @param {object} features feature-name map (same schema as extractFeatures)
 */
export function inferSupervised(model, features) {
  if (!model) {
    throw new Error('No supervised model loaded.');
  }
  const type = model.modelType || model.type;
  const x = vectorFromFeatures(model.featureNames, features);
  const nClasses = model.classes.length;
  let proba;

  if (type === 'logistic_regression') {
    const coef = model.coef;
    const intercept = model.intercept;
    if (nClasses === 2 && (!Array.isArray(coef[0]) || typeof coef[0] === 'number')) {
      const w = Array.isArray(coef[0]) ? coef[0] : coef;
      const b = Array.isArray(intercept) ? intercept[0] : intercept;
      let z = b;
      for (let j = 0; j < w.length; j += 1) z += w[j] * x[j];
      const p1 = 1 / (1 + Math.exp(-z));
      proba = [1 - p1, p1];
    } else {
      const logits = intercept.map((b, c) => {
        let z = b;
        const w = coef[c];
        for (let j = 0; j < w.length; j += 1) z += w[j] * x[j];
        return z;
      });
      proba = softmax(logits);
    }
  } else if (type === 'random_forest') {
    const trees = model.trees || [];
    if (!trees.length) throw new Error('Random forest model has no trees.');
    proba = meanProba(
      trees.map((tree) => treePredictProba(tree, x, nClasses)),
      nClasses
    );
  } else if (type === 'gradient_boosting') {
    // Multi-class GB: estimators[iteration][class] regression trees; raw = init + lr * sum
    const estimators = model.estimators || model.trees;
    const learningRate = model.learningRate ?? model.learning_rate ?? 0.1;
    const initScore = model.initScore || model.init_score || new Array(nClasses).fill(0);
    if (!estimators || !estimators.length) {
      throw new Error('Gradient boosting model has no estimators.');
    }
    const raw = initScore.slice();
    for (const round of estimators) {
      const perClass = Array.isArray(round) ? round : [round];
      for (let c = 0; c < Math.min(nClasses, perClass.length); c += 1) {
        const leaf = regressionLeafValue(perClass[c], x);
        raw[c] += learningRate * leaf;
      }
    }
    proba = softmax(raw);
  } else {
    throw new Error(`Unsupported modelType "${type}".`);
  }

  const index = argmax(proba);
  return {
    label: model.classes[index],
    confidence: proba[index],
    probabilities: model.classes.map((cls, i) => ({ class: cls, probability: proba[i] })),
    source: 'supervised-json',
    modelType: type,
    disclaimer:
      'Prediction from a user-loaded supervised model trained on labeled lab cohorts. Validity depends on that training set — not a clinical diagnosis.',
  };
}

function regressionLeafValue(tree, x) {
  let node = 0;
  const left = tree.childrenLeft || tree.children_left;
  const right = tree.childrenRight || tree.children_right;
  const feature = tree.feature;
  const threshold = tree.threshold;
  const values = tree.value;
  while (left[node] !== -1 && right[node] !== -1) {
    node = x[feature[node]] <= threshold[node] ? left[node] : right[node];
  }
  const leaf = values[node];
  if (typeof leaf === 'number') return leaf;
  if (Array.isArray(leaf)) {
    if (typeof leaf[0] === 'number') return leaf[0];
    if (Array.isArray(leaf[0])) return leaf[0][0];
  }
  return 0;
}

export function characterizeWithOptionalSupervised(features, supervisedModel) {
  const unsupervised = characterizePattern(features);
  if (!supervisedModel) {
    return { unsupervised, supervised: null, primary: unsupervised };
  }
  try {
    const supervised = inferSupervised(supervisedModel, features);
    return { unsupervised, supervised, primary: supervised };
  } catch (error) {
    return {
      unsupervised,
      supervised: { error: error.message },
      primary: unsupervised,
    };
  }
}
