import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ActivityBars, CumulativeChart } from './charts.jsx';
import './styles/mycelium.css';

const hourly = Array.from({ length: 24 }, (_, h) => ({
  bin: h,
  hour: h,
  activity: h === 22 ? 78 : h >= 14 && h < 21 ? 3 : 20,
  inCDIWindow: h >= 21 || h < 14,
  cumulativePercent: ((h + 1) / 24) * 100,
}));

function stubBox(node, width, height) {
  node.getBoundingClientRect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: width,
    bottom: height,
    width,
    height,
    toJSON() {},
  });
}

function hoverAt(container, clientX, clientY = 120) {
  const plot = container.querySelector('.chart-plot');
  const svg = plot.querySelector('svg');
  stubBox(plot, 1000, 330);
  stubBox(svg, 1000, 330);
  fireEvent.mouseMove(plot, { clientX, clientY });
}

describe('chart hover tooltips', () => {
  it('shows bar-chart hour, counts, share, window, and onset on hover', () => {
    const { container } = render(<ActivityBars hourly={hourly} onsetLabel="21:00" />);
    hoverAt(container, 920);
    const tip = screen.getByRole('tooltip');
    expect(tip.textContent).toMatch(/22:00/);
    expect(tip.textContent).toMatch(/78/);
    expect(tip.textContent).toMatch(/% of daily total/);
    expect(tip.textContent).toMatch(/Inside 95% window/);
    expect(tip.textContent).not.toMatch(/Onset hour/);

    hoverAt(container, 880);
    const onsetTip = screen.getByRole('tooltip');
    expect(onsetTip.textContent).toMatch(/21:00/);
    expect(onsetTip.textContent).toMatch(/Onset hour \(21:00\)/);

    hoverAt(container, 620);
    expect(screen.getByRole('tooltip').textContent).toMatch(/Outside 95% window/);

    fireEvent.mouseLeave(container.querySelector('.chart-plot'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('shows cumulative percent and 95% threshold status', () => {
    const { container } = render(<CumulativeChart hourly={hourly} />);
    hoverAt(container, 200);
    const early = screen.getByRole('tooltip');
    expect(early.textContent).toMatch(/:\d{2}/);
    expect(early.textContent).toMatch(/Cumulative/);
    expect(early.textContent).toMatch(/Below 95% threshold/);

    hoverAt(container, 980);
    const late = screen.getByRole('tooltip');
    expect(late.textContent).toMatch(/Reached 95% threshold/);
    expect(late.textContent).toMatch(/100\.0%/);

    fireEvent.mouseLeave(container.querySelector('.chart-plot'));
    expect(screen.queryByRole('tooltip')).toBeNull();
  });

  it('keeps the tooltip inside the plot on the right edge', () => {
    const { container } = render(<ActivityBars hourly={hourly} onsetLabel="21:00" />);
    hoverAt(container, 975);
    const tip = screen.getByRole('tooltip');
    expect(tip.style.transform).toMatch(/-100%/);
    expect(Number.parseFloat(tip.style.left)).toBeLessThanOrEqual(975);
  });

  it('redraws when the document theme changes', async () => {
    document.documentElement.setAttribute('data-theme', 'daylight');
    const { container } = render(<ActivityBars hourly={hourly} onsetLabel="21:00" />);
    const svg = container.querySelector('svg');
    expect(svg.getAttribute('data-theme')).toBe('daylight');

    document.documentElement.setAttribute('data-theme', 'command-dark');
    await waitFor(() => {
      expect(svg.getAttribute('data-theme')).toBe('command-dark');
    });
  });
});
