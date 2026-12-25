import React, { useRef } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  Brain,
  Download,
  Info,
  Layers,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { FEATURE_DESCRIPTIONS, FEATURE_NAMES } from '../ml/features';

function cx(...parts) {
  return parts.filter(Boolean).join(' ');
}

function formatNum(value, digits = 3) {
  if (value === null || value === undefined || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}

function formatHour(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  const h = ((Number(value) % 24) + 24) % 24;
  const hour = Math.floor(h);
  const minute = Math.round((h - hour) * 60);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

const MLAnalysisPanel = ({
  darkMode,
  analysis,
  artifactDetectionEnabled,
  onToggleArtifactDetection,
  excludedBinSet,
  onToggleBin,
  onExcludeAllFlagged,
  onClearExclusions,
  onApplySuggestedThresholds,
  onExportFeatures,
  onLoadSupervisedModel,
  onClearSupervisedModel,
  supervisedModel,
  resolution,
}) => {
  const modelInputRef = useRef(null);
  const card = darkMode ? 'bg-gray-800 text-gray-100' : 'bg-white text-gray-800';
  const muted = darkMode ? 'text-gray-400' : 'text-gray-600';
  const border = darkMode ? 'border-gray-700' : 'border-gray-200';

  if (!analysis) {
    return (
      <div className={cx('rounded-lg shadow-lg p-8 text-center', card)}>
        <Brain className={cx('w-12 h-12 mx-auto mb-3', darkMode ? 'text-cyan-400' : 'text-cyan-600')} aria-hidden="true" />
        <h3 className="text-lg font-semibold mb-1">ML &amp; Pattern Analysis</h3>
        <p className={muted}>
          Calculate CDI first. Feature extraction, artifact flags, clustering, and pattern
          characterization run entirely on this device — no network calls, no training data required.
        </p>
      </div>
    );
  }

  const features = analysis.features?.features || {};
  const flaggedBins = (analysis.artifacts?.bins || []).filter((b) => b.flagged);
  const pattern = analysis.pattern?.primary || analysis.pattern?.unsupervised;
  const clustering = analysis.clustering;
  const longitudinal = analysis.longitudinal;
  const chartData = (longitudinal?.daily || []).map((d) => ({
    day: d.dayNumber,
    cdi: d.cdi,
    acrophaseHours: d.acrophaseHours,
  }));

  const handleModelFile = (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        onLoadSupervisedModel(JSON.parse(String(reader.result)));
      } catch (error) {
        alert(`Could not load supervised model JSON: ${error.message}`);
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const trendColor =
    longitudinal?.trend === 'recovery'
      ? 'text-emerald-600'
      : longitudinal?.trend === 'disruption'
        ? 'text-red-700'
        : darkMode
          ? 'text-cyan-300'
          : 'text-cyan-800';

  return (
    <div className="space-y-6" role="region" aria-label="ML and pattern analysis">
      <div className={cx('rounded-lg shadow-lg p-6', card)}>
        <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
          <div className="flex items-center gap-2">
            <Brain className={darkMode ? 'w-6 h-6 text-cyan-400' : 'w-6 h-6 text-cyan-600'} aria-hidden="true" />
            <div>
              <h2 className="text-xl font-bold">ML &amp; Pattern Analysis</h2>
              <p className={cx('text-xs mt-0.5', muted)}>
                Offline unsupervised modules. Labels are algorithmic — not a clinical diagnosis.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onExportFeatures('csv')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-md bg-cyan-700 text-white hover:bg-cyan-800 focus:outline-none focus:ring-2 focus:ring-cyan-400"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => onExportFeatures('json')}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-md bg-indigo-600 text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Export JSON
            </button>
          </div>
        </div>

        <div
          className={cx(
            'p-3 rounded-md text-xs flex items-start gap-2',
            darkMode ? 'bg-cyan-950/40 border border-cyan-800 text-cyan-100' : 'bg-cyan-50 border border-cyan-200 text-cyan-900'
          )}
          role="note"
        >
          <Info className="w-4 h-4 mt-0.5 flex-shrink-0" aria-hidden="true" />
          <p>
            Feature schema v{analysis.features?.schemaVersion || '1.0'} is the same schema consumed by
            {' '}<code>ml/train_classifier.py</code>. Load a trained JSON model below once you have labeled lab data.
          </p>
        </div>
      </div>

      {/* Features */}
      <section className={cx('rounded-lg shadow-lg p-6', card)} aria-labelledby="ml-features-heading">
        <h3 id="ml-features-heading" className="text-lg font-semibold mb-3 flex items-center gap-2">
          <Activity className="w-5 h-5 text-cyan-600" aria-hidden="true" />
          Circadian rhythm features
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <caption className="sr-only">Extracted circadian features</caption>
            <thead>
              <tr className={cx('text-left border-b', border)}>
                <th className="py-2 pr-3 font-semibold">Feature</th>
                <th className="py-2 pr-3 font-semibold">Value</th>
                <th className="py-2 font-semibold">Meaning</th>
              </tr>
            </thead>
            <tbody>
              {FEATURE_NAMES.map((name) => (
                <tr key={name} className={cx('border-b', border)}>
                  <td className="py-2 pr-3 font-mono text-xs">{name}</td>
                  <td className="py-2 pr-3 font-medium">
                    {name === 'acrophaseHours' ? formatHour(features[name]) : formatNum(features[name])}
                    {name === 'acrophaseHours' && features[name] != null ? (
                      <span className={cx('ml-2 text-xs', muted)}>({formatNum(features[name], 2)} h)</span>
                    ) : null}
                  </td>
                  <td className={cx('py-2 text-xs', muted)}>{FEATURE_DESCRIPTIONS[name]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Artifacts */}
      <section className={cx('rounded-lg shadow-lg p-6', card)} aria-labelledby="ml-artifact-heading">
        <h3 id="ml-artifact-heading" className="text-lg font-semibold mb-3 flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-amber-500" aria-hidden="true" />
          Artifact flags (opt-in)
        </h3>
        <label className="flex items-start gap-2 text-sm mb-4">
          <input
            type="checkbox"
            className="mt-1 rounded border-gray-400 text-amber-600 focus:ring-amber-400"
            checked={artifactDetectionEnabled}
            onChange={(e) => onToggleArtifactDetection(e.target.checked)}
          />
          <span>
            Detect sensor spikes, cage-change bursts, and flatline dropouts <strong>before</strong> bottom 5% filtering.
            Unsupervised MAD + Isolation Forest (seeded, reproducible). Off by default so classic CDI is unchanged.
          </span>
        </label>

        {!artifactDetectionEnabled ? (
          <p className={cx('text-sm', muted)}>Enable the toggle to score bins and compare raw vs cleaned CDI.</p>
        ) : (
          <>
            <div className="grid sm:grid-cols-3 gap-3 mb-4">
              <div className="p-3 rounded-md bg-amber-50 border border-amber-200">
                <div className="text-2xl font-bold text-amber-700">{analysis.artifacts.flaggedCount}</div>
                <div className="text-xs text-amber-800">Flagged bins</div>
              </div>
              <div className="p-3 rounded-md bg-cyan-50 border border-cyan-200">
                <div className="text-2xl font-bold text-cyan-800">{formatNum(analysis.rawCdi?.cdi)}</div>
                <div className="text-xs text-cyan-900">Raw CDI</div>
              </div>
              <div className="p-3 rounded-md bg-indigo-50 border border-indigo-200">
                <div className="text-2xl font-bold text-indigo-800">{formatNum(analysis.cleanedCdi?.cdi)}</div>
                <div className="text-xs text-indigo-900">
                  Cleaned CDI
                  {analysis.cdiDelta != null && (
                    <span className={analysis.cdiDelta < 0 ? ' text-emerald-700' : analysis.cdiDelta > 0 ? ' text-red-700' : ''}>
                      {' '}Δ {analysis.cdiDelta >= 0 ? '+' : ''}{formatNum(analysis.cdiDelta)}
                    </span>
                  )}
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 mb-3">
              <button
                type="button"
                onClick={onExcludeAllFlagged}
                className="px-3 py-1.5 text-sm rounded-md bg-amber-500 text-white hover:bg-amber-600 focus:outline-none focus:ring-2 focus:ring-amber-300"
              >
                Exclude all flagged
              </button>
              <button
                type="button"
                onClick={onClearExclusions}
                className="px-3 py-1.5 text-sm rounded-md bg-gray-200 text-gray-800 hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-400"
              >
                Keep all bins
              </button>
            </div>
            {flaggedBins.length === 0 ? (
              <p className={cx('text-sm', muted)}>No bins exceeded the MAD / Isolation Forest thresholds.</p>
            ) : (
              <div className="overflow-x-auto max-h-64 overflow-y-auto">
                <table className="w-full text-xs">
                  <caption className="sr-only">Flagged artifact bins</caption>
                  <thead>
                    <tr className={cx('text-left border-b', border)}>
                      <th className="py-1 pr-2">Exclude</th>
                      <th className="py-1 pr-2">Bin</th>
                      <th className="py-1 pr-2">Time</th>
                      <th className="py-1 pr-2">Kind</th>
                      <th className="py-1 pr-2">Activity</th>
                      <th className="py-1 pr-2">MAD z</th>
                      <th className="py-1">IF score</th>
                    </tr>
                  </thead>
                  <tbody>
                    {flaggedBins.map((bin) => (
                      <tr key={bin.bin} className={cx('border-b', border)}>
                        <td className="py-1 pr-2">
                          <input
                            type="checkbox"
                            aria-label={`Exclude bin ${bin.bin}`}
                            checked={excludedBinSet ? excludedBinSet.has(bin.bin) : true}
                            onChange={() => onToggleBin(bin.bin)}
                          />
                        </td>
                        <td className="py-1 pr-2 font-mono">{bin.bin}</td>
                        <td className="py-1 pr-2">{formatHour(bin.timestampHours)}</td>
                        <td className="py-1 pr-2 text-amber-700 font-medium">{bin.kind || 'anomaly'}</td>
                        <td className="py-1 pr-2">{formatNum(bin.activity, 1)}</td>
                        <td className="py-1 pr-2">{formatNum(bin.madScore, 2)}</td>
                        <td className="py-1">{formatNum(bin.isolationScore, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className={cx('text-xs mt-2', muted)}>
              Resolution {resolution} min. Isolation Forest seed 42. Excluded bins are set to 0, then the usual
              bottom 5% filter and circular CDI run on the cleaned series. Rhythm features in the table above
              also use the cleaned series while this toggle is on; the CDI Results tab still shows the original
              uncleaned score so classic workflows stay unchanged.
            </p>
          </>
        )}
      </section>

      {/* Pattern */}
      <section className={cx('rounded-lg shadow-lg p-6', card)} aria-labelledby="ml-pattern-heading">
        <h3 id="ml-pattern-heading" className="text-lg font-semibold mb-3 flex items-center gap-2">
          <Layers className="w-5 h-5 text-indigo-500" aria-hidden="true" />
          Pattern characterization
        </h3>
        {pattern && (
          <div className="mb-4">
            <div className="flex flex-wrap items-baseline gap-3">
              <span className="text-2xl font-bold text-indigo-600">{pattern.label}</span>
              <span className={muted}>
                confidence {formatNum((pattern.confidence || 0) * 100, 0)}% · {pattern.source}
              </span>
            </div>
            <p className={cx('text-xs mt-2', muted)} role="note">{pattern.disclaimer}</p>
            <ul className="mt-3 text-sm list-disc pl-5 space-y-1">
              {(pattern.rationale || []).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}
        {analysis.pattern?.unsupervised && analysis.pattern?.supervised && !analysis.pattern.supervised.error && (
          <p className={cx('text-xs mb-3', muted)}>
            Unsupervised rule label: <strong>{analysis.pattern.unsupervised.label}</strong>
            {' '}(shown for comparison; the loaded supervised model is the primary prediction).
          </p>
        )}
        {pattern?.featureBreakdown && (
          <div className="overflow-x-auto mb-4">
            <table className="w-full text-xs">
              <caption className="sr-only">Feature breakdown for the pattern label</caption>
              <thead>
                <tr className={cx('text-left border-b', border)}>
                  <th className="py-1 pr-2">Feature</th>
                  <th className="py-1 pr-2">Value</th>
                  <th className="py-1">Role</th>
                </tr>
              </thead>
              <tbody>
                {pattern.featureBreakdown.map((row) => (
                  <tr key={row.name} className={cx('border-b', border)}>
                    <td className="py-1 pr-2">{row.name}</td>
                    <td className="py-1 pr-2 font-mono">{formatNum(row.value)}</td>
                    <td className={cx('py-1', muted)}>{row.role}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={cx('p-3 rounded-md border', border)}>
          <p className="text-sm font-medium mb-2">Supervised model (optional)</p>
          <p className={cx('text-xs mb-2', muted)}>
            Load a JSON tree ensemble or logistic-regression weights exported by <code>ml/train_classifier.py</code>.
          </p>
          <div className="flex flex-wrap gap-2 items-center">
            <input
              ref={modelInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={handleModelFile}
            />
            <button
              type="button"
              onClick={() => modelInputRef.current && modelInputRef.current.click()}
              className="inline-flex items-center gap-1 px-3 py-1.5 text-sm rounded-md bg-indigo-600 text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              <Upload className="w-4 h-4" aria-hidden="true" />
              Load model JSON
            </button>
            {supervisedModel && (
              <button
                type="button"
                onClick={onClearSupervisedModel}
                className="px-3 py-1.5 text-sm rounded-md bg-gray-200 text-gray-800 hover:bg-gray-300 focus:outline-none focus:ring-2 focus:ring-gray-400"
              >
                Unload model
              </button>
            )}
            {supervisedModel && (
              <span className="text-xs text-cyan-800">
                Loaded {supervisedModel.modelType} ({(supervisedModel.classes || []).join(', ')})
              </span>
            )}
          </div>
          {analysis.pattern?.supervised?.error && (
            <p className="text-sm text-red-700 mt-2" role="alert">{analysis.pattern.supervised.error}</p>
          )}
        </div>
      </section>

      {/* Adaptive thresholds */}
      <section className={cx('rounded-lg shadow-lg p-6', card)} aria-labelledby="ml-cluster-heading">
        <h3 id="ml-cluster-heading" className="text-lg font-semibold mb-3">
          Adaptive thresholds (k-means, k=3)
        </h3>
        {clustering?.notice && (
          <p
            className={cx(
              'text-sm p-3 rounded-md border',
              darkMode ? 'bg-amber-950/40 border-amber-700 text-amber-100' : 'bg-amber-50 border-amber-200 text-amber-900'
            )}
            role="status"
          >
            {clustering.notice}
          </p>
        )}
        {clustering?.ok && clustering.suggested && (
          <div>
            <p className="text-sm mb-3">
              Suggested custom thresholds from {clustering.sampleSize} day/subject feature vectors:
              {' '}<strong>strong ≤ {clustering.suggested.strong}</strong>,
              {' '}<strong>moderate ≤ {clustering.suggested.moderate}</strong>
              {' '}(constraint 0 &lt; strong &lt; moderate ≤ 1).
            </p>
            <button
              type="button"
              onClick={() => onApplySuggestedThresholds(clustering.suggested.strong, clustering.suggested.moderate)}
              className="px-3 py-2 text-sm rounded-md bg-indigo-600 text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-400"
            >
              Apply suggested thresholds
            </button>
            <ul className={cx('mt-3 text-xs space-y-1', muted)}>
              {clustering.clusters.map((cluster) => (
                <li key={cluster.name}>
                  {cluster.name}: n={cluster.count}, mean CDI={formatNum(cluster.meanCdi)}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Longitudinal */}
      <section className={cx('rounded-lg shadow-lg p-6', card)} aria-labelledby="ml-long-heading">
        <h3 id="ml-long-heading" className="text-lg font-semibold mb-3 flex items-center gap-2">
          <TrendingUp className="w-5 h-5 text-cyan-600" aria-hidden="true" />
          Longitudinal recovery / disruption
        </h3>
        {longitudinal?.notice && (
          <p
            className={cx(
              'text-sm p-3 rounded-md border',
              darkMode ? 'bg-cyan-950/40 border-cyan-800 text-cyan-100' : 'bg-cyan-50 border-cyan-200 text-cyan-900'
            )}
            role="status"
          >
            {longitudinal.notice}
          </p>
        )}
        {longitudinal?.ok && (
          <>
            <p className={cx('text-sm mb-1 font-medium', trendColor)}>
              Trend: {longitudinal.trend}
              {longitudinal.onset ? ` · ${longitudinal.onset.type} at day ${longitudinal.onset.atDay}` : ''}
            </p>
            <p className={cx('text-xs mb-3', muted)}>
              Slope {formatNum(longitudinal.slope, 4)} CDI/day. {longitudinal.interpretation}
            </p>
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={chartData}>
                <CartesianGrid strokeDasharray="3 3" stroke={darkMode ? '#4b5563' : '#e5e7eb'} />
                <XAxis
                  dataKey="day"
                  label={{ value: 'Day', position: 'insideBottom', offset: -5 }}
                  stroke={darkMode ? '#9ca3af' : '#6b7280'}
                />
                <YAxis
                  domain={[0, 1]}
                  label={{ value: 'CDI', angle: -90, position: 'insideLeft' }}
                  stroke={darkMode ? '#9ca3af' : '#6b7280'}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: darkMode ? '#374151' : '#ffffff',
                    border: `1px solid ${darkMode ? '#4b5563' : '#e5e7eb'}`,
                    borderRadius: '8px',
                  }}
                />
                <Legend />
                <Line type="monotone" dataKey="cdi" name="Daily CDI" stroke={darkMode ? '#22d3ee' : '#0891b2'} strokeWidth={2} dot />
                {(longitudinal.cusum?.changePoints || []).map((cp) => (
                  <ReferenceLine
                    key={`cp-${cp.index}`}
                    x={cp.dayNumber}
                    stroke={cp.direction === 'increase' ? '#b91c1c' : '#047857'}
                    strokeDasharray="4 4"
                    label={{
                      value: cp.direction === 'increase' ? 'disruption' : 'recovery',
                      fill: cp.direction === 'increase' ? '#b91c1c' : '#047857',
                      fontSize: 11,
                    }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </>
        )}
      </section>
    </div>
  );
};

export default MLAnalysisPanel;
