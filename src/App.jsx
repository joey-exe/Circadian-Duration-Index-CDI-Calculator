import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityBars, CumulativeChart, LongitudinalChart } from './charts.jsx';
import { analyzeActivity, APP_VERSION, engineMode } from './engine/index.js';
import {
  IconBars, IconCalc, IconDb, IconDots, IconDownload, IconInfo, IconLayers,
  IconMoon, IconNet, IconPrint, IconSun, IconTrend, IconUpload, IconWarn, IconWave,
} from './icons.jsx';
import cdiMark from './assets/cdi-mark.png';
import { SAMPLE_CSV } from './sample.js';

const FEATURE_ROWS = [
  ['cdi', 'Circadian Duration Index (0–1, lower = stronger consolidation)'],
  ['acrophaseHours', 'Circular mean activity time (hours, 0–24)'],
  ['resultantLengthR', 'Circular resultant length R (0–1, higher = more concentrated phase)'],
  ['interdailyStability', 'Interdaily stability IS (multi-day only)'],
  ['intradailyVariability', 'Intradaily variability IV (higher = more fragmented)'],
  ['bimodalityScore', 'Circadian time-domain bimodality (0–1; two bouts ≥ 6 h apart)'],
  ['peakCount', 'Number of distinct activity peaks in the circadian cycle'],
  ['autocorrelationPeak', 'Peak ClockLab-compatible autocorrelation in the 20–28 h range'],
  ['detectedPeriodHours', 'Period (hours) at the autocorrelation peak'],
  ['lowActivityNoiseRatio', 'Fraction of total activity removed by bottom 5% filtering'],
];

function fmtThr(v) {
  if (!Number.isFinite(v)) return '';
  const two = v.toFixed(2);
  return Math.abs(Number(two) - v) < 1e-9 ? two : v.toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
}

function fmtNum(value, digits = 3) {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  return n.toFixed(digits);
}

function fmtHour(value) {
  if (value == null || Number.isNaN(Number(value))) return '—';
  const h = ((Number(value) % 24) + 24) % 24;
  const hour = Math.floor(h);
  const minute = Math.round((h - hour) * 60);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function badgeClass(label) {
  const l = (label || '').toLowerCase();
  if (l.startsWith('strong') || l.includes('consolidated')) return 'b-ok';
  if (l.startsWith('moderate') || l.includes('bimodal') || l.includes('phase')) return 'b-warn';
  if (l.includes('weak') || l.includes('arrhythmic') || l.includes('fragment')) return 'b-bad';
  return 'b-info';
}

function consolidationShort(c) {
  if (!c) return '—';
  if (c === 'Weak/Absent' || c === 'WeakAbsent') return 'Weak';
  return c;
}

function downloadBlob(content, filename, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function sessionStamp() {
  const d = new Date();
  const iso = d.toISOString().slice(0, 10);
  return `S-${iso}`;
}

function SettingInfoButton({ id, label, openId, onToggle }) {
  const open = openId === id;
  return (
    <button
      type="button"
      className="setting-info-btn"
      data-setting-info=""
      aria-label={`About ${label}`}
      aria-expanded={open}
      aria-controls={`setting-help-${id}`}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle(id);
      }}
    >
      <IconInfo />
    </button>
  );
}

function SettingInfoPanel({ id, label, openId, children }) {
  if (openId !== id) return null;
  return (
    <div
      id={`setting-help-${id}`}
      className="setting-help"
      data-setting-info=""
      role="region"
      aria-label={`${label} explanation`}
    >
      {children}
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => localStorage.getItem('cdi-theme') || 'daylight');
  const [tab, setTab] = useState('results');
  const [inputKind, setInputKind] = useState('csv');
  const [csvData, setCsvData] = useState(SAMPLE_CSV);
  const [manualData, setManualData] = useState('');
  const [phaseShift, setPhaseShift] = useState(false);
  const [autoShift, setAutoShift] = useState(true);
  const [autoNon24, setAutoNon24] = useState(true);
  const [periodOverride, setPeriodOverride] = useState(false);
  const [periodHours, setPeriodHours] = useState(24);
  const [strongDraft, setStrongDraft] = useState('0.33');
  const [modDraft, setModDraft] = useState('0.66');
  const [strong, setStrong] = useState(0.33);
  const [moderate, setModerate] = useState(0.66);
  const [thresholdError, setThresholdError] = useState('');
  const [artifactsOn, setArtifactsOn] = useState(false);
  const [excludedBins, setExcludedBins] = useState([]);
  const [supervisedModel, setSupervisedModel] = useState(null);
  const [response, setResponse] = useState(null);
  const [toast, setToast] = useState('Local Rust engine · offline-ready');
  const [busy, setBusy] = useState(false);
  const [appliedNote, setAppliedNote] = useState('');
  const [phaseShiftAutoNote, setPhaseShiftAutoNote] = useState(false);
  const [settingHelp, setSettingHelp] = useState(null);
  const fileRef = useRef(null);
  const modelRef = useRef(null);
  const phaseShiftLockedRef = useRef(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('cdi-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!settingHelp) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') setSettingHelp(null);
    };
    const onPointer = (e) => {
      if (e.target instanceof Element && e.target.closest('[data-setting-info]')) return;
      setSettingHelp(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('mousedown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('mousedown', onPointer);
    };
  }, [settingHelp]);

  const toggleSettingHelp = (id) => {
    setSettingHelp((cur) => (cur === id ? null : id));
  };

  const weakDisplay = useMemo(() => fmtThr(moderate + 0.01), [moderate]);
  const modLow = useMemo(() => fmtThr(strong + 0.01), [strong]);

  const commitThreshold = (name, raw, setter, setDraft) => {
    if (raw === '') return;
    const num = parseFloat(raw);
    if (!Number.isFinite(num)) {
      setThresholdError(`${name} must be a valid number`);
      return;
    }
    if (num <= 0 || num > 1) {
      setThresholdError(`${name} must satisfy 0 < value ≤ 1`);
      return;
    }
    const nextStrong = name.startsWith('Strong') ? num : strong;
    const nextMod = name.startsWith('Moderate') ? num : moderate;
    if (!(nextStrong > 0 && nextStrong < nextMod && nextMod <= 1)) {
      setThresholdError('Require 0 < strong < moderate ≤ 1');
      return;
    }
    setThresholdError('');
    setter(num);
    setDraft(fmtThr(num));
  };

  const runAnalyze = useCallback(async (overrides = {}) => {
    setBusy(true);
    try {
      const request = {
        csvText: overrides.csvText ?? csvData,
        manualText: overrides.manualText ?? manualData,
        inputKind: overrides.inputKind ?? inputKind,
        loadSample: overrides.loadSample ?? false,
        strongThreshold: overrides.strong ?? strong,
        moderateThreshold: overrides.moderate ?? moderate,
        enablePeriodLengthening: phaseShiftLockedRef.current
          ? (overrides.phaseShift ?? phaseShift)
          : overrides.phaseShift,
        autoCalculateShift: overrides.autoShift ?? autoShift,
        autoNon24Period: overrides.autoNon24 ?? autoNon24,
        enableCustomPeriod: (overrides.autoNon24 ?? autoNon24) && (overrides.customPeriod ?? periodOverride),
        periodHours: overrides.periodHours ?? periodHours,
        artifactDetectionEnabled: overrides.artifactsOn ?? artifactsOn,
        excludedBins: overrides.excludedBins ?? excludedBins,
        supervisedModel: overrides.supervisedModel ?? supervisedModel,
        seed: 42,
      };
      const result = await analyzeActivity(request);
      setResponse(result);
      if (!phaseShiftLockedRef.current) {
        setPhaseShift(Boolean(result.phaseShiftApplied));
        setPhaseShiftAutoNote(Boolean(result.phaseShiftAuto));
      }
      const cdi = result.cdi?.cdi;
      const cons = consolidationShort(result.cdi?.consolidation);
      setToast(`CDI ${fmtNum(cdi)} (${cons}) · ${engineMode() === 'tauri' ? 'local Rust engine' : 'WASM engine'}`);
      return result;
    } catch (err) {
      setToast(err?.message || String(err));
      throw err;
    } finally {
      setBusy(false);
    }
  }, [csvData, manualData, inputKind, strong, moderate, phaseShift, autoShift, autoNon24, periodOverride, periodHours, artifactsOn, excludedBins, supervisedModel]);

  useEffect(() => {
    runAnalyze({ loadSample: false, csvText: SAMPLE_CSV, inputKind: 'csv' }).catch(() => {});
    // initial sample calculation
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cdi = response?.cdi;
  const ml = response?.ml;
  const features = ml?.features?.features || {};
  const pattern = ml?.pattern?.primary || ml?.pattern?.unsupervised;
  const longitudinal = ml?.longitudinal;
  const clustering = ml?.clustering;
  const artifacts = ml?.artifacts;
  const flagged = (artifacts?.bins || []).filter((b) => b.flagged);
  const nDays = response?.nDays || 1;
  const resolution = response?.resolution || 60;
  const detected = response?.detectedPeriod;
  const periodMode = response?.periodMode || 'default';
  const usedPeriod = response?.periodHours ?? 24;
  const periodStatusLine = (() => {
    if (!detected) {
      if (!autoNon24) return 'Auto off · Using 24.0h';
      return periodOverride ? `Manual ${Number(periodHours).toFixed(1)}h` : 'Using 24.0h default';
    }
    const r = fmtNum(detected.correlation, 3);
    const conf = detected.confidence || '—';
    const det = `${Number(detected.period).toFixed(1)}h (${conf}, r=${r})`;
    if (!autoNon24 || periodMode === 'locked') return `Detected ${det} · Auto off · Using 24.0h`;
    if (periodOverride || periodMode === 'manual') {
      return `Detected ${det} · Manual ${Number(periodHours).toFixed(1)}h`;
    }
    if (periodMode === 'auto-applied') return `Auto-applied ${Number(usedPeriod).toFixed(1)}h (${conf}, r=${r})`;
    return `Detected ${det} · Using ${Number(usedPeriod).toFixed(1)}h default`;
  })();

  const kpiClass = cdi
    ? cdi.consolidation === 'Strong' ? '' : cdi.consolidation === 'Moderate' ? '' : 'k-bad'
    : '';
  const kpiBadge = consolidationShort(cdi?.consolidation);

  const envMeta = response
    ? `SESSION ${sessionStamp()} · ${nDays} day${nDays > 1 ? 's' : ''} × ${cdi?.hourlyData?.length || '—'} bins · ${resolution} min resolution · seed 42`
    : `SESSION ${sessionStamp()} · local Rust engine`;

  const unlockPhaseShift = () => {
    phaseShiftLockedRef.current = false;
    setPhaseShift(false);
    setPhaseShiftAutoNote(false);
  };

  const handleFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      unlockPhaseShift();
      setCsvData(String(reader.result));
      setInputKind('csv');
      setToast(`Loaded ${file.name}`);
    };
    reader.readAsText(file);
  };

  const handleExportReport = () => {
    if (!response) return;
    const payload = {
      version: APP_VERSION,
      timestamp: new Date().toISOString(),
      cdi: response.cdi,
      resolution: response.resolution,
      nDays: response.nDays,
      periodHours: response.periodHours,
      detectedPeriod: response.detectedPeriod,
      thresholds: response.thresholds,
      ml: {
        features: ml?.features?.features,
        pattern: ml?.pattern,
        longitudinal: ml?.longitudinal,
        clustering: ml?.clustering,
        artifacts: { flaggedCount: artifacts?.flaggedCount, excludedBins: ml?.excludedBins },
      },
    };
    downloadBlob(JSON.stringify(payload, null, 2), 'cdi_report.json', 'application/json');
  };

  const handleExportFeatures = (format) => {
    if (!ml?.exportPayload) return;
    if (format === 'csv') {
      downloadBlob(ml.exportPayload.csv, 'cdi_features.csv', 'text/csv');
    } else {
      downloadBlob(JSON.stringify(ml.exportPayload, null, 2), 'cdi_features.json', 'application/json');
    }
  };

  const toggleBin = (bin) => {
    const next = excludedBins.includes(bin)
      ? excludedBins.filter((b) => b !== bin)
      : [...excludedBins, bin].sort((a, b) => a - b);
    setExcludedBins(next);
    runAnalyze({ artifactsOn: true, excludedBins: next }).catch(() => {});
  };

  const applySuggested = () => {
    const s = clustering?.suggested?.strong;
    const m = clustering?.suggested?.moderate;
    if (s == null || m == null) return;
    setStrong(s);
    setModerate(m);
    setStrongDraft(fmtThr(s));
    setModDraft(fmtThr(m));
    setAppliedNote(`Applied ${fmtThr(s)} / ${fmtThr(m)}`);
    runAnalyze({ strong: s, moderate: m }).catch(() => {});
  };

  const resetThresholds = () => {
    setStrong(0.33);
    setModerate(0.66);
    setStrongDraft('0.33');
    setModDraft('0.66');
    setAppliedNote('');
    runAnalyze({ strong: 0.33, moderate: 0.66 }).catch(() => {});
  };

  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="command-bar">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <img src={cdiMark} alt="" width="40" height="40" />
          </div>
          <div className="brand-text">
            <span className="brand-kicker">Mycelium Research Lab · Chronobiology</span>
            <span className="brand-title">Circadian Duration Index (CDI) Calculator</span>
            <span className="brand-credit">Tool created by Joey Taylor | Methodology by Dr. Melissa E. Richardson PhD</span>
          </div>
        </div>
        <nav className="nav-tabs" role="tablist" aria-label="Results views">
          <button className="nav-tab" type="button" role="tab" aria-selected={tab === 'results'} onClick={() => setTab('results')}>
            <IconBars /> CDI Results
          </button>
          <button className="nav-tab" type="button" role="tab" aria-selected={tab === 'ml'} onClick={() => setTab('ml')}>
            <IconNet /> ML &amp; Pattern Analysis
          </button>
        </nav>
        <div className="tools">
          <span className="status-chip" title="Runs fully offline">
            <span className="mono">v{APP_VERSION}</span>
            <span className="sep">·</span>
            <span className="dot" aria-hidden="true" />
            <span>OFFLINE-READY</span>
          </span>
          <div className="theme-switch" role="group" aria-label="Theme">
            <button className="theme-opt" type="button" aria-pressed={theme === 'daylight'} aria-label="Daylight Technical" title="Daylight Technical" onClick={() => setTheme('daylight')}>
              <IconSun />
            </button>
            <button className="theme-opt" type="button" aria-pressed={theme === 'command-dark'} aria-label="Command Dark" title="Command Dark" onClick={() => setTheme('command-dark')}>
              <IconMoon />
            </button>
          </div>
        </div>
      </header>

      <div className="env-strip" role="note" aria-label="Environment and data status">
        <div className="env-left">
          <span className="env-tag">RESEARCH WORKBENCH · OFFLINE-READY · LOCAL RUST ENGINE</span>
          <span className="env-meta">{envMeta}</span>
        </div>
        <div className="env-actions">
          <button className="btn btn-sm" type="button" onClick={() => window.print()}>
            <IconPrint /> Print
          </button>
          <button className="btn btn-sm btn-cyan-outline" type="button" onClick={handleExportReport}>
            <IconDownload /> Export report
          </button>
        </div>
      </div>

      <main className="layout" id="main">
        <aside className="sidebar" aria-label="Data input and calibration">
          <section className="card card-pad">
            <h2 className="card-title"><IconDb /> Data Input</h2>
            <div className="meta-list">
              <div className="meta-pill">
                <i className="sq" /><span className="k">Time resolution</span>
                <span className="v">{resolution} min</span>
                <span className="d">Auto-detected from data structure</span>
              </div>
              <div className="meta-pill">
                <i className="sq" /><span className="k">Auto-detected days</span>
                <span className="v">{nDays} day{nDays === 1 ? '' : 's'}</span>
                <span className="d">Supports 1–14 days · from data structure</span>
              </div>
              <div className="meta-pill">
                <i className="sq" /><span className="k">Multi-day data detected</span>
                <span className="v">{nDays > 1 ? 'Averaged' : 'Single day'}</span>
                <span className="d">{nDays > 1 ? 'Data will be averaged across multiple days' : 'Processing a single circadian cycle'}</span>
              </div>
            </div>
            <div style={{ marginTop: 12 }}>
              <div className="opt">
                <div className="opt-head">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={phaseShift}
                      onChange={(e) => {
                        const on = e.target.checked;
                        phaseShiftLockedRef.current = true;
                        setPhaseShift(on);
                        setPhaseShiftAutoNote(false);
                        runAnalyze({ phaseShift: on }).catch(() => {});
                      }}
                    />
                    <span>Enable phase shift per day</span>
                  </label>
                  <SettingInfoButton
                    id="phase-shift"
                    label="Enable phase shift per day"
                    openId={settingHelp}
                    onToggle={toggleSettingHelp}
                  />
                </div>
                <SettingInfoPanel id="phase-shift" label="Enable phase shift per day" openId={settingHelp}>
                  <p>
                    Free-running animals in constant conditions (for example DD, constant darkness) often have a
                    circadian period slightly shorter or longer than 24 hours. Their active phase therefore drifts
                    earlier or later each day.
                  </p>
                  <p>
                    Enabling this setting rotates each day's activity by that daily drift (Δφ = τ − 24 h) before
                    averaging the 24-hour distribution, so the consolidated activity window stays aligned instead of
                    smearing across hours.
                  </p>
                  <p>
                    It auto-enables when high-confidence non-24h period detection kicks in, and you can always turn it
                    on or off by hand.
                  </p>
                </SettingInfoPanel>
                <p className="hint">Aligns data for free-running circadian rhythms (non-24h periods)</p>
                {phaseShiftAutoNote && (
                  <p className="hint auto-note">Auto-enabled for high-confidence non-24h period</p>
                )}
                {phaseShift && (
                  <div className="sub">
                    <label className="check">
                      <input type="checkbox" checked={autoShift} onChange={(e) => setAutoShift(e.target.checked)} />
                      <span style={{ fontWeight: 400 }}>Auto-calculate from period (Δφ = τ − 24h)</span>
                    </label>
                  </div>
                )}
              </div>
              <div className="opt">
                <div className="opt-head">
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={autoNon24}
                      onChange={(e) => {
                        const on = e.target.checked;
                        setAutoNon24(on);
                        if (!on) {
                          setPeriodOverride(false);
                          setPeriodHours(24);
                        }
                        runAnalyze({
                          autoNon24: on,
                          customPeriod: on && periodOverride,
                          periodHours: on ? periodHours : 24,
                        }).catch(() => {});
                      }}
                    />
                    <span>Auto non-24h circadian period</span>
                  </label>
                  <SettingInfoButton
                    id="auto-non24"
                    label="Auto non-24h circadian period"
                    openId={settingHelp}
                    onToggle={toggleSettingHelp}
                  />
                </div>
                <SettingInfoPanel id="auto-non24" label="Auto non-24h circadian period" openId={settingHelp}>
                  <p>
                    When ON, the calculator runs ClockLab-style period detection across the recording and automatically
                    applies the detected circadian period (τ) when confidence is high: r ≥ 0.70 and at least 3 days of
                    data. Otherwise it falls back to 24.0 h.
                  </p>
                  <p>
                    When OFF, the calculation is locked to 24.0 h. Turn this on for free-running or non-24h recordings;
                    turn it off when you want a strict 24-hour clock. With it ON, a manual 20–28 h override is still
                    available if you need to set τ yourself.
                  </p>
                </SettingInfoPanel>
                <p className="hint">On: ClockLab τ if r ≥ 0.70 and ≥ 3 days, else 24.0h. Off locks 24.0h.</p>
              </div>
            </div>
            <div className="period-callout">
              <div className="row">
                <span className="lbl">Detected Period</span>
                <span className="val">{detected ? `${Number(detected.period).toFixed(1)}h` : '—'}</span>
              </div>
              <div className="sub">{periodStatusLine}</div>
              <div className="src">ClockLab-compatible autocorrelation · 20–28 h · auto-applied only if r ≥ 0.70 and ≥ 3 days</div>
              {autoNon24 && (
              <div className="override">
                {periodOverride ? (
                  <>
                    <label htmlFor="period-input">Manual override</label>
                    <input
                      className="field field-sm"
                      id="period-input"
                      type="number"
                      min="20"
                      max="28"
                      step="0.1"
                      value={periodHours}
                      aria-label="Manual period hours"
                      onChange={(e) => setPeriodHours(Number(e.target.value))}
                      onBlur={(e) => {
                        const n = Number(e.target.value);
                        if (Number.isFinite(n) && n >= 20 && n <= 28) {
                          runAnalyze({ autoNon24: true, customPeriod: true, periodHours: n }).catch(() => {});
                        }
                      }}
                    />
                    <span className="hint" style={{ margin: 0 }}>20–28 h</span>
                    <button
                      type="button"
                      className="linkish"
                      onClick={() => {
                        setPeriodOverride(false);
                        setPeriodHours(24);
                        runAnalyze({ autoNon24: true, customPeriod: false, periodHours: 24 }).catch(() => {});
                      }}
                    >
                      Use auto
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className="linkish"
                    onClick={() => {
                      setPeriodOverride(true);
                      const start = detected?.period && Number.isFinite(Number(detected.period)) ? Number(detected.period) : 24;
                      setPeriodHours(start);
                    }}
                  >
                    Manual override
                  </button>
                )}
              </div>
              )}
            </div>
          </section>

          <section className="card card-pad">
            <div className="seg" role="tablist" aria-label="Input method">
              <button type="button" role="tab" aria-selected={inputKind === 'manual'} onClick={() => setInputKind('manual')}>Manual Input</button>
              <button type="button" role="tab" aria-selected={inputKind === 'csv'} onClick={() => setInputKind('csv')}>CSV Upload</button>
            </div>
            {inputKind === 'manual' ? (
              <textarea className="data-area" aria-label="Activity data" placeholder="Copy and paste data from CSV or similar table..." value={manualData} onChange={(e) => setManualData(e.target.value)} />
            ) : (
              <>
                <label className="drop" htmlFor="csv-file">
                  <IconUpload /> Click to upload CSV file
                </label>
                <input id="csv-file" ref={fileRef} type="file" accept=".csv,.txt" hidden onChange={(e) => handleFile(e.target.files?.[0])} />
                <textarea className="data-area" aria-label="CSV data" spellCheck="false" value={csvData} onChange={(e) => setCsvData(e.target.value)} />
              </>
            )}
            <div className="btn-row">
              <button className="btn btn-primary" type="button" disabled={busy} onClick={() => runAnalyze()}>
                <IconCalc /> Calculate CDI
              </button>
              <button className="btn" type="button" onClick={() => runAnalyze().then((r) => setToast(`Baseline set · CDI ${fmtNum(r?.cdi?.cdi)}`)).catch(() => {})}>Set Baseline</button>
              <button className="btn" type="button" onClick={() => {
                unlockPhaseShift();
                setInputKind('csv');
                setCsvData(SAMPLE_CSV);
                runAnalyze({ csvText: SAMPLE_CSV, inputKind: 'csv' }).then(() => setToast('Sample loaded · 3 days × 24 hourly bins')).catch(() => {});
              }}>Sample</button>
            </div>
            <div className={`toast${thresholdError ? ' error' : ''}`} role="status">{thresholdError || toast}</div>
          </section>

          <section className="card card-pad" data-testid="cdi-interpretation">
            <h2 className="card-title"><IconInfo /> CDI Interpretation</h2>
            <div className="scale">
              <div className="scale-row">
                <span className="badge b-ok">Strong</span>
                <span className="op"><span>≤</span></span>
                <input className="thr" data-testid="thr-strong" type="text" inputMode="decimal" value={strongDraft} aria-label="Strong threshold" onChange={(e) => setStrongDraft(e.target.value)} onBlur={(e) => commitThreshold('Strong threshold', e.target.value, setStrong, setStrongDraft)} />
                <span className="desc">Strong consolidation</span>
              </div>
              <div className="scale-row">
                <span className="badge b-warn">Moderate</span>
                <span className="op"><span>{modLow}</span><span>–</span></span>
                <input className="thr" data-testid="thr-mod" type="text" inputMode="decimal" value={modDraft} aria-label="Moderate threshold" onChange={(e) => setModDraft(e.target.value)} onBlur={(e) => commitThreshold('Moderate threshold', e.target.value, setModerate, setModDraft)} />
                <span className="desc">Moderate consolidation</span>
              </div>
              <div className="scale-row">
                <span className="badge b-bad">Weak</span>
                <span className="op"><span>≥</span></span>
                <input className="thr" data-testid="thr-weak" type="text" value={weakDisplay} readOnly aria-label="Weak threshold (derived)" />
                <span className="desc">Weak/absent consolidation</span>
              </div>
            </div>
            <p className="scale-note"><strong>Click threshold values to edit.</strong> Valid range: 0.0001–1.0000 (max 4 decimals). Lower CDI = stronger consolidation.</p>
          </section>
        </aside>

        <div className="workspace">
          {tab === 'results' ? (
            <section role="tabpanel" aria-label="CDI Results">
              <div className="workspace">
                <div className="ws-head">
                  <div>
                    <h1>CDI Results</h1>
                    <p className="sub">
                      Circular 95% activity window{nDays > 1 ? ` on the ${nDays}-day averaged profile` : ''} · bottom 5% filter applied
                    </p>
                  </div>
                  <div className="ws-actions">
                    <span className="badge b-info">{nDays > 1 ? `Averaged · ${nDays} days` : 'Single day'}</span>
                    <button className="btn btn-sm" type="button" onClick={handleExportReport}><IconDownload /> Export</button>
                  </div>
                </div>
                <div className="kpis">
                  <div className={`kpi ${kpiClass}`}>
                    <div className="lbl">
                      <span className="micro">CDI Score</span>
                      <span className={`badge ${badgeClass(kpiBadge)}`}>{kpiBadge}</span>
                    </div>
                    <div className="val">{cdi ? fmtNum(cdi.cdi, 3) : '—'}</div>
                    <div className="foot">{cdi ? `${cdi.binsTo95Percent} of ${cdi.hourlyData?.length || 0} bins · lower = stronger` : 'Calculate to score'}</div>
                  </div>
                  <div className="kpi">
                    <div className="lbl"><span className="micro">Time to 95% Activity</span></div>
                    <div className="val">{cdi ? Math.round(cdi.hoursTo95Percent) : '—'}{cdi && <small>hrs</small>}</div>
                    <div className="foot">{cdi ? `${cdi.binsTo95Percent} bins at ${resolution} min resolution` : '—'}</div>
                  </div>
                  <div className="kpi">
                    <div className="lbl"><span className="micro">Activity Onset · 95% Range</span></div>
                    <div className="val">{cdi?.timeRange95Percent?.startTimeFormatted || '—'}</div>
                    <div className="foot">
                      {cdi?.timeRange95Percent
                        ? `${cdi.timeRange95Percent.startTimeFormatted} – ${cdi.timeRange95Percent.endTimeFormatted} · ${Math.round(cdi.timeRange95Percent.duration)}h duration`
                        : '—'}
                    </div>
                  </div>
                  <div className="kpi">
                    <div className="lbl"><span className="micro">Filtered Total Activity</span></div>
                    <div className="val">{cdi ? fmtNum(cdi.filter?.filteredTotal, 1) : '—'}</div>
                    <div className="foot">
                      {cdi ? `Raw ${fmtNum(cdi.totalActivity, 1)} · bottom 5% ≤ ${fmtNum(cdi.filter?.threshold, 0)} removed` : '—'}
                    </div>
                  </div>
                </div>
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">24-Hour Activity Distribution</h2>
                    <span className="micro">{nDays > 1 ? `Hourly bins · averaged across ${nDays} days` : 'Activity bins'}</span>
                  </div>
                  <div className="chart-wrap">
                    <ActivityBars hourly={cdi?.hourlyData} onsetLabel={cdi?.timeRange95Percent?.startTimeFormatted} />
                  </div>
                  <div className="legend">
                    <span><i style={{ background: 'var(--bar-in)' }} />Inside 95% window</span>
                    <span><i style={{ background: 'var(--bar-out)', borderColor: 'var(--bar-out-stroke)' }} />Outside 95% window</span>
                  </div>
                </section>
                <section className="card">
                  <div className="card-head">
                    <h2 className="card-title">Cumulative Activity (95% Threshold)</h2>
                    <span className="micro">Cumulative % of total activity by time bin</span>
                  </div>
                  <div className="chart-wrap">
                    <CumulativeChart hourly={cdi?.hourlyData} />
                  </div>
                  <div className="legend">
                    <span><i className="ln" />Cumulative activity</span>
                    <span><i className="dash" />95% threshold</span>
                  </div>
                </section>
              </div>
            </section>
          ) : (
            <section role="tabpanel" aria-label="ML and pattern analysis">
              <div className="workspace">
                <div className="ws-head">
                  <div>
                    <h1>ML &amp; Pattern Analysis</h1>
                    <p className="sub">Offline unsupervised modules. Labels are algorithmic, not a clinical diagnosis.</p>
                  </div>
                  <div className="ws-actions">
                    <button className="btn btn-sm" type="button" onClick={() => handleExportFeatures('csv')}><IconDownload /> Export CSV</button>
                    <button className="btn btn-sm" type="button" onClick={() => handleExportFeatures('json')}><IconDownload /> Export JSON</button>
                  </div>
                </div>
                <div className="schema-note" role="note">
                  <IconInfo />
                  <span>Feature schema v1.0 · compatible with <code>ml/train_classifier.py</code>. Load a trained JSON model below once labeled lab data is available.</span>
                </div>
                <div className="ml-grid">
                  <div className="ml-col">
                    <section className="card">
                      <div className="card-head">
                        <h2 className="card-title"><IconWave /> Circadian Rhythm Features</h2>
                        <span className="micro">{artifactsOn ? 'CLEANED SERIES' : 'RAW SERIES'}</span>
                      </div>
                      <table>
                        <caption>Extracted circadian features</caption>
                        <thead><tr><th>Feature</th><th className="r">Value</th><th>Meaning</th></tr></thead>
                        <tbody>
                          {FEATURE_ROWS.map(([key, meaning]) => {
                            const raw = features[key];
                            let display = fmtNum(raw, 3);
                            if (key === 'acrophaseHours') display = fmtHour(raw);
                            if (key === 'peakCount') display = fmtNum(raw, 3);
                            if (raw == null || raw === '') display = '—';
                            return (
                              <tr key={key}>
                                <td className="f">{key}</td>
                                <td className="v">{display}</td>
                                <td className="m">{meaning}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </section>
                    <section className="card">
                      <div className="card-head">
                        <h2 className="card-title"><IconTrend /> Longitudinal Recovery / Disruption</h2>
                        <span className="micro">CUSUM · days 1–{nDays}</span>
                      </div>
                      <div className="long-body">
                        {longitudinal?.ok ? (
                          <>
                            <div className="long-stats">
                              <span className={`badge ${longitudinal.trend === 'recovery' ? 'b-info' : longitudinal.trend === 'disruption' ? 'b-bad' : 'b-warn'}`}>
                                Trend: {longitudinal.trend}
                              </span>
                              <span className="mono">Slope {fmtNum(longitudinal.slope, 4)} CDI/day · {longitudinal.interpretation}</span>
                            </div>
                            <LongitudinalChart daily={longitudinal.daily} strong={strong} moderate={moderate} />
                            <div className="daily">
                              {(longitudinal.daily || []).map((d) => (
                                <div key={d.dayNumber}><span>Day {d.dayNumber}</span><strong>{fmtNum(d.cdi, 3)}</strong></div>
                              ))}
                            </div>
                            <div className="legend" style={{ justifyContent: 'flex-start', gap: 18, paddingTop: 8 }}>
                              <span><i className="ln" />Daily CDI</span>
                              <span><i className="guide" />Default thresholds 0.33 / 0.66</span>
                            </div>
                          </>
                        ) : (
                          <p className="cl-text">{longitudinal?.notice || 'Calculate a multi-day recording to track recovery / disruption.'}</p>
                        )}
                      </div>
                    </section>
                  </div>
                  <div className="ml-col">
                    <section className="card">
                      <div className="card-head">
                        <h2 className="card-title"><IconWarn /> Artifact Flags (opt-in)</h2>
                        <label className="switch">
                          <span>Detection</span>
                          <input
                            type="checkbox"
                            aria-label="Enable artifact detection"
                            checked={artifactsOn}
                            onChange={(e) => {
                              const on = e.target.checked;
                              setArtifactsOn(on);
                              const next = on
                                ? (artifacts?.flags || []).map((f, i) => (f ? i : null)).filter((x) => x != null)
                                : [];
                              setExcludedBins(next);
                              runAnalyze({ artifactsOn: on, excludedBins: next }).catch(() => {});
                            }}
                          />
                          <span className="track" aria-hidden="true" />
                          <span className="state">{artifactsOn ? 'ON' : 'OFF'}</span>
                        </label>
                      </div>
                      <div className="art-body">
                        <p className="art-desc">
                          Detect sensor spikes, cage-change bursts, and flatline dropouts <strong>before</strong> bottom 5% filtering.
                          Unsupervised MAD + Isolation Forest (seeded, reproducible). Off by default so classic CDI is unchanged.
                        </p>
                        {!artifactsOn ? (
                          <div className="art-off">
                            Artifact detection is off. Classic CDI <span className="mono">{fmtNum(cdi?.cdi)}</span> is reported unchanged. Turn detection on to review flagged bins.
                          </div>
                        ) : (
                          <>
                            <div className="art-stats">
                              <div className="stat warn"><div className="n">{artifacts?.flaggedCount ?? 0}</div><div className="l">Flagged bins</div></div>
                              <div className="stat"><div className="n">{fmtNum(ml?.rawCdi?.cdi)}</div><div className="l">Raw CDI</div></div>
                              <div className="stat">
                                <div className="n">{fmtNum(ml?.cleanedCdi?.cdi)}</div>
                                <div className="l">Cleaned CDI <span className="delta">Δ {fmtNum(ml?.cdiDelta, 3)}</span></div>
                              </div>
                            </div>
                            <div className="art-actions">
                              <button className="btn btn-sm btn-cyan-outline" type="button" onClick={() => {
                                const next = flagged.map((b) => b.bin);
                                setExcludedBins(next);
                                runAnalyze({ artifactsOn: true, excludedBins: next }).catch(() => {});
                              }}>Exclude all flagged</button>
                              <button className="btn btn-sm" type="button" onClick={() => {
                                setExcludedBins([]);
                                runAnalyze({ artifactsOn: true, excludedBins: [] }).catch(() => {});
                              }}>Keep all bins</button>
                            </div>
                            <div className="art-table">
                              <table>
                                <caption>Flagged artifact bins</caption>
                                <thead>
                                  <tr>
                                    <th>Exclude</th><th>Bin</th><th>Day · Time</th><th>Kind</th>
                                    <th className="r">Activity</th><th className="r">MAD z</th><th className="r">IF score</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {flagged.map((b) => {
                                    const binsPerDay = cdi?.hourlyData?.length || 24;
                                    const day = Math.floor(b.bin / binsPerDay) + 1;
                                    return (
                                      <tr key={b.bin}>
                                        <td>
                                          <input type="checkbox" checked={excludedBins.includes(b.bin)} onChange={() => toggleBin(b.bin)} aria-label={`Exclude bin ${b.bin}`} />
                                        </td>
                                        <td>{b.bin}</td>
                                        <td>{day} · {fmtHour(b.timestampHours)}</td>
                                        <td><span className="kind">{b.kind || 'anomaly'}</span></td>
                                        <td className="v">{fmtNum(b.activity, 1)}</td>
                                        <td className="v">{fmtNum(b.madScore, 2)}</td>
                                        <td className="v">{fmtNum(b.isolationScore, 2)}</td>
                                      </tr>
                                    );
                                  })}
                                </tbody>
                              </table>
                            </div>
                            <p className="art-foot">
                              Resolution {resolution} min. Isolation Forest seed 42. Excluded bins are set to 0, then the usual bottom 5% filter and circular CDI run on the cleaned series.
                            </p>
                          </>
                        )}
                      </div>
                    </section>
                    <section className="card">
                      <div className="card-head">
                        <h2 className="card-title"><IconLayers /> Pattern Characterization</h2>
                        <span className="micro">{pattern?.source || 'Unsupervised rules'}</span>
                      </div>
                      <div className="pat-body">
                        <div className="pat-top">
                          <span className={`badge ${badgeClass(pattern?.label)}`}>{pattern?.label || '—'}</span>
                          <span className="pat-conf">
                            {pattern ? `${Math.round((pattern.confidence || 0) * 100)}% algorithmic confidence · ${pattern.source}` : 'Calculate CDI first'}
                          </span>
                        </div>
                        <ul className="rationale">
                          {(pattern?.rationale || []).map((line) => <li key={line}>{line}</li>)}
                        </ul>
                        <p className="disclaimer">{pattern?.disclaimer}</p>
                        <div className="model-row">
                          <p>
                            <strong>Supervised model (optional)</strong>
                            JSON tree ensemble or logistic-regression weights from <span className="mono">ml/train_classifier.py</span>.
                          </p>
                          <button className="btn btn-sm" type="button" onClick={() => modelRef.current?.click()}>
                            <IconUpload /> Load Supervised Model JSON
                          </button>
                          <input
                            ref={modelRef}
                            type="file"
                            accept="application/json,.json"
                            hidden
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (!file) return;
                              const reader = new FileReader();
                              reader.onload = () => {
                                try {
                                  const json = JSON.parse(String(reader.result));
                                  setSupervisedModel(json);
                                  runAnalyze({ supervisedModel: json }).catch(() => {});
                                  setToast(`Loaded supervised model ${file.name}`);
                                } catch (err) {
                                  setToast(err.message);
                                }
                              };
                              reader.readAsText(file);
                              e.target.value = '';
                            }}
                          />
                        </div>
                      </div>
                    </section>
                    <section className="card">
                      <div className="card-head">
                        <h2 className="card-title"><IconDots /> Adaptive Thresholds (k-means, k=3)</h2>
                        <span className="micro">Per-day feature vectors</span>
                      </div>
                      <div className="cl-body">
                        {clustering?.ok ? (
                          <p className="cl-text">
                            Suggested custom thresholds from {clustering.sampleSize}-day/subject feature vectors:{' '}
                            <strong>strong ≤ {fmtThr(clustering.suggested.strong)}</strong>,{' '}
                            <strong>moderate ≤ {fmtThr(clustering.suggested.moderate)}</strong>
                            {' '}(constraint 0 &lt; strong &lt; moderate ≤ 1).
                          </p>
                        ) : (
                          <p className="cl-text">{clustering?.notice || 'Need at least 3 days to suggest thresholds.'}</p>
                        )}
                        <div className="clusters">
                          {(clustering?.clusters || []).map((c) => (
                            <div className="cluster" key={c.name}>
                              <span className={`badge ${badgeClass(c.name)}`}>{c.name}</span>
                              <div className="n">n={c.count} · mean CDI={fmtNum(c.meanCdi, 3)}</div>
                            </div>
                          ))}
                        </div>
                        <div className="cl-actions">
                          <button className="btn btn-sm btn-primary" type="button" disabled={!clustering?.ok} onClick={applySuggested}>Apply Suggested Thresholds</button>
                          <button className="btn btn-sm" type="button" onClick={resetThresholds}>Reset defaults</button>
                          <span className="applied" role="status">{appliedNote}</span>
                        </div>
                      </div>
                    </section>
                  </div>
                </div>
              </div>
            </section>
          )}
        </div>
      </main>
      <div className="footer-note">
        <span>Circadian Duration Index (CDI) Calculator v{APP_VERSION} · Tool created by Joey Taylor | Methodology by Dr. Melissa E. Richardson PhD</span>
        <span className="mono">Mycelium UI · Dark Slate + Orbital Cyan · {engineMode() === 'tauri' ? 'Tauri v2' : 'browser WASM'}</span>
      </div>
    </>
  );
}
