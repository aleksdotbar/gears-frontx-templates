import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData, CartesianRender, CartesianSeriesOption } from '../types';
import { DEFAULT_WIDGET_TEXTS } from '../states';
import { CartesianChart, checkCartesian } from './CartesianChart';
import { seriesColor } from './legend';

/*
 * The cartesian chart's orientation, percent stack, extreme marks, reference lines, bubble sizes and point labels.
 * The tests' charts are 640 by 320 pixels (src-app/test-setup.ts).
 */

const TEAMS: CartesianData = {
  series: [
    { name: 'Open', points: [{ x: 'Web', y: 12 }, { x: 'Data', y: 30 }, { x: 'Infra', y: 6 }] },
    { name: 'Closed', points: [{ x: 'Web', y: 4 }, { x: 'Data', y: 10 }, { x: 'Infra', y: 0 }] },
  ],
};

const alternative = (name: string) => within(screen.getByRole('figure', { name })).getByRole('table', { hidden: true });
/** The plot box: the clip rectangle Recharts draws the series in. */
const plotOf = (container: HTMLElement) => {
  const rect = container.querySelector('clipPath rect')!;
  const [x, y, width, height] = ['x', 'y', 'width', 'height'].map((name) => Number(rect.getAttribute(name)));
  return { left: x, top: y, right: x + width, bottom: y + height };
};
/** A bar's box from its path: Recharts draws a plain bar as "M x,y h w v h h -w Z". */
const boxOf = (path: Element) => {
  const numbers = (path.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
  const xs = numbers.filter((_, index) => index % 2 === 0);
  const ys = numbers.filter((_, index) => index % 2 === 1);
  return { left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys) };
};
const bars = (container: HTMLElement) =>
  [...container.querySelectorAll('.recharts-bar')].map((bar) => [...bar.querySelectorAll('.recharts-rectangle')].map((rect) => ({ ...rectOf(rect) })));
const rectOf = (rect: Element) => {
  const attribute = (name: string) => Number(rect.getAttribute(name));
  if (rect.hasAttribute('width')) return { x: attribute('x'), y: attribute('y'), width: attribute('width'), height: attribute('height') };
  const box = boxOf(rect);
  return { x: box.left, y: box.top, width: box.right - box.left, height: box.bottom - box.top };
};
const failsWith = (payload: { render: CartesianRender; data: CartesianData }, problem: string) => {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  render(<CartesianChart payload={payload} />);
  expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  expect(errors.mock.calls.map((call) => String(call[0]))).toEqual([expect.stringContaining(problem)]);
  errors.mockRestore();
};

describe('cartesian_chart orientation', () => {
  afterEach(() => vi.restoreAllMocks());

  it('draws horizontal bars: the categories down the vertical axis, the values along the horizontal one', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Open', type: 'bar' }] }, data: { series: [TEAMS.series[0]] } }} />);
    expect([...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent)).toEqual(['Web', 'Data', 'Infra']);
    // The x axis carries the numbers.
    expect([...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].every((tick) => /^\d+$/.test(tick.textContent ?? ''))).toBe(true);
    const [open] = bars(container);
    // Each bar starts at the same left edge, its length follows its value, and the bars stand one under the other.
    expect(new Set(open.map((bar) => Math.round(bar.x))).size).toBe(1);
    expect(open[1].width).toBeGreaterThan(open[0].width);
    expect(open[0].width).toBeGreaterThan(open[2].width);
    expect(open[0].width / open[1].width).toBeCloseTo(12 / 30, 1);
    expect(open[0].y).toBeLessThan(open[1].y);
    expect(open[1].y).toBeLessThan(open[2].y);
  });

  it('draws every series type horizontally, down the categories', () => {
    const data: CartesianData = { series: ['a', 'b', 'c'].map((name, index) => ({ name, points: [{ x: 'Web', y: 2 + index }, { x: 'Data', y: 5 + index }] })) };
    const { container } = render(
      <CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'a', type: 'line' }, { name: 'b', type: 'area' }, { name: 'c', type: 'scatter' }] }, data }} />,
    );
    // The line runs from the first category down to the second: its y grows, as its x moves to the larger value.
    const line = (container.querySelector('.recharts-line-curve')?.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    expect(line[3]).toBeGreaterThan(line[1]);
    expect(line[2]).toBeGreaterThan(line[0]);
    expect(container.querySelector('.recharts-area-curve')).not.toBeNull();
    const points = [...container.querySelectorAll('.recharts-scatter-symbol')].map((symbol) => symbol.querySelector('path')?.getAttribute('transform'));
    expect(points).toHaveLength(2);
    const [first, second] = points.map((transform) => (transform ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number));
    expect(second[1]).toBeGreaterThan(first[1]);
    expect(second[0]).toBeGreaterThan(first[0]);
  });

  it.each([
    // Real plot height 320 - 30 - 46 - 8 = 236: 14 bars are 13.5px thick, too thin for a value; a guess of two 30px axes made them 14.4px.
    ['on the secondary axis', 14, { y_axis_secondary: { label: 'Rate' } }],
    // Real plot height 236 again: 13 bars are 14.5px thick, room for a value; a guess of two 46px axes made them 13.5px.
    ['on the primary axis', 13, { y_axis: { label: 'Open' } }],
  ] as const)('sizes the bars by each value axis with its own title, with a title only %s', (_name, count, axes) => {
    const categories = Array.from({ length: count }, (_, index) => `c${index}`);
    const data: CartesianData = {
      series: [
        { name: 'Open', points: categories.map((x, index) => ({ x, y: 10 + index })) },
        { name: 'Rate', points: categories.map((x) => ({ x, y: 0.5 })) },
      ],
    };
    const { container } = render(
      <CartesianChart payload={{ render: { ...axes, orientation: 'horizontal', value_labels: 'auto', legend_position: 'none', series: [{ name: 'Open', type: 'bar' }, { name: 'Rate', type: 'line', y_axis: 'secondary' }] }, data }} />,
    );
    const thickness = bars(container)[0][0].height;
    // The value labels show exactly when the drawn bars have the height of a value's line.
    expect(container.querySelectorAll('.valueLabel').length > 0).toBe(thickness >= 14);
    expect(container.querySelectorAll('.valueLabel').length).toBe(thickness >= 14 ? count : 0);
  });

  it('fails its own check for a horizontal chart whose x axis is not a category axis', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 1, y: 2 }] }] };
    expect(checkCartesian({ orientation: 'horizontal', x_axis: { type: 'value' } }, data)).toBe('cartesian_chart: orientation horizontal needs a category x axis, and the x axis is value');
    expect(checkCartesian({ orientation: 'horizontal', x_axis: { type: 'time' } }, { series: [{ name: 'a', points: [{ x: '2026-11-09T10:00:00Z', y: 2 }] }] })).toContain('the x axis is time');
    expect(checkCartesian({ orientation: 'horizontal' }, TEAMS)).toBeNull();
    expect(checkCartesian({ orientation: 'vertical', x_axis: { type: 'value' } }, data)).toBeNull();
    failsWith({ render: { orientation: 'horizontal', x_axis: { type: 'value' } }, data }, 'orientation horizontal needs a category x axis');
  });
});

describe('cartesian_chart percent stack', () => {
  afterEach(() => vi.restoreAllMocks());

  const STACKED: CartesianRender = { stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'bar', stack_group: 'all' }] };

  it('draws each stack as shares that fill the plot to 100% at every x, with percents on the axis', () => {
    const { container } = render(<CartesianChart payload={{ render: STACKED, data: TEAMS }} />);
    const [open, closed] = bars(container);
    const plot = plotOf(container);
    // Every category's two segments together reach from the bottom of the plot to its top.
    for (const at of [0, 1, 2]) {
      const segments = [open[at], closed[at]].filter((bar) => bar !== undefined && bar.height > 0);
      const top = Math.min(...segments.map((bar) => bar.y));
      const bottom = Math.max(...segments.map((bar) => bar.y + bar.height));
      expect(top).toBeCloseTo(plot.top, 0);
      expect(bottom).toBeCloseTo(plot.bottom, 0);
    }
    // Web: 12 of 16 open, 75%.
    expect(open[0].height / (plot.bottom - plot.top)).toBeCloseTo(0.75, 2);
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    expect(ticks[0]).toBe('0%');
    expect(ticks.at(-1)).toBe('100%');
  });

  it('draws 0% for every member at an x whose group sums to 0, and shows the values and 0% in the tooltip', async () => {
    const data: CartesianData = {
      series: [
        { name: 'Open', points: [{ x: 'Web', y: 3 }, { x: 'Data', y: 0 }] },
        { name: 'Closed', points: [{ x: 'Web', y: 1 }, { x: 'Data', y: 0 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: STACKED, data }} />);
    const [open, closed] = bars(container);
    expect([open[1]?.height ?? 0, closed[1]?.height ?? 0]).toEqual([0, 0]);
    // The plot is about 580px wide: Data, the second category, is at about 480px.
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 480, clientY: 100, pageX: 480, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('DataOpen0 (0%)Closed0 (0%)'));
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 200, clientY: 100, pageX: 200, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('WebOpen3 (75%)Closed1 (25%)'));
  });

  it('shows the exact share of ordinary values in the tooltip: 1 of 80 is 1.25%, rounded to 1.3%', async () => {
    const data: CartesianData = { series: [{ name: 'Open', points: [{ x: 'Web', y: 1 }] }, { name: 'Closed', points: [{ x: 'Web', y: 79 }] }] };
    const { container } = render(<CartesianChart payload={{ render: STACKED, data }} />);
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 300, clientY: 100, pageX: 300, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('WebOpen1 (1.3%)Closed79 (98.8%)'));
  });

  it('stacks lines as shares too, the top line at 100%', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 1 }, { x: 'Tue', y: 3 }] }, { name: 'b', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 1 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { stack_mode: 'percent', series: [{ name: 'a', type: 'line', stack_group: 'g' }, { name: 'b', type: 'line', stack_group: 'g' }] }, data }} />);
    const top = (container.querySelectorAll('.recharts-line-curve')[1]?.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    // Both points of the upper line stand on the plot's top edge.
    expect(top[1]).toBeCloseTo(plotOf(container).top, 0);
    expect(top[3]).toBeCloseTo(plotOf(container).top, 0);
  });

  it('fails its own check for a negative value in a percent stack', () => {
    const data: CartesianData = { series: [TEAMS.series[0], { name: 'Closed', points: [{ x: 'Web', y: 4 }, { x: 'Data', y: -1 }] }] };
    expect(checkCartesian(STACKED, data)).toBe('cartesian_chart: series 1 point 1 is negative, and a percent stack takes no negative value');
    // In an absolute stack a negative value draws below the axis as before.
    expect(checkCartesian({ ...STACKED, stack_mode: 'absolute' }, data)).toBeNull();
    failsWith({ render: STACKED, data }, 'series 1 point 1 is negative');
  });

  it('fails its own check for a series without a stack group on a percent stacked axis', () => {
    const render: CartesianRender = { stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'line' }] };
    expect(checkCartesian(render, TEAMS)).toBe('cartesian_chart: series 1 is on a percent stacked axis without a stack group');
    // On the other axis it keeps its own values.
    expect(checkCartesian({ ...render, series: [render.series![0], { name: 'Closed', type: 'line', y_axis: 'secondary' }] }, TEAMS)).toBeNull();
  });
});

describe('cartesian_chart extreme marks', () => {
  afterEach(() => vi.restoreAllMocks());

  // Mon and Thu tie for the highest value, Tue and Fri for the lowest; Wed is null.
  const WEEK: CartesianData = { series: [{ name: 'Load', points: [{ x: 'Mon', y: 9 }, { x: 'Tue', y: 2 }, { x: 'Wed', y: null }, { x: 'Thu', y: 9 }, { x: 'Fri', y: 2 }] }] };
  const marks = (container: HTMLElement) =>
    [...container.querySelectorAll('[data-extreme-mark]')].map((mark) => [mark.getAttribute('data-extreme-mark'), mark.querySelector('text')?.textContent, Math.round(Number(mark.querySelector('circle')?.getAttribute('cx')))]);
  const xOf = (container: HTMLElement, category: string) => {
    const tick = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].find((text) => text.textContent === category)!;
    return Math.round(Number(tick.getAttribute('x')));
  };

  it.each([
    ['min', ['min']],
    ['max', ['max']],
    ['both', ['max', 'min']],
  ] as const)('marks the %s of a line on the first such point in axis order, with the value', (asked, kinds) => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'line', mark_extremes: asked }] }, data: WEEK }} />);
    const expected = kinds.map((kind) => (kind === 'max' ? ['max', '9', xOf(container, 'Mon')] : ['min', '2', xOf(container, 'Tue')]));
    expect(marks(container).sort()).toEqual(expected.sort());
  });

  it('marks the extremes of an area, the highest label above its point and the lowest below', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'area', mark_extremes: 'both' }] }, data: WEEK }} />);
    const at = (kind: string) => {
      const mark = container.querySelector(`[data-extreme-mark="${kind}"]`)!;
      return { dot: Number(mark.querySelector('circle')!.getAttribute('cy')), text: Number(mark.querySelector('text')!.getAttribute('y')) };
    };
    expect(at('max').text).toBeLessThan(at('max').dot);
    expect(at('min').text).toBeGreaterThan(at('min').dot);
  });

  it('moves the highest label under its point when above it would leave the plot', () => {
    // 0 to 100 gives a domain of exactly 0 to 100: the highest point stands on the plot's top edge.
    const data: CartesianData = { series: [{ name: 'Load', points: [{ x: 'Mon', y: 0 }, { x: 'Tue', y: 100 }, { x: 'Wed', y: 40 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'line', mark_extremes: 'both' }] }, data }} />);
    const mark = (kind: string) => {
      const group = container.querySelector(`[data-extreme-mark="${kind}"]`)!;
      return { dot: Number(group.querySelector('circle')!.getAttribute('cy')), text: Number(group.querySelector('text')!.getAttribute('y')) };
    };
    const plot = plotOf(container);
    expect(mark('max').dot).toBeCloseTo(plot.top, 0);
    // Below the point, inside the plot; the lowest, on the bottom edge, goes above its point the same way.
    expect(mark('max').text).toBeGreaterThan(mark('max').dot);
    expect(mark('min').dot).toBeCloseTo(plot.bottom, 0);
    expect(mark('min').text).toBeLessThan(mark('min').dot);
  });

  it('writes the extreme labels beside their points on a horizontal chart: the highest right of it, the lowest left of it', () => {
    // The highest, 45, stands well inside a 0 to 60 axis, so its label has room on its own side.
    const data: CartesianData = { series: [{ name: 'Load', points: [{ x: 'Web', y: 20 }, { x: 'Data', y: 45 }, { x: 'Infra', y: 35 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Load', type: 'line', mark_extremes: 'both' }] }, data }} />);
    const mark = (kind: string) => {
      const group = container.querySelector(`[data-extreme-mark="${kind}"]`)!;
      const text = group.querySelector('text')!;
      return { cx: Number(group.querySelector('circle')!.getAttribute('cx')), cy: Number(group.querySelector('circle')!.getAttribute('cy')), x: Number(text.getAttribute('x')), y: Number(text.getAttribute('y')), anchor: text.getAttribute('text-anchor') };
    };
    expect(mark('max')).toMatchObject({ anchor: 'start' });
    expect(mark('max').x).toBeGreaterThan(mark('max').cx);
    expect(mark('min')).toMatchObject({ anchor: 'end' });
    expect(mark('min').x).toBeLessThan(mark('min').cx);
    // Level with the point, not above or below it.
    expect(Math.abs(mark('max').y - mark('max').cy)).toBeLessThanOrEqual(4);
  });

  it('draws no mark for a series of nulls', () => {
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'line', mark_extremes: 'both' }, { name: 'Empty', type: 'line', mark_extremes: 'both' }] }, data: { series: [...WEEK.series, { name: 'Empty', points: [{ x: 'Mon', y: null }] }] } }} />,
    );
    expect(container.querySelectorAll('[data-extreme-mark]')).toHaveLength(2);
  });

  it('fails its own check for mark_extremes on a bar or scatter series', () => {
    // Delivered JSON can leave out a type the TypeScript option requires.
    const UNTYPED = { name: 'Load', mark_extremes: 'max' } as CartesianSeriesOption;
    expect(checkCartesian({ series: [{ name: 'Load', type: 'bar', mark_extremes: 'max' }] }, WEEK)).toBe('cartesian_chart: series option 0 is a bar, and mark_extremes applies to a line or area');
    expect(checkCartesian({ series: [{ name: 'Load', type: 'scatter', mark_extremes: 'min' }] }, WEEK)).toContain('series option 0 is a scatter');
    // An option without a type draws as bars, and the reason says so.
    expect(checkCartesian({ series: [UNTYPED] }, WEEK)).toBe('cartesian_chart: series option 0 is a bar, and mark_extremes applies to a line or area');
    failsWith({ render: { series: [UNTYPED] }, data: WEEK }, 'series option 0 is a bar, and mark_extremes');
    cleanup();
    failsWith({ render: { series: [{ name: 'Load', type: 'bar', mark_extremes: 'both' }] }, data: WEEK }, 'mark_extremes applies to a line or area');
  });
});

describe('cartesian_chart end label on a horizontal chart', () => {
  it('writes the series name right of its last point, level with it', () => {
    const data: CartesianData = { series: [{ name: 'Target', points: [{ x: 'Web', y: 20 }, { x: 'Data', y: 60 }, { x: 'Infra', y: 35 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Target', type: 'line', label: 'Goal' }] }, data }} />);
    const label = [...container.querySelectorAll('.lineLabel')].find((text) => text.textContent === 'Goal')!;
    // The line's last point is its lowest category, Infra: the last pair of numbers of its path.
    const path = (container.querySelector('.recharts-line-curve')?.getAttribute('d') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
    const [x, y] = path.slice(-2);
    expect(label.getAttribute('text-anchor')).toBe('start');
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(x);
    expect(Math.abs(Number(label.getAttribute('y')) - y)).toBeLessThanOrEqual(4);
  });
});

describe('cartesian_chart reference lines', () => {
  afterEach(() => vi.restoreAllMocks());

  const lineOf = (container: HTMLElement, index = 0) => container.querySelectorAll('.recharts-reference-line')[index];

  it('extends the value axis to a line above the data, and draws it inside the plot', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Open', type: 'bar' }], reference_lines: [{ value: 50, label: 'Goal' }] }, data: { series: [TEAMS.series[0]] } }} />);
    const line = lineOf(container).querySelector('line')!;
    const y = Number(line.getAttribute('y1'));
    const plot = plotOf(container);
    // 50 is above the highest value, 30: without the extension Recharts would leave the line out.
    expect(y).toBeGreaterThanOrEqual(plot.top);
    expect(y).toBeLessThanOrEqual(plot.bottom);
    // It runs across the plot, in the muted tone, dashed by default, with its label at its end.
    expect(Number(line.getAttribute('x1'))).toBeCloseTo(plot.left, 0);
    expect(Number(line.getAttribute('x2'))).toBeCloseTo(plot.right, 0);
    expect(line.getAttribute('stroke')).toBe('var(--muted-foreground)');
    expect(line.getAttribute('stroke-dasharray')).toBe('4 4');
    // Recharts draws reference labels in a layer of their own.
    const label = [...container.querySelectorAll('.referenceLabel')].find((text) => text.textContent === 'Goal')!;
    expect(label).toBeDefined();
    expect(Number(label.getAttribute('x'))).toBeGreaterThan((plot.left + plot.right) / 2);
    // It stands above the line: its baseline at or over the line's y.
    expect(Number(label.getAttribute('y'))).toBeLessThanOrEqual(y);
  });

  it('draws a solid line, and an upright line at a category of the x axis', () => {
    const { container } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Open', type: 'bar' }], reference_lines: [{ value: 10, line_style: 'solid' }, { axis: 'x', value: 'Data', label: 'Release' }] }, data: { series: [TEAMS.series[0]] } }} />,
    );
    expect(lineOf(container, 0).querySelector('line')!.hasAttribute('stroke-dasharray')).toBe(false);
    const upright = lineOf(container, 1).querySelector('line')!;
    expect(upright.getAttribute('x1')).toBe(upright.getAttribute('x2'));
    const label = container.querySelector('.referenceLabel')!;
    expect(label.textContent).toBe('Release');
    // The label of an upright line stands at its top, right of it.
    expect(Number(label.getAttribute('x'))).toBeGreaterThan(Number(upright.getAttribute('x1')));
    expect(Number(label.getAttribute('y'))).toBeLessThan((plotOf(container).top + plotOf(container).bottom) / 2);
  });

  it('draws a line on the secondary axis and on a horizontal chart', () => {
    const data: CartesianData = { series: [TEAMS.series[0], { name: 'Rate', points: [{ x: 'Web', y: 0.2 }, { x: 'Data', y: 0.4 }, { x: 'Infra', y: 0.1 }] }] };
    const { container, unmount } = render(
      <CartesianChart payload={{ render: { series: [{ name: 'Open', type: 'bar' }, { name: 'Rate', type: 'line', y_axis: 'secondary' }], reference_lines: [{ axis: 'y_secondary', value: 0.3 }] }, data }} />,
    );
    // The line stands where 0.3 is on the secondary axis, read from two of its ticks, far from 0.3 on the primary one.
    // The secondary axis is the one right of the plot: its ticks have the larger x.
    const tickX = (axis: Element) => Number(axis.querySelector('.recharts-cartesian-axis-tick-value')?.getAttribute('x'));
    const ticks = [...container.querySelectorAll('.recharts-yAxis-tick-labels')].sort((a, b) => tickX(b) - tickX(a))[0].querySelectorAll('.recharts-cartesian-axis-tick-value');
    const [low, high] = [ticks[0], ticks[ticks.length - 1]].map((tick) => ({ value: Number(tick.textContent), y: Number(tick.getAttribute('y')) }));
    const expected = low.y + ((0.3 - low.value) / (high.value - low.value)) * (high.y - low.y);
    expect(Number(lineOf(container).querySelector('line')!.getAttribute('y1'))).toBeCloseTo(expected, 0);
    unmount();
    const { container: across } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Open', type: 'bar' }], reference_lines: [{ value: 40 }] }, data: { series: [TEAMS.series[0]] } }} />);
    // On a horizontal chart a value line stands upright, inside the plot, past the longest bar.
    const line = lineOf(across).querySelector('line')!;
    const plot = plotOf(across);
    expect(line.getAttribute('x1')).toBe(line.getAttribute('x2'));
    expect(Number(line.getAttribute('x1'))).toBeLessThanOrEqual(plot.right);
    expect(Number(line.getAttribute('x1'))).toBeGreaterThan(Math.max(...bars(across)[0].map((bar) => bar.x + bar.width)));
  });

  it('fails its own check for a line on the secondary axis when no series uses it', () => {
    expect(checkCartesian({ reference_lines: [{ axis: 'y_secondary', value: 1 }] }, TEAMS)).toBe('cartesian_chart: reference line 0 is on y_secondary, and no series uses the secondary axis');
    failsWith({ render: { reference_lines: [{ value: 1 }, { axis: 'y_secondary', value: 1 }] }, data: TEAMS }, 'reference line 1 is on y_secondary');
  });

  it('fails its own check for a category value on a y axis or on a value x axis', () => {
    expect(checkCartesian({ reference_lines: [{ value: 'Web' }] }, TEAMS)).toBe('cartesian_chart: reference line 0 has a category value, and its axis is not a category x axis');
    const values: CartesianData = { series: [{ name: 'a', points: [{ x: 1, y: 2 }] }] };
    expect(checkCartesian({ x_axis: { type: 'value' }, reference_lines: [{ axis: 'x', value: 'one' }] }, values)).toContain('reference line 0 has a category value');
    expect(checkCartesian({ x_axis: { type: 'value' }, reference_lines: [{ axis: 'x', value: 1 }] }, values)).toBeNull();
    failsWith({ render: { reference_lines: [{ value: 'Web' }] }, data: TEAMS }, 'reference line 0 has a category value');
  });

  // Three days of a time axis, as points of a line and of a scatter, and as scatter points alone.
  const DAYS: CartesianData = {
    series: [
      { name: 'Load', points: [{ x: '2026-11-01T00:00:00Z', y: 4 }, { x: '2026-11-02T00:00:00Z', y: 9 }, { x: '2026-11-03T00:00:00Z', y: 6 }] },
      { name: 'Peaks', points: [{ x: '2026-11-01T00:00:00Z', y: 5 }, { x: '2026-11-02T00:00:00Z', y: 8 }, { x: '2026-11-03T00:00:00Z', y: 7 }] },
    ],
  };
  const symbolX = (container: HTMLElement, index: number) => Number((container.querySelectorAll('.recharts-scatter-symbol path')[index].getAttribute('transform') ?? '').match(/-?\d+(\.\d+)?/)![0]);

  it.each([
    ['beside a line', [{ name: 'Load', type: 'line' }, { name: 'Peaks', type: 'scatter' }]],
    ['among scatter points alone', [{ name: 'Load', type: 'scatter' }, { name: 'Peaks', type: 'scatter' }]],
  ] as const)('draws an ISO date-time line on a time x axis where a point with that x stands, %s', (_name, series) => {
    const { container } = render(
      <CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [...series], reference_lines: [{ axis: 'x', value: '2026-11-02T00:00:00Z' }, { axis: 'x', value: Date.parse('2026-11-03T00:00:00Z') }] }, data: DAYS }} />,
    );
    const xs = [0, 1].map((index) => Number(lineOf(container, index).querySelector('line')!.getAttribute('x1')));
    const points = [...container.querySelectorAll('.recharts-scatter-symbol path')].length;
    // The scatter's second and third points: the 2nd and the 3rd of November.
    expect(xs[0]).toBeCloseTo(symbolX(container, points - 2), 0);
    expect(xs[1]).toBeCloseTo(symbolX(container, points - 1), 0);
  });

  it('fails its own check for a line on a time x axis that is no date-time, or past the times a date holds', () => {
    const time: CartesianRender = { x_axis: { type: 'time' }, series: [{ name: 'Load', type: 'line' }] };
    const reason = 'cartesian_chart: reference line 0 needs an ISO 8601 date-time, a YYYY-MM-DD date or epoch milliseconds on the time x axis';
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: 'next week' }] }, DAYS)).toBe(reason);
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: 1e20 }] }, DAYS)).toBe(reason);
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: '2026-11-02T00:00:00Z' }] }, DAYS)).toBeNull();
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: 8.64e15 }] }, DAYS)).toBeNull();
    failsWith({ render: { ...time, reference_lines: [{ axis: 'x', value: 'next week' }] }, data: DAYS }, 'reference line 0 needs an ISO 8601 date-time');
    cleanup();
    failsWith({ render: { ...time, reference_lines: [{ axis: 'x', value: 1e20 }] }, data: DAYS }, 'reference line 0 needs an ISO 8601 date-time');
  });

  it('takes a bare date on a time x axis as its UTC midnight, and fails a date the calendar does not have', () => {
    const time: CartesianRender = { x_axis: { type: 'time' }, series: [{ name: 'Load', type: 'line' }] };
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: '2026-11-02' }] }, DAYS)).toBeNull();
    expect(checkCartesian({ ...time, reference_lines: [{ axis: 'x', value: '2026-02-30' }] }, DAYS)).toBe(
      'cartesian_chart: reference line 0 needs an ISO 8601 date-time, a YYYY-MM-DD date or epoch milliseconds on the time x axis',
    );
    // The line on a bare date stands where the line on that date's UTC midnight stands.
    const lineX = (value: string) => {
      const { container, unmount } = render(<CartesianChart payload={{ render: { ...time, reference_lines: [{ axis: 'x', value }] }, data: DAYS }} label="Days" />);
      const x = Number(container.querySelector('.recharts-reference-line line')?.getAttribute('x1'));
      unmount();
      return x;
    };
    expect(lineX('2026-11-02')).toBeCloseTo(lineX('2026-11-02T00:00:00Z'), 3);
  });

  it.each([
    ['y', { y_axis: { type: 'log' as const } }],
    ['y_secondary', { y_axis_secondary: { type: 'log' as const } }],
  ] as const)('fails its own check for a line at or below zero on a log %s axis', (on, axes) => {
    const options: CartesianRender = { ...axes, series: [{ name: 'Open', type: 'bar' }, { name: 'Closed', type: 'line', y_axis: 'secondary' }] };
    const data: CartesianData = { series: [{ name: 'Open', points: [{ x: 'Web', y: 12 }] }, { name: 'Closed', points: [{ x: 'Web', y: 4 }] }] };
    const reason = 'cartesian_chart: reference line 0 needs a value above zero on its log axis';
    expect(checkCartesian({ ...options, reference_lines: [{ axis: on, value: 0 }] }, data)).toBe(reason);
    expect(checkCartesian({ ...options, reference_lines: [{ axis: on, value: -3 }] }, data)).toBe(reason);
    expect(checkCartesian({ ...options, reference_lines: [{ axis: on, value: 2 }] }, data)).toBeNull();
    failsWith({ render: { ...options, reference_lines: [{ axis: on, value: 0 }] }, data }, 'needs a value above zero on its log axis');
  });

  it('fails its own check for a line off a percent axis, a share from 0 to 1', () => {
    const options: CartesianRender = { stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'bar', stack_group: 'all' }] };
    const reason = 'cartesian_chart: reference line 0 is off its axis: on a percent axis a value is a share from 0 to 1';
    expect(checkCartesian({ ...options, reference_lines: [{ value: 50 }] }, TEAMS)).toBe(reason);
    expect(checkCartesian({ ...options, reference_lines: [{ value: 0.5 }] }, TEAMS)).toBeNull();
    // An axis with no stack group keeps its own values.
    expect(checkCartesian({ stack_mode: 'percent', series: [{ name: 'Open', type: 'bar', stack_group: 'all' }, { name: 'Closed', type: 'line', y_axis: 'secondary' }], reference_lines: [{ axis: 'y_secondary', value: 50 }] }, TEAMS)).toBeNull();
    failsWith({ render: { ...options, reference_lines: [{ value: 50 }] }, data: TEAMS }, 'on a percent axis a value is a share from 0 to 1');
    vi.restoreAllMocks();
    const { container } = render(<CartesianChart payload={{ render: { ...options, reference_lines: [{ value: 0.5 }] }, data: TEAMS }} />);
    // A share of 0.5 stands halfway up the plot.
    const plot = plotOf(container);
    expect(Number(lineOf(container).querySelector('line')!.getAttribute('y1'))).toBeCloseTo((plot.top + plot.bottom) / 2, 0);
  });

  it('fails its own check for a number value on a category x axis', () => {
    expect(checkCartesian({ reference_lines: [{ axis: 'x', value: 2 }] }, TEAMS)).toBe('cartesian_chart: reference line 0 has a number value on a category x axis, which takes a category');
    expect(checkCartesian({ reference_lines: [{ axis: 'x', value: 'Web' }] }, TEAMS)).toBeNull();
    failsWith({ render: { reference_lines: [{ axis: 'x', value: 2 }] }, data: TEAMS }, 'number value on a category x axis');
  });
});

describe('cartesian_chart bubble sizes', () => {
  afterEach(() => vi.restoreAllMocks());

  const BUBBLES: CartesianData = {
    series: [{ name: 'Repos', points: [{ x: 1, y: 10, size: 400 }, { x: 2, y: 20, size: 100 }, { x: 3, y: 15, size: 25 }, { x: 4, y: 12, size: null }] }],
  };
  const RENDER: CartesianRender = { x_axis: { type: 'value' }, series: [{ name: 'Repos', type: 'scatter' }], size_label: 'Contributors', drill_down: true };
  /** A circle symbol's radius from its path, which Recharts starts at its leftmost point: "M-r,0A...". */
  const radii = (container: HTMLElement) => [...container.querySelectorAll('.recharts-scatter-symbol path')].map((path) => Math.abs(Number((path.getAttribute('d') ?? '').match(/^M(-?\d+(\.\d+)?)/)?.[1])));

  it('gives each point an area in proportion to its size, a missing size the smallest bubble', () => {
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: BUBBLES }} />);
    const [large, medium, small, none] = radii(container);
    expect(large).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(small);
    expect(small).toBeGreaterThanOrEqual(none);
    // Areas in proportion: 400 against 100 is four times the area, twice the radius.
    expect(large / medium).toBeCloseTo(2, 1);
    expect(large).toBeCloseTo(18, 0);
  });

  it('keeps every bubble, the ones at the edges of the data too, inside the plot', () => {
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: BUBBLES }} />);
    const plot = plotOf(container);
    const discs = [...container.querySelectorAll('.recharts-scatter-symbol path')].map((path) => {
      const [cx, cy] = (path.getAttribute('transform') ?? '').match(/-?\d+(\.\d+)?/g)!.map(Number);
      const r = Math.abs(Number((path.getAttribute('d') ?? '').match(/^M(-?\d+(\.\d+)?)/)?.[1]));
      return { left: cx - r, right: cx + r, top: cy - r, bottom: cy + r };
    });
    expect(discs).toHaveLength(4);
    for (const disc of discs) {
      expect(disc.left).toBeGreaterThanOrEqual(plot.left - 0.5);
      expect(disc.right).toBeLessThanOrEqual(plot.right + 0.5);
      expect(disc.top).toBeGreaterThanOrEqual(plot.top - 0.5);
      expect(disc.bottom).toBeLessThanOrEqual(plot.bottom + 0.5);
    }
  });

  it('names the size in the tooltip and the data view by size_label', async () => {
    const user = userEvent.setup();
    const { container } = render(<CartesianChart payload={{ render: RENDER, data: BUBBLES }} label="Repos" />);
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[0]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[0]);
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent).toContain('Contributors400'));
    expect(within(alternative('Repos')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Series', 'x', 'y', 'Contributors']);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Repos' });
    expect(await within(region).findByRole('columnheader', { name: /Contributors/ })).toBeTruthy();
  });

  it('sizes scatter points over categories, and lists the sizes in their own column', () => {
    const data: CartesianData = { series: [{ name: 'Repos', points: [{ x: 'Web', y: 10, size: 9 }, { x: 'Data', y: 20, size: 1 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Repos', type: 'scatter' }] }, data }} label="Over categories" />);
    const [large, small] = radii(container);
    expect(large / small).toBeCloseTo(3, 1);
    expect(within(alternative('Over categories')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['x', 'Repos', 'Repos: Size']);
  });

  it('takes the size name from the texts when the render gives no size_label', () => {
    const data: CartesianData = { series: [{ name: 'Repos', points: [{ x: 'Web', y: 10, size: 9 }] }] };
    const texts = { ...DEFAULT_WIDGET_TEXTS, columns: { ...DEFAULT_WIDGET_TEXTS.columns, size: 'Groesse' } };
    render(<CartesianChart payload={{ render: { series: [{ name: 'Repos', type: 'scatter' }] }, data }} label="Sized" texts={texts} />);
    expect(within(alternative('Sized')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['x', 'Repos', 'Repos: Groesse']);
  });

  it('sizes scatter points on a time axis next to a line, and lists their sizes', () => {
    const data: CartesianData = {
      series: [
        { name: 'Load', points: [{ x: '2026-11-01T00:00:00Z', y: 4 }, { x: '2026-11-02T00:00:00Z', y: 9 }, { x: '2026-11-03T00:00:00Z', y: 6 }] },
        { name: 'Repos', points: [{ x: '2026-11-01T00:00:00Z', y: 5, size: 100 }, { x: '2026-11-02T00:00:00Z', y: 8, size: 25 }, { x: '2026-11-03T00:00:00Z', y: 7, size: 400 }] },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'time' }, series: [{ name: 'Load', type: 'line' }, { name: 'Repos', type: 'scatter' }] }, data }} label="Over time" />);
    const [medium, small, large] = radii(container);
    expect(large).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(small);
    expect(large / medium).toBeCloseTo(2, 1);
    const rows = within(alternative('Over time')).getAllByRole('row', { hidden: true }).slice(1);
    expect(rows.map((row) => [...row.querySelectorAll('td')].at(-1)?.textContent)).toEqual(['100', '25', '400']);
  });

  it('fails its own check for a size on a point of a series that is not a scatter', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Web', y: 1 }, { x: 'Data', y: 2, size: 3 }] }] };
    expect(checkCartesian({ series: [{ name: 'a', type: 'bar' }] }, data)).toBe('cartesian_chart: series 0 point 1 has a size, and only a scatter series takes one');
    // A series without an option draws as bars, so it takes no size either.
    expect(checkCartesian({}, data)).toContain('series 0 point 1 has a size');
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }] }, data)).toBeNull();
    expect(checkCartesian({}, { series: [{ name: 'a', points: [{ x: 'Web', y: 1, size: null }] }] })).toBeNull();
    failsWith({ render: { series: [{ name: 'a', type: 'line' }] }, data }, 'only a scatter series takes one');
  });
});

describe('cartesian_chart long form and series_default', () => {
  afterEach(() => vi.restoreAllMocks());

  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu'];
  /** Eight rows of a CI API, `{day, outcome, count}`: two outcomes over four days, as a transform maps them to points. */
  const ROWS = DAYS.flatMap((day, index) => [
    { day, outcome: 'ok', count: 10 + index },
    { day, outcome: 'failed', count: 1 + index },
  ]);
  const POINTS = ROWS.map((row) => ({ x: row.day, y: row.count, series: row.outcome }));
  const legendItems = (container: HTMLElement) => [...container.querySelectorAll('.recharts-legend-wrapper [class*="legendItem"]')].map((item) => item.textContent);
  /** The colour of each series, in series order, from the chart's light-theme style. */
  const colours = (container: HTMLElement) => {
    const text = [...container.querySelectorAll('style')].map((style) => style.textContent ?? '').join('\n').split('[data-theme=')[0];
    return [...text.matchAll(/--color-s(\d+): ([^;]+);/g)].sort((a, b) => Number(a[1]) - Number(b[1])).map((match) => match[2]);
  };
  const ticks = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);

  it('stacks eight rows of two outcomes over four days into four bars, with two legend entries', () => {
    const { container } = render(<CartesianChart payload={{ render: { series_default: { type: 'bar', stack_group: 'runs' }, legend_position: 'bottom' }, data: { points: POINTS } }} label="Runs" />);
    expect(ticks(container)).toEqual(DAYS);
    const [ok, failed] = bars(container);
    expect(bars(container)).toHaveLength(2);
    expect(ok).toHaveLength(4);
    expect(failed).toHaveLength(4);
    // One bar per day: the failed part sits on top of the ok part, in the same slot.
    for (const at of [0, 1, 2, 3]) {
      expect(failed[at].x).toBeCloseTo(ok[at].x, 5);
      expect(failed[at].width).toBeCloseTo(ok[at].width, 5);
      expect(failed[at].y + failed[at].height).toBeCloseTo(ok[at].y, 5);
    }
    expect(legendItems(container)).toEqual(['ok', 'failed']);
    expect(colours(container)).toEqual([seriesColor(0), seriesColor(1)]);
  });

  it('orders the series with an entry of their own first, in the order of those entries, then the others as they first appear', () => {
    const points = ['c', 'a', 'b', 'd', 'a', 'c'].map((series, index) => ({ x: `x${index % 2}`, y: index + 1, series }));
    const payload = {
      render: { series: [{ name: 'b', type: 'bar' as const, stack_group: 's' }, { name: 'missing', type: 'line' as const }, { name: 'a', type: 'bar' as const, stack_group: 's' }], series_default: { stack_group: 's' }, legend_position: 'bottom' as const },
      data: { points },
    };
    const { container } = render(<CartesianChart payload={payload} label="Order" />);
    // An entry naming no series of the data takes no place.
    expect(legendItems(container)).toEqual(['b', 'a', 'c', 'd']);
    expect(colours(container)).toEqual([0, 1, 2, 3].map((index) => seriesColor(index)));
    // Stack order follows: b at the bottom of the x0 stack, then a, then c.
    const [b, a, c] = bars(container);
    expect(a[0].y + a[0].height).toBeCloseTo(b[0].y, 5);
    expect(c[0].y + c[0].height).toBeCloseTo(a[0].y, 5);
  });

  it('keeps the points of a null series name as one unnamed series in its first-seen place, apart from a series named "null"', () => {
    const points = ['a', null, 'b', null, 'null', 'a'].map((series, index) => ({ x: `x${index % 2}`, y: index + 1, series }));
    const payload = { render: { series: [{ name: 'b', type: 'bar' as const }], series_default: { type: 'bar' as const }, legend_position: 'bottom' as const }, data: { points } };
    const { container } = render(<CartesianChart payload={payload} label="Unnamed" />);
    // b has an entry of its own and comes first; then a, the unnamed series and "null" as they first appear.
    expect(legendItems(container)).toEqual(['b', 'a', '', 'null']);
    expect(colours(container)).toEqual([0, 1, 2, 3].map((index) => seriesColor(index)));
  });

  it('keeps the series form in delivered order, whatever the order of the render entries', () => {
    const payload = {
      render: { series: [{ name: 'B', type: 'bar' as const }, { name: 'A', type: 'bar' as const }], legend_position: 'bottom' as const },
      data: { series: [{ name: 'A', points: [{ x: 'q', y: 1 }] }, { name: 'B', points: [{ x: 'q', y: 2 }] }] },
    };
    const { container } = render(<CartesianChart payload={payload} label="Delivered" />);
    expect(legendItems(container)).toEqual(['A', 'B']);
  });

  it('fails its own check for data with both series and points, or with neither', () => {
    expect(checkCartesian({}, { series: [], points: [] } as unknown as CartesianData)).toBe('cartesian_chart: the data has both series and points, and takes exactly one of them');
    expect(checkCartesian({}, {} as CartesianData)).toBe('cartesian_chart: the data has neither series nor points, and takes exactly one of them');
    failsWith({ render: {}, data: { series: [], points: POINTS } as unknown as CartesianData }, 'cartesian_chart: the data has both series and points');
  });

  it('names the point by its index in the long form when a check fails on it', () => {
    const points = [...POINTS.slice(0, 5), { x: 'Fri', y: 3, series: 'ok' }, ...POINTS.slice(5)];
    expect(checkCartesian({ x_axis: { type: 'value' } }, { points: points.map((point, index) => ({ ...point, x: index === 5 ? 'Fri' : index })) })).toBe('cartesian_chart: point 5 needs a number x');
    expect(checkCartesian({ stack_mode: 'percent', series_default: { stack_group: 'runs' } }, { points: points.map((point, index) => (index === 6 ? { ...point, y: -1 } : point)) })).toBe('cartesian_chart: point 6 is negative, and a percent stack takes no negative value');
    // The failed series first appears at point 1.
    expect(checkCartesian({ stack_mode: 'percent', series: [{ name: 'ok', type: 'bar', stack_group: 'runs' }] }, { points: POINTS })).toBe('cartesian_chart: the series of point 1 is on a percent stacked axis without a stack group');
  });

  it('draws the series form by series_default for every series without an entry of its own', () => {
    const payload = {
      render: { series: [{ name: 'Total', type: 'bar' as const }], series_default: { type: 'line' as const } },
      data: { series: ['Total', 'Web', 'Data'].map((name, index) => ({ name, points: [{ x: 'Q1', y: index + 1 }, { x: 'Q2', y: index + 2 }] })) },
    };
    const { container } = render(<CartesianChart payload={payload} label="Defaults" />);
    expect(container.querySelectorAll('.recharts-bar')).toHaveLength(1);
    expect(container.querySelectorAll('.recharts-line')).toHaveLength(2);
    // Without series_default, a series without an entry draws as bars, as before.
    cleanup();
    const plain = render(<CartesianChart payload={{ ...payload, render: { series: payload.render.series } }} label="Plain" />);
    expect(plain.container.querySelectorAll('.recharts-bar')).toHaveLength(3);
    expect(plain.container.querySelectorAll('.recharts-line')).toHaveLength(0);
  });

  it('draws a percent stack of the long form: each day fills the plot to 100%', () => {
    const { container } = render(<CartesianChart payload={{ render: { stack_mode: 'percent', series_default: { type: 'bar', stack_group: 'runs' } }, data: { points: POINTS } }} label="Shares" />);
    const [ok, failed] = bars(container);
    const plot = plotOf(container);
    for (const at of [0, 1, 2, 3]) {
      expect(failed[at].y).toBeCloseTo(plot.top, 0);
      expect(ok[at].y + ok[at].height).toBeCloseTo(plot.bottom, 0);
    }
    // Mon: 10 of 11 ok.
    expect(ok[0].height / (plot.bottom - plot.top)).toBeCloseTo(10 / 11, 2);
  });

  it('gives each of twelve outcomes of the long form a colour of its own', () => {
    const outcomes = Array.from({ length: 12 }, (_, index) => `outcome ${index}`);
    const points = DAYS.flatMap((day) => outcomes.map((series, index) => ({ x: day, y: index + 1, series })));
    const { container } = render(<CartesianChart payload={{ render: { series_default: { stack_group: 'runs' }, legend_position: 'bottom' }, data: { points } }} label="Outcomes" />);
    expect(legendItems(container)).toEqual(outcomes);
    const drawn = colours(container);
    expect(drawn).toHaveLength(12);
    expect(new Set(drawn).size).toBe(12);
    expect(drawn).toEqual(outcomes.map((_, index) => seriesColor(index)));
  });
});

describe('cartesian_chart point labels', () => {
  afterEach(() => vi.restoreAllMocks());

  // One point per repository: x commits, y reviews, size contributors. The last point has no label.
  const REPOS: CartesianData = {
    series: [{ name: 'Repos', points: [{ x: '2026-11-01', y: 10, size: 400, label: 'web' }, { x: '2026-11-02', y: 20, size: 100, label: 'api' }, { x: '2026-11-03', y: 15, size: 25, label: null }] }],
  };
  const RENDER: CartesianRender = { x_axis: { type: 'time' }, series: [{ name: 'Repos', type: 'scatter' }], size_label: 'Contributors', drill_down: true };
  const cells = (table: HTMLElement) => within(table).getAllByRole('row', { hidden: true }).map((row) => [...row.querySelectorAll('th, td')].map((cell) => cell.textContent));
  const tooltipAt = async (container: HTMLElement, symbol: number) => {
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[symbol]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[symbol]);
    return waitFor(() => {
      const text = container.querySelector('.recharts-tooltip-wrapper')?.textContent;
      expect(text).toContain('Contributors');
      return text;
    });
  };

  it('lists the labels in their own column after the series, in the text alternative and the data view', async () => {
    const user = userEvent.setup();
    render(<CartesianChart payload={{ render: RENDER, data: REPOS }} label="Repos" />);
    const expected = [
      ['Series', 'Label', 'x', 'y', 'Contributors'],
      ['Repos', 'web', 'Nov 1, 2026', '10', '400'],
      ['Repos', 'api', 'Nov 2, 2026', '20', '100'],
      ['Repos', '', 'Nov 3, 2026', '15', '25'],
    ];
    expect(cells(alternative('Repos'))).toEqual(expected);
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Repos' });
    expect(within(region).getAllByRole('columnheader').map((cell) => cell.textContent)).toEqual(expected[0]);
    expect(within(region).getAllByRole('row').map((row) => row.textContent)).toEqual(expect.arrayContaining(['ReposwebNov 1, 202610400']));
  });

  it('names a labelled point over its values in the tooltip, and gives a point without a label no name', async () => {
    const { container, unmount } = render(<CartesianChart payload={{ render: RENDER, data: REPOS }} />);
    expect(await tooltipAt(container, 0)).toMatch(/^webx/);
    unmount();
    const again = render(<CartesianChart payload={{ render: RENDER, data: REPOS }} />);
    expect(await tooltipAt(again.container, 2)).toMatch(/^xNov 3, 2026/);
    // No empty heading either: the tooltip holds only its value rows.
    expect(again.container.querySelector('.recharts-tooltip-wrapper > div')?.children).toHaveLength(1);
  });

  it('gives an empty point label no label column and no tooltip header', async () => {
    // An empty string is no label, as a blank name is no name: it adds neither a Label column nor a tooltip header.
    const data: CartesianData = {
      series: [{ name: 'Repos', points: [{ x: '2026-11-01', y: 10, size: 400, label: '' }, { x: '2026-11-02', y: 20, size: 100, label: '' }] }],
    };
    const { container } = render(<CartesianChart payload={{ render: RENDER, data }} label="Repos" />);
    expect(within(alternative('Repos')).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent)).toEqual(['Series', 'x', 'y', 'Contributors']);
    expect(await tooltipAt(container, 0)).toMatch(/^x/);
    expect(container.querySelector('.recharts-tooltip-wrapper > div')?.children).toHaveLength(1);
  });

  it('lists the labels of long-form points as those of the series form', () => {
    const points = REPOS.series![0].points.map((point) => ({ ...point, series: 'Repos' }));
    render(<CartesianChart payload={{ render: RENDER, data: { points } }} label="Long form" />);
    expect(cells(alternative('Long form'))).toEqual([
      ['Series', 'Label', 'x', 'y', 'Contributors'],
      ['Repos', 'web', 'Nov 1, 2026', '10', '400'],
      ['Repos', 'api', 'Nov 2, 2026', '20', '100'],
      ['Repos', '', 'Nov 3, 2026', '15', '25'],
    ]);
  });

  it('lists the label of a scatter series over categories as <series>: Label', () => {
    const data: CartesianData = {
      series: [
        { name: 'Load', points: [{ x: 'Mon', y: 4 }, { x: 'Tue', y: 9 }] },
        { name: 'Repos', points: [{ x: 'Mon', y: 5, label: 'web' }, { x: 'Tue', y: 8, label: 'api' }] },
      ],
    };
    render(<CartesianChart payload={{ render: { series: [{ name: 'Load', type: 'bar' }, { name: 'Repos', type: 'scatter' }] }, data }} label="Over categories" />);
    expect(cells(alternative('Over categories'))).toEqual([
      ['x', 'Load', 'Repos', 'Repos: Label'],
      ['Mon', '4', '5', 'web'],
      ['Tue', '9', '8', 'api'],
    ]);
  });

  it('fails its own check for a label on a point of a series that is not a scatter', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Web', y: 1 }, { x: 'Data', y: 2, label: 'web' }] }] };
    expect(checkCartesian({ series: [{ name: 'a', type: 'line' }] }, data)).toBe('cartesian_chart: series 0 point 1 has a label, and only a scatter series takes one');
    // A series without an option draws as bars, so it takes no label either.
    expect(checkCartesian({}, data)).toContain('series 0 point 1 has a label');
    expect(checkCartesian({ series: [{ name: 'a', type: 'scatter' }] }, data)).toBeNull();
    expect(checkCartesian({}, { series: [{ name: 'a', points: [{ x: 'Web', y: 1, label: null }] }] })).toBeNull();
    failsWith({ render: { series: [{ name: 'a', type: 'bar' }] }, data }, 'only a scatter series takes one');
  });
});

describe('cartesian_chart stack totals', () => {
  afterEach(() => vi.restoreAllMocks());

  const RUNS: CartesianData = {
    series: [
      { name: 'passed', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 9 }, { x: 'Wed', y: 7 }] },
      { name: 'failed', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 2 }, { x: 'Wed', y: 0 }] },
      { name: 'cancelled', points: [{ x: 'Mon', y: 2 }, { x: 'Tue', y: null }, { x: 'Wed', y: null }] },
    ],
  };
  const stacked = (extra: Partial<CartesianSeriesOption> = {}): CartesianSeriesOption[] => RUNS.series.map((series) => ({ name: series.name!, type: 'bar', stack_group: 'runs', ...extra }));
  const labelsOf = (container: HTMLElement) =>
    [...container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent).map((text) => ({ text: text.textContent, x: Number(text.getAttribute('x')), y: Number(text.getAttribute('y')) }));
  /** Each category's stack as the box around its drawn segments, in category order. */
  const stacksOf = (container: HTMLElement) => {
    const segments = bars(container).flat().filter((box) => box.width > 0 && box.height > 0);
    const at = new Map<number, typeof segments>();
    for (const box of segments) at.set(Math.round(box.x), [...(at.get(Math.round(box.x)) ?? []), box]);
    return [...at.values()].map((boxes) => ({ left: boxes[0].x, right: boxes[0].x + boxes[0].width, top: Math.min(...boxes.map((box) => box.y)), bottom: Math.max(...boxes.map((box) => box.y + box.height)) }));
  };

  it('writes one label per stack with stack_labels total, the sum of its segments, over the top of the stack, also where its last segment is 0 or null', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'always', stack_labels: 'total' }, data: RUNS }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    expect(labels.map((label) => label.text)).toEqual(['17', '11', '7']);
    stacksOf(container).forEach((stack, index) => {
      expect(labels[index].x, `centred on stack ${index}`).toBeGreaterThan(stack.left);
      expect(labels[index].x, `centred on stack ${index}`).toBeLessThan(stack.right);
      expect(labels[index].y, `over stack ${index}`).toBeLessThanOrEqual(stack.top);
    });
  });

  // The options of a two-bar stack, whichever way its bars point.
  const pairStacked = (): CartesianSeriesOption[] => [
    { name: 'a', type: 'bar', stack_group: 'runs' },
    { name: 'b', type: 'bar', stack_group: 'runs' },
  ];

  it('writes the total at the drawn end of a stack whose last bar points the other way', () => {
    // a draws 0 to 5 and b runs from 5 down to 2: the stack's drawn end is 5, and the total stands there, not at b's
    // own end of 2, inside a's bar.
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 5 }] }, { name: 'b', points: [{ x: 'Mon', y: -3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data }} />);
    const [label] = labelsOf(container);
    expect(label.text).toBe('2');
    const stack = stacksOf(container)[0];
    expect(label.x, 'centred on the stack').toBeGreaterThan(stack.left);
    expect(label.x, 'centred on the stack').toBeLessThan(stack.right);
    expect(label.y, `at the drawn end of the stack (${stack.top})`).toBeLessThanOrEqual(stack.top);
  });

  it('writes the total right of the drawn end of such a stack on a horizontal chart', () => {
    const data: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 5 }] }, { name: 'b', points: [{ x: 'Mon', y: -3 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data }} />);
    const [label] = labelsOf(container);
    expect(label.text).toBe('2');
    // A horizontal stack is one box per bar segment, so its right edge is the largest over every segment, as in the
    // test of the stacks below: the first segment's own right edge is not the stack's drawn end.
    const ends = [...container.querySelectorAll('.recharts-bar-rectangle')].map((rect) => rectOf(rect.querySelector('.recharts-rectangle') ?? rect)).filter((box) => box.width > 0);
    const right = Math.max(...ends.map((box) => box.x + box.width));
    expect(label.x, `at the drawn end of the stack (${right})`).toBeGreaterThanOrEqual(right);
  });

  it('keeps the total at the drawn end when the stack ends in the direction of its sum', () => {
    // a draws -3 to 0 and b runs up to 2: the drawn end is 2, b's own end. a draws 0 to 5 and b runs down to -3: the
    // drawn end is -3, b's own end.
    const rising: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: -3 }] }, { name: 'b', points: [{ x: 'Mon', y: 5 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data: rising }} />);
    const [up] = labelsOf(container);
    expect(up.text).toBe('2');
    expect(up.y, `at the drawn end of the stack (${stacksOf(container)[0].top})`).toBeLessThanOrEqual(stacksOf(container)[0].top);
    cleanup();
    const falling: CartesianData = { series: [{ name: 'a', points: [{ x: 'Mon', y: 5 }] }, { name: 'b', points: [{ x: 'Mon', y: -8 }] }] };
    const { container: down } = render(<CartesianChart payload={{ render: { series: pairStacked(), value_labels: 'always', stack_labels: 'total' }, data: falling }} />);
    const [below] = labelsOf(down);
    expect(below.text).toBe('-3');
    expect(below.y, `at the drawn end of the stack (${stacksOf(down)[0].bottom})`).toBeGreaterThanOrEqual(stacksOf(down)[0].bottom);
  });

  it('writes the totals right of the stacks on a horizontal chart', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: stacked(), value_labels: 'always', stack_labels: 'total' }, data: RUNS }} />);
    const labels = labelsOf(container).sort((a, b) => a.y - b.y);
    expect(labels.map((label) => label.text)).toEqual(['17', '11', '7']);
    const ends = [...container.querySelectorAll('.recharts-bar-rectangle')].map((rect) => rectOf(rect.querySelector('.recharts-rectangle') ?? rect)).filter((box) => box.width > 0);
    const right = Math.max(...ends.map((box) => box.x + box.width));
    expect(labels[0].x).toBeGreaterThanOrEqual(right);
  });

  it('writes the delivered total of a percent stack, and the value of each bar outside any stack', () => {
    const data: CartesianData = {
      series: [...RUNS.series, { name: 'Target', points: [{ x: 'Mon', y: 20 }, { x: 'Tue', y: 20 }, { x: 'Wed', y: 20 }] }, { name: 'Budget', points: [{ x: 'Mon', y: 25 }, { x: 'Tue', y: 25 }, { x: 'Wed', y: 25 }] }],
    };
    const series = [...stacked(), { name: 'Target', type: 'bar' as const }, { name: 'Budget', type: 'bar' as const }];
    const { container: percent } = render(<CartesianChart payload={{ render: { series: stacked(), stack_mode: 'percent', value_labels: 'always', stack_labels: 'total' }, data: RUNS }} />);
    expect(labelsOf(percent).map((label) => label.text).sort()).toEqual(['11', '17', '7']);
    cleanup();
    const { container } = render(<CartesianChart payload={{ render: { series, value_labels: 'always', stack_labels: 'total' }, data }} />);
    expect(labelsOf(container).map((label) => label.text).sort()).toEqual(['11', '17', '20', '20', '20', '25', '25', '25', '7']);
  });

  it('formats a total by the value_format, as the segments are', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'always', stack_labels: 'total' }, data: RUNS, value_format: { value_type: 'duration', unit: 'h' } }} />);
    expect(labelsOf(container).map((label) => label.text).sort()).toEqual(['11 hr', '17 hr', '7 hr']);
  });

  it.each<[string, CartesianRender['stack_labels']]>([
    ['no stack_labels', undefined],
    ['stack_labels segments', 'segments'],
  ])('writes each segment its own value with %s, as before', (_case, stack_labels) => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'always', ...(stack_labels ? { stack_labels } : {}) }, data: RUNS }} />);
    expect(labelsOf(container).map((label) => label.text).sort()).toEqual(['12', '2', '2', '3', '7', '9']);
  });

  it('writes no total under value_labels never', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: stacked(), value_labels: 'never', stack_labels: 'total' }, data: RUNS }} />);
    expect(labelsOf(container)).toEqual([]);
  });

  // About the width of one character of a value label, at the micro text size.
  const CHARACTER = 6;
  /** The labels in order along the axis, each failing the test if it touches the next one. */
  const expectApart = (labels: ReturnType<typeof labelsOf>) =>
    labels.slice(1).forEach((label, index) => {
      const room = ((labels[index].text?.length ?? 0) + (label.text?.length ?? 0)) * (CHARACTER / 2);
      expect(label.x - labels[index].x, `labels ${index} and ${index + 1} touch`).toBeGreaterThan(room);
    });

  it.each<[string, CartesianRender['value_labels']]>([
    ['always', 'always'],
    ['auto', 'auto'],
  ])('thins the totals of 45 narrow stacks under %s to every 2nd, 3rd... stack, so no two labels touch', (_case, value_labels) => {
    const days = Array.from({ length: 45 }, (_, index) => `d${index}`);
    const data: CartesianData = {
      series: [
        { name: 'passed', points: days.map((x, index) => ({ x, y: 1000 + index * 20 })) },
        { name: 'failed', points: days.map((x) => ({ x, y: 800 })) },
      ],
    };
    const series = data.series.map((one) => ({ name: one.name!, type: 'bar' as const, stack_group: 'runs' }));
    const { container } = render(<CartesianChart payload={{ render: { series, value_labels, stack_labels: 'total', max_bar_width: 40 }, data }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    if (value_labels === 'auto') {
      // A stack this narrow is too thin for a value under auto, as before.
      expect(labels).toEqual([]);
      return;
    }
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(45);
    // The first stack keeps its label, as the first tick does, and the labels stand at one regular step.
    expect(labels[0].text).toBe('1,800');
    const steps = labels.slice(1).map((label, index) => label.x - labels[index].x);
    for (const step of steps) expect(step).toBeCloseTo(steps[0], 0);
    expectApart(labels);
  });

  it('thins the values over bars side by side whose values do not fit their bars, so no two touch', () => {
    const days = Array.from({ length: 12 }, (_, index) => `d${index}`);
    const data: CartesianData = {
      series: [
        { name: 'web', points: days.map((x) => ({ x, y: 12_345_678 })) },
        { name: 'api', points: days.map((x) => ({ x, y: 23_456_789 })) },
      ],
    };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'web', type: 'bar' }, { name: 'api', type: 'bar' }], value_labels: 'always' }, data }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(days.length * 2);
    expect(labels[0].text).toBe('12,345,678');
    expectApart(labels);
  });

  it('writes every value over bars side by side whose values fit their bars', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Target', type: 'bar' }, { name: 'Budget', type: 'bar' }], value_labels: 'always' }, data: { series: [{ name: 'Target', points: [{ x: 'Mon', y: 20 }, { x: 'Tue', y: 21 }] }, { name: 'Budget', points: [{ x: 'Mon', y: 25 }, { x: 'Tue', y: 26 }] }] } }} />);
    expect(labelsOf(container).sort((a, b) => a.x - b.x).map((label) => label.text)).toEqual(['20', '25', '21', '26']);
  });
});

describe('cartesian_chart max_bar_width', () => {
  afterEach(() => vi.restoreAllMocks());

  const AUTHORS: CartesianData = { series: [{ name: 'Merged', points: [{ x: 'Avery', y: 176 }, { x: 'Devon', y: 104 }, { x: 'Gray', y: 76 }, { x: 'Jordan', y: 58 }] }] };
  const BAR = [{ name: 'Merged', type: 'bar' as const }];
  const widths = (container: HTMLElement, side: 'width' | 'height') => bars(container).flat().map((box) => box[side]);

  it.each<[string, CartesianRender, 'width' | 'height']>([
    ['vertical', {}, 'width'],
    ['horizontal', { orientation: 'horizontal' }, 'height'],
  ])('keeps each bar of a %s chart at most max_bar_width thick, centred in its band', (_case, chart, side) => {
    const { container } = render(<CartesianChart payload={{ render: { ...chart, series: BAR, max_bar_width: 24 }, data: AUTHORS }} />);
    const sizes = widths(container, side);
    expect(sizes).toHaveLength(4);
    for (const size of sizes) expect(size).toBeLessThanOrEqual(24);
    for (const size of sizes) expect(size).toBeGreaterThan(20);
    const boxes = bars(container).flat();
    const centres = boxes.map((box) => (side === 'width' ? box.x + box.width / 2 : box.y + box.height / 2));
    const band = (centres[3] - centres[0]) / 3;
    centres.forEach((centre, index) => expect(Math.abs(centre - (centres[0] + index * band)), `bar ${index} centred`).toBeLessThan(1));
  });

  it('keeps the bars of a group side by side at the largest width, and draws wider bars without max_bar_width, as before', () => {
    const two: CartesianData = { series: [AUTHORS.series[0], { name: 'Reviewed', points: AUTHORS.series[0].points.map((point) => ({ ...point, y: (point.y ?? 0) / 2 })) }] };
    const { container, unmount } = render(<CartesianChart payload={{ render: { series: [...BAR, { name: 'Reviewed', type: 'bar' }], max_bar_width: 16 }, data: two }} />);
    expect(widths(container, 'width')).toHaveLength(8);
    for (const size of widths(container, 'width')) expect(size).toBeLessThanOrEqual(16);
    unmount();
    const { container: free } = render(<CartesianChart payload={{ render: { series: BAR }, data: AUTHORS }} />);
    for (const size of widths(free, 'width')) expect(size).toBeGreaterThan(80);
  });

  it('judges value_labels auto by the drawn width: no value on bars capped below the room a value needs', () => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { series: BAR, value_labels: 'auto', max_bar_width: 20 }, data: AUTHORS }} />);
    expect(container.querySelectorAll('text.valueLabel')).toHaveLength(0);
    unmount();
    const { container: wide } = render(<CartesianChart payload={{ render: { series: BAR, value_labels: 'auto', max_bar_width: 40 }, data: AUTHORS }} />);
    expect([...wide.querySelectorAll('text.valueLabel')].map((text) => text.textContent)).toEqual(['176', '104', '76', '58']);
  });
});

describe('cartesian_chart value x axis', () => {
  afterEach(() => vi.restoreAllMocks());

  const xTicksOf = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
  const SIZES: CartesianData = { series: [{ name: 'Review', points: [20, 140, 270, 410, 520, 690, 770, 893].map((x, index) => ({ x, y: index + 1 })) }] };
  const SCATTER: CartesianRender = { x_axis: { type: 'value', label: 'Lines changed' }, series: [{ name: 'Review', type: 'scatter' }] };

  // Plain numbers without a value format, as the schema says; compact notation repeated nothing here but rounded
  // every tick of a wide axis (years 2020 to 2026 all read 2K).
  it('ticks a scatter x axis at round values around its data, as plain numbers', () => {
    const { container } = render(<CartesianChart payload={{ render: SCATTER, data: SIZES }} />);
    expect(xTicksOf(container)).toEqual(['0', '250', '500', '750', '1,000']);
  });

  it.each<[string, CartesianRender['x_axis'], number[], string[], string]>([
    ['a percent', { type: 'value', label: 'Coverage', value_format: { value_type: 'percent' } }, [0.05, 0.21, 0.38, 0.62], ['0%', '20%', '40%', '60%', '80%'], '21%'],
    ['a duration', { type: 'value', label: 'Wait', value_format: { value_type: 'duration', unit: 'h' } }, [2, 9, 17, 31], ['0 hr', '8 hr', '16 hr', '24 hr', '32 hr'], '9 hr'],
  ])('writes %s x by x_axis.value_format in the ticks, the tooltip, the data view and the text alternative', async (_case, x_axis, xs, ticks, second) => {
    const user = userEvent.setup();
    const data: CartesianData = { series: [{ name: 'Review', points: xs.map((x, index) => ({ x, y: index + 1 })) }] };
    const { container } = render(<CartesianChart payload={{ render: { ...SCATTER, x_axis, drill_down: true }, data }} label="Spread" />);
    expect(xTicksOf(container)).toEqual(ticks);
    const rows = within(alternative('Spread')).getAllByRole('row', { hidden: true });
    expect(within(rows[2]).getAllByRole('cell', { hidden: true })[1].textContent).toBe(second);
    fireEvent.mouseEnter(container.querySelectorAll('.recharts-scatter-symbol')[1]);
    fireEvent.mouseMove(container.querySelectorAll('.recharts-scatter-symbol')[1]);
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent).toContain(`${x_axis?.label}${second}`));
    await user.click(screen.getByRole('button', { name: 'Show data' }));
    const region = await screen.findByRole('region', { name: 'Data of Spread' });
    expect(within(region).getAllByRole('row').map((row) => row.textContent)).toEqual(expect.arrayContaining([`Review${second}2`]));
  });

  it('writes the x of a line on a value axis by x_axis.value_format too', () => {
    const data: CartesianData = { series: [{ name: 'Load', points: [{ x: 0.1, y: 3 }, { x: 0.5, y: 7 }, { x: 0.9, y: 4 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', value_format: { value_type: 'percent' } }, series: [{ name: 'Load', type: 'line' }] }, data }} label="Load" />);
    expect(xTicksOf(container).every((tick) => tick?.endsWith('%'))).toBe(true);
    expect(within(alternative('Load')).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.textContent)).toEqual(['10%3', '50%7', '90%4']);
  });

  it.each<[string, CartesianData, CartesianRender]>([
    ['a category', { series: [{ name: 'Runs', points: [{ x: 2024, y: 3 }, { x: 2025, y: 5 }] }] }, { x_axis: { type: 'category' }, series: [{ name: 'Runs', type: 'bar' }] }],
    ['a time', { series: [{ name: 'Runs', points: [{ x: '2026-10-01', y: 3 }, { x: '2026-10-09', y: 5 }] }] }, { x_axis: { type: 'time' }, series: [{ name: 'Runs', type: 'scatter' }] }],
  ])('leaves the x of %s axis as before with x_axis.value_format, in the ticks and the text alternative', (_case, data, chart) => {
    const xsOf = (label: string) => within(alternative(label)).getAllByRole('row', { hidden: true }).map((row) => within(row).queryAllByRole('cell', { hidden: true })[0]?.textContent);
    const { container, unmount } = render(<CartesianChart payload={{ render: chart, data }} label="Plain" />);
    const before = { ticks: xTicksOf(container), xs: xsOf('Plain') };
    unmount();
    const { container: formatted } = render(<CartesianChart payload={{ render: { ...chart, x_axis: { ...chart.x_axis, value_format: { value_type: 'percent' } } }, data }} label="Formatted" />);
    expect({ ticks: xTicksOf(formatted), xs: xsOf('Formatted') }).toEqual(before);
  });
});

describe('cartesian_chart series tones', () => {
  afterEach(cleanup);
  /** The colour the chart gives a series key, which its bars, lines, points, legend mark and tooltip mark read. */
  const colourOf = (container: HTMLElement, key: string) => new RegExp(`--color-${key}: ([^;]+);`).exec([...container.querySelectorAll('style')].map((element) => element.textContent).join(''))?.[1];

  it('draws a toned series in its tone colour, and each other series keeps the palette colour of its position', () => {
    const { container } = render(<CartesianChart payload={{ render: { series_tones: { Closed: 'danger' } }, data: TEAMS }} label="Tickets" />);
    expect([colourOf(container, 's0'), colourOf(container, 's1')]).toEqual([seriesColor(0), 'var(--danger)']);
  });

  it('gives each of the five tones its kit colour, to a listed and to an unlisted series', () => {
    const tones = ['neutral', 'success', 'warning', 'danger', 'info'] as const;
    const data: CartesianData = { series: tones.map((tone) => ({ name: tone, points: [{ x: 'Web', y: 1 }] })) };
    const series: CartesianSeriesOption[] = [{ name: 'neutral', type: 'line' }];
    const { container } = render(<CartesianChart payload={{ render: { series, series_tones: Object.fromEntries(tones.map((tone) => [tone, tone])) }, data }} label="Tones" />);
    expect(tones.map((_, index) => colourOf(container, `s${index}`))).toEqual(['var(--muted-foreground)', 'var(--success)', 'var(--warning)', 'var(--danger)', 'var(--info)']);
  });

  it('draws a series of series_colors in its own colour, before its tone, and each other series keeps its tone or palette colour', () => {
    const data: CartesianData = { series: ['Claude', 'Copilot', 'Other'].map((name) => ({ name, points: [{ x: 'Web', y: 1 }] })) };
    const render_ = { series_colors: { Claude: '#D97757', toString: '#000000' }, series_tones: { Claude: 'danger', Copilot: 'info' } } as const;
    const { container } = render(<CartesianChart payload={{ render: render_, data }} label="Tools" />);
    expect([0, 1, 2].map((index) => colourOf(container, `s${index}`))).toEqual(['#D97757', 'var(--info)', seriesColor(2)]);
  });

  it('keeps the tone or palette colour of a series whose series_colors entry is no #RRGGBB colour', () => {
    const data: CartesianData = { series: ['Claude', 'Copilot'].map((name) => ({ name, points: [{ x: 'Web', y: 1 }] })) };
    const render_ = { series_colors: { Claude: 'red; } body { display: none', Copilot: '#12345' }, series_tones: { Claude: 'danger' } } as const;
    const { container } = render(<CartesianChart payload={{ render: render_, data }} label="Tools" />);
    expect([0, 1].map((index) => colourOf(container, `s${index}`))).toEqual(['var(--danger)', seriesColor(1)]);
  });

  it('keeps the palette colour of a series named like an object property, and of an unnamed series', () => {
    const data: CartesianData = { series: ['toString', 'constructor', null].map((name) => ({ name, points: [{ x: 'Web', y: 1 }] })) };
    const { container } = render(<CartesianChart payload={{ render: { series_tones: { other: 'danger' } }, data }} label="Names" />);
    expect([0, 1, 2].map((index) => colourOf(container, `s${index}`))).toEqual([seriesColor(0), seriesColor(1), seriesColor(2)]);
  });
});

describe('cartesian_chart point_labels of lines and areas', () => {
  afterEach(() => vi.restoreAllMocks());

  // About the width of one character of a value label, at the micro text size.
  const CHARACTER = 6;
  const labelsOf = (container: HTMLElement) =>
    [...container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent).map((text) => ({ text: text.textContent ?? '', x: Number(text.getAttribute('x')), anchor: text.getAttribute('text-anchor') }));
  // The left and right ends of a label as its anchor places it.
  const endsOf = ({ text, x, anchor }: ReturnType<typeof labelsOf>[number]) => {
    const width = text.length * CHARACTER;
    return anchor === 'start' ? [x, x + width] : anchor === 'end' ? [x - width, x] : [x - width / 2, x + width / 2];
  };
  const days = Array.from({ length: 30 }, (_, index) => `d${index}`);
  const line = (type: 'line' | 'area', point_labels?: CartesianRender['point_labels']) =>
    render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type }], ...(point_labels ? { point_labels } : {}) }, data: { series: [{ name: 'deploys', points: days.map((x, index) => ({ x, y: 1000 + index })) }] } }} />);

  it.each<'line' | 'area'>(['line', 'area'])('writes no point label on a %s without point_labels, as before', (type) => {
    expect(labelsOf(line(type).container)).toEqual([]);
    cleanup();
    expect(labelsOf(line(type, 'never').container)).toEqual([]);
  });

  it.each<'line' | 'area'>(['line', 'area'])('writes the values of a %s over its points at a regular step, from the first, so no two labels touch', (type) => {
    const labels = labelsOf(line(type, 'always').container).sort((a, b) => a.x - b.x);
    expect(labels.length).toBeGreaterThan(1);
    expect(labels.length).toBeLessThan(30);
    expect(labels[0].text).toBe('1,000');
    const offsets = labels.map((label) => Number(label.text.replace(',', '')) - 1000);
    const step = offsets[1] - offsets[0];
    expect(offsets).toEqual(offsets.map((_, index) => index * step));
    for (const [index, label] of labels.slice(1).entries()) {
      expect(endsOf(label)[0], `labels ${index} and ${index + 1} touch`).toBeGreaterThan(endsOf(labels[index])[1]);
    }
  });

  it('keeps a label at the edge of the plot inside the chart', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'deploys', type: 'line' }], point_labels: 'always' }, data: { series: [{ name: 'deploys', points: [{ x: 'Mon', y: 1_234_567 }, { x: 'Tue', y: 2_345_678 }, { x: 'Wed', y: 3_456_789 }] }] } }} />);
    const labels = labelsOf(container).sort((a, b) => a.x - b.x);
    expect(labels.map((label) => label.text)).toEqual(['1,234,567', '2,345,678', '3,456,789']);
    const surface = container.querySelector('.recharts-surface')!;
    expect(endsOf(labels[0])[0]).toBeGreaterThanOrEqual(0);
    expect(endsOf(labels[2])[1]).toBeLessThanOrEqual(Number(surface.getAttribute('width')));
  });

  it('writes the total of a stacked area over the top of its stack, and no value of the areas under it', () => {
    const data: CartesianData = {
      series: [
        { name: 'web', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 9 }, { x: 'Wed', y: 7 }] },
        { name: 'api', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: null }, { x: 'Wed', y: 1 }] },
      ],
    };
    const series = data.series.map((one) => ({ name: one.name!, type: 'area' as const, stack_group: 'all' }));
    const { container } = render(<CartesianChart payload={{ render: { series, point_labels: 'always' }, data }} />);
    expect(labelsOf(container).sort((a, b) => a.x - b.x).map((label) => label.text)).toEqual(['15', '9', '8']);
  });

  it('writes the labels of a line by its series option in place of the chart point_labels', () => {
    const data: CartesianData = {
      series: [
        { name: 'this', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 9 }, { x: 'Wed', y: 7 }] },
        { name: 'before', points: [{ x: 'Mon', y: 30 }, { x: 'Tue', y: 31 }, { x: 'Wed', y: 32 }] },
      ],
    };
    const texts = (chart?: CartesianRender['point_labels'], before?: CartesianRender['point_labels']) => {
      const series = [{ name: 'this', type: 'line' as const }, { name: 'before', type: 'line' as const, ...(before ? { point_labels: before } : {}) }];
      const { container } = render(<CartesianChart payload={{ render: { series, ...(chart ? { point_labels: chart } : {}) }, data }} />);
      const written = labelsOf(container).map((label) => label.text).sort();
      cleanup();
      return written;
    };
    expect(texts('always', 'never')).toEqual(['12', '7', '9']);
    expect(texts(undefined, 'always')).toEqual(['30', '31', '32']);
    expect(texts('always')).toEqual(['12', '30', '31', '32', '7', '9']);
  });

  it('keeps a stacked area on the chart point_labels whatever its series option says', () => {
    const data: CartesianData = {
      series: [
        { name: 'web', points: [{ x: 'Mon', y: 12 }, { x: 'Tue', y: 9 }] },
        { name: 'api', points: [{ x: 'Mon', y: 3 }, { x: 'Tue', y: 1 }] },
      ],
    };
    const series = data.series.map((one) => ({ name: one.name!, type: 'area' as const, stack_group: 'all', point_labels: 'always' as const }));
    const { container } = render(<CartesianChart payload={{ render: { series }, data }} />);
    expect(labelsOf(container)).toEqual([]);
  });

  // The point labels of a chart, each with its baseline; a value from 0 to `top` stands at its share of the plot's height.
  const placed = (container: HTMLElement, top: number) => {
    const plot = plotOf(container);
    const label = (text: string) => {
      const found = labelsOf(container).find((one) => one.text === text)!;
      const y = Number([...container.querySelectorAll('text.valueLabel')].find((one) => one.textContent === text)!.getAttribute('y'));
      return { ...found, y, ends: endsOf(found) };
    };
    return { plot, label, yOf: (value: number) => plot.bottom - (value / top) * (plot.bottom - plot.top) };
  };
  // One value per day, on a category axis or on a time axis.
  const daily = (values: number[], time = false) => values.map((y, index) => ({ x: time ? `2026-03-0${index + 1}` : `d${index}`, y }));
  const sides = (type: 'line' | 'area', values: number[], top: number, time = false) =>
    placed(render(<CartesianChart payload={{ render: { series: [{ name: 'load', type }], point_labels: 'always', ...(time ? { x_axis: { type: 'time' } } : {}) }, data: { series: [{ name: 'load', points: daily(values, time) }] } }} />).container, top);
  // The text of a label stands about this far above its baseline.
  const ASCENT = 10;

  it.each([
    ['a line', 'line', false],
    ['an area', 'area', false],
    ['a line on a time axis', 'line', true],
  ] as const)('writes the value of a peak of %s above its point and the value of a trough below it', (_, type, time) => {
    // 0 to 100 gives an axis of exactly 0 to 100. The 100 and the 90 are peaks; the 40, 20 and 30 are each lower than their neighbours.
    const { label, yOf } = sides(type, [40, 100, 20, 90, 30], 100, time);
    for (const value of [100, 90]) expect(label(String(value)).y, `${value} is a peak`).toBeLessThan(yOf(value));
    for (const value of [40, 20, 30]) expect(label(String(value)).y - ASCENT, `${value} is a trough`).toBeGreaterThan(yOf(value));
  });

  it('writes the total of a stacked area above a peak of its stack and below a trough of it', () => {
    // The top of the stack runs 40, 100, 20, 90, 30. The upper area alone peaks at the 20, where the stack has a trough.
    const data: CartesianData = { series: [{ name: 'api', points: daily([35, 90, 5, 80, 25]) }, { name: 'web', points: daily([5, 10, 15, 10, 5]) }] };
    const series = data.series.map((one) => ({ name: one.name!, type: 'area' as const, stack_group: 'all' }));
    const { label, yOf } = placed(render(<CartesianChart payload={{ render: { series, point_labels: 'always' }, data }} />).container, 100);
    for (const value of [100, 90]) expect(label(String(value)).y, `${value} is a peak`).toBeLessThan(yOf(value));
    for (const value of [40, 20, 30]) expect(label(String(value)).y - ASCENT, `${value} is a trough`).toBeGreaterThan(yOf(value));
  });

  it('lifts the value of a rising point clear of its line over the whole width of the label', () => {
    // A straight line from 0 to 10,000 on an axis of 0 to 10,000: every point between the ends rises, highest under the label's right end.
    const { plot, label, yOf } = sides('line', [0, 2500, 5000, 7500, 10_000], 10_000);
    const pitch = label('5,000').x - label('2,500').x;
    const climb = (plot.bottom - plot.top) / 4 / pitch;
    for (const [text, value] of [['2,500', 2500], ['5,000', 5000], ['7,500', 7500]] as const) {
      const { x, y, ends } = label(text);
      expect(y, `${text} is clear of its line`).toBeLessThanOrEqual(yOf(value) - (ends[1] - x) * climb);
    }
  });

  it('keeps the value of a trough on the bottom of the plot inside it, above the point and clear of its line', () => {
    const { plot, label, yOf } = sides('line', [100, 0, 90], 100);
    const zero = label('0');
    const climb = (plot.bottom - plot.top) / (zero.x - label('100').x);
    expect(zero.y).toBeLessThan(plot.bottom);
    expect(zero.y).toBeLessThanOrEqual(yOf(0) - (zero.x - zero.ends[0]) * climb);
  });

  it('keeps a value within one label height of its point where its line climbs too steeply under the label to clear', () => {
    // Every second day is 0, on the bottom of the plot, between days of 100: a label there cannot go below its point,
    // and its line climbs most of the plot's height under it.
    const values = Array.from({ length: 30 }, (_, index) => (index % 2 === 0 ? 0 : 100));
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'load', type: 'line' }], point_labels: 'always' }, data: { series: [{ name: 'load', points: daily(values) }] } }} />);
    const { yOf } = placed(container, 100);
    const baselines = [...container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent === '0').map((text) => Number(text.getAttribute('y')));
    expect(baselines.length).toBeGreaterThan(1);
    // The label's 4px offset and one 12px label height.
    for (const baseline of baselines) expect(yOf(0) - baseline).toBeLessThanOrEqual(16);
  });

  it('draws each point label over a halo in the card colour, so a line that crosses it stops at the text', () => {
    const texts = [...line('line', 'always').container.querySelectorAll('text.valueLabel')].filter((text) => text.textContent);
    expect(texts.length).toBeGreaterThan(1);
    for (const text of texts) {
      expect(text.getAttribute('paint-order')).toBe('stroke');
      expect(text.getAttribute('stroke')).toBe('var(--card)');
    }
  });
});

describe('cartesian_chart label_decimals', () => {
  const SHARES: CartesianData = { series: [{ name: 'share', points: [{ x: 'Mon', y: 0.04 }, { x: 'Tue', y: -1.25 }, { x: 'Wed', y: 12.345 }] }] };
  const labelsOf = (container: HTMLElement) => [...container.querySelectorAll('text.valueLabel')].map((text) => text.textContent).filter(Boolean);

  it('rounds the label of a plain number and keeps the delivered value in the bar and the text alternative', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'share', type: 'bar' }], value_labels: 'always', label_decimals: 1 }, data: SHARES }} label="Shares" />);
    expect(labelsOf(container)).toEqual(['0', '-1.3', '12.3']);
    expect(bars(container)[0][0].height).toBeGreaterThan(0);
    const rows = within(alternative('Shares')).getAllByRole('row', { hidden: true }).map((row) => row.textContent).join(' ');
    expect(rows).toContain('0.04');
    expect(rows).toContain('12.345');
  });

  it('rounds the point labels of a line', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'share', type: 'line' }], point_labels: 'always', label_decimals: 1 }, data: SHARES }} />);
    expect(labelsOf(container)).toEqual(['0', '-1.3', '12.3']);
  });

  it('writes every label as before without label_decimals, and leaves a value_format with its own decimals alone', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'share', type: 'bar' }], value_labels: 'always' }, data: SHARES }} />);
    expect(labelsOf(container)).toEqual(['0.04', '-1.25', '12.345']);
    cleanup();
    const formatted = render(
      <CartesianChart payload={{ render: { series: [{ name: 'share', type: 'bar' }], value_labels: 'always', label_decimals: 0 }, value_format: { value_type: 'number', decimals: 2 }, data: SHARES }} />,
    );
    expect(labelsOf(formatted.container)).toEqual(['0.04', '-1.25', '12.35']);
  });

  it('rounds the value of an extreme mark, and keeps the tick labels of the value axis as before', () => {
    const series: CartesianSeriesOption[] = [{ name: 'share', type: 'line', mark_extremes: 'both' }];
    const ticksOf = (container: HTMLElement) => [...container.querySelectorAll('.recharts-yAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent);
    const plain = render(<CartesianChart payload={{ render: { series }, data: SHARES }} />);
    const ticks = ticksOf(plain.container);
    cleanup();
    const { container } = render(<CartesianChart payload={{ render: { series, label_decimals: 1 }, data: SHARES }} />);
    expect([...container.querySelectorAll('[data-extreme]')].map((text) => text.textContent).sort()).toEqual(['-1.3', '12.3']);
    expect(ticksOf(container)).toEqual(ticks);
  });
});

describe('cartesian_chart x axis names from the data', () => {
  const SERIES = [
    { name: 'Opened', points: [{ x: 'Jun 29', y: 3, x_label: 'Jun 29 – Jul 5' }, { x: 'Jul 6', y: 5, x_label: 'Jul 6 – 12' }] },
    { name: 'Closed', points: [{ x: 'Jun 29', y: 1 }, { x: 'Jul 6', y: 2 }] },
  ];
  const FORMS = {
    series: (x_axis_label?: string | null): CartesianData => ({ x_axis_label, series: SERIES }),
    long: (x_axis_label?: string | null): CartesianData => ({ x_axis_label, points: SERIES.flatMap(({ name, points }) => points.map((point) => ({ ...point, series: name }))) }),
  };
  const LINES: CartesianRender = { x_axis: { label: 'Date' }, series: [{ name: 'Opened', type: 'line' }, { name: 'Closed', type: 'line' }] };
  const titlesOf = (container: HTMLElement) => [...container.querySelectorAll('svg text')].map((node) => node.textContent);
  const headingsOf = (name: string) => within(alternative(name)).getAllByRole('columnheader', { hidden: true }).map((cell) => cell.textContent);
  const firstCellsOf = (name: string) => within(alternative(name)).getAllByRole('row', { hidden: true }).slice(1).map((row) => row.querySelector('th, td')?.textContent);

  it.each(Object.entries(FORMS))('titles the x axis by the data x_axis_label in place of x_axis.label, in the %s form', (_, form) => {
    const { container } = render(<CartesianChart payload={{ render: LINES, data: form('Week') }} label="Weekly" />);
    expect(titlesOf(container)).toContain('Week');
    expect(titlesOf(container)).not.toContain('Date');
    expect(headingsOf('Weekly')[0]).toBe('Week');
  });

  it.each([null, '', '  '])('keeps x_axis.label under the data x_axis_label %j, and the default x heading without either', (title) => {
    const { container } = render(<CartesianChart payload={{ render: LINES, data: FORMS.series(title) }} label="Dated" />);
    expect(titlesOf(container)).toContain('Date');
    expect(headingsOf('Dated')[0]).toBe('Date');
    cleanup();
    render(<CartesianChart payload={{ render: { series: LINES.series }, data: FORMS.series(title) }} label="Plain" />);
    expect(headingsOf('Plain')[0]).toBe('x');
  });

  it.each(Object.entries(FORMS))('names an x in the tooltip by its x_label, and keeps the x on its tick and in the text alternative, in the %s form', async (_, form) => {
    const { container } = render(<CartesianChart payload={{ render: LINES, data: form() }} label="Weekly" />);
    expect([...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => tick.textContent)).toEqual(['Jun 29', 'Jul 6']);
    expect(firstCellsOf('Weekly')).toEqual(['Jun 29', 'Jul 6']);
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 560, clientY: 100, pageX: 560, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('Jul 6 – 12Opened5Closed2'));
  });

  it('names an x in the tooltip by the x itself where no point at it has an x_label, or only a blank one', async () => {
    const data: CartesianData = { series: [{ name: 'Opened', points: [{ x: 'Jun 29', y: 3 }, { x: 'Jul 6', y: 5, x_label: ' ' }] }] };
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Opened', type: 'line' }] }, data }} />);
    fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: 560, clientY: 100, pageX: 560, pageY: 100 });
    await waitFor(() => expect(container.querySelector('.recharts-tooltip-wrapper')?.textContent?.replace(/\s/g, ' ')).toBe('Jul 6Opened5'));
  });
});
