import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import App from './App.jsx';
import './styles/mycelium.css';

vi.mock('./engine/index.js', () => ({
  APP_VERSION: '4.0.0',
  engineMode: () => 'wasm',
  analyzeActivity: vi.fn(async () => ({
    version: '4.0.0',
    parsed: { activity: [1, 2, 3], detection: { days: 3, resolution: 60 } },
    processed: [1, 2, 3],
    resolution: 60,
    nDays: 3,
    periodHours: 24,
    detectedPeriod: { period: 24, correlation: 0.5, confidence: 'medium' },
    thresholds: { strong: 0.33, moderate: 0.66 },
    cdi: {
      cdi: 0.708,
      consolidation: 'Weak/Absent',
      binsTo95Percent: 17,
      hoursTo95Percent: 17,
      totalActivity: 769.7,
      hourlyData: Array.from({ length: 24 }, (_, h) => ({
        bin: h,
        hour: h,
        activity: h === 21 ? 78 : 20,
        inCDIWindow: h >= 21 || h < 14,
        cumulativePercent: ((h + 1) / 24) * 100,
      })),
      timeRange95Percent: {
        startTimeFormatted: '21:00',
        endTimeFormatted: '14:00',
        duration: 17,
      },
      filter: { applied: true, threshold: 2, filteredTotal: 766.7, target95: 728 },
    },
    ml: {
      features: { features: { cdi: 0.708, acrophaseHours: 3.5, resultantLengthR: 0.3 }, schemaVersion: '1.0' },
      artifacts: { bins: [], flaggedCount: 0, flags: [] },
      longitudinal: { ok: false, notice: 'need 3 days' },
      clustering: { ok: false, notice: 'Need at least 3 days' },
      pattern: { primary: { label: 'Arrhythmic', confidence: 0.6, source: 'unsupervised-rules', rationale: ['test'], disclaimer: 'unsupervised' } },
      exportPayload: { csv: 'cdi\n0.708' },
    },
  })),
}));

describe('Mycelium UI interpretation card', () => {
  it('renders the locked 4-column CDI Interpretation grid', async () => {
    const css = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), 'styles/mycelium.css'),
      'utf8',
    );
    expect(css).toMatch(/\.scale-row\s*\{[^}]*grid-template-columns:\s*92px 56px 62px minmax\(0,\s*1fr\)/s);
    expect(css).toMatch(/--bar-out:\s*#cbd5e1/);
    expect(css).toMatch(/--bar-in:\s*#0284c7/);

    render(<App />);
    const card = await screen.findByTestId('cdi-interpretation');
    const rows = card.querySelectorAll('.scale-row');
    expect(rows).toHaveLength(3);
    rows.forEach((row) => {
      expect(row.children).toHaveLength(4);
      expect(row.querySelector('.badge')).toBeTruthy();
      expect(row.querySelector('.op')).toBeTruthy();
      expect(row.querySelector('.thr')).toBeTruthy();
      expect(row.querySelector('.desc')).toBeTruthy();
    });
    expect(screen.getByLabelText('Strong threshold')).toBeTruthy();
    expect(screen.getByLabelText('Moderate threshold')).toBeTruthy();
    expect(screen.getByLabelText('Weak threshold (derived)')).toBeTruthy();
    expect(card.textContent).toMatch(/Strong consolidation/);
    expect(card.textContent).toMatch(/Weak\/absent consolidation/);
  });

  it('shows GovCon chrome, attribution, and theme toggle', async () => {
    render(<App />);
    expect(await screen.findByText(/RESEARCH WORKBENCH/)).toBeTruthy();
    expect(screen.getAllByText(/Tool created by Joey Taylor/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText('Daylight Technical')).toBeTruthy();
    expect(screen.getByLabelText('Command Dark')).toBeTruthy();
    const mark = document.querySelector('.brand-mark img');
    expect(mark).toBeTruthy();
    expect(mark.getAttribute('width')).toBe('36');
    expect(mark.getAttribute('height')).toBe('36');
  });
});
