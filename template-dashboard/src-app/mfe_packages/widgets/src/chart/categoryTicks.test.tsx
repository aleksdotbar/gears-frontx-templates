import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { CartesianData, CartesianRender } from '../types';
import { CartesianChart } from './CartesianChart';
import { MIN_LABEL_CHARS, TICK_CHAR_WIDTH, TICK_TEXT_HEIGHT } from './chrome';

/*
 * The tick labels of a category axis with long names. The tests' charts are 640 by 320 pixels (src-app/test-setup.ts).
 * jsdom lays out no text, so the chart library would measure every label as 0 px wide and skip none: here a text is as
 * wide as the chart's own estimate, TICK_CHAR_WIDTH per character, so `auto` skips the labels that collide, as a
 * browser does.
 */
beforeEach(() => {
  const measure = HTMLElement.prototype.getBoundingClientRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.id !== 'recharts_measurement_span') return measure.call(this);
    const width = (this.textContent ?? '').length * TICK_CHAR_WIDTH;
    return { width, height: TICK_TEXT_HEIGHT, x: 0, y: 0, top: 0, left: 0, right: width, bottom: TICK_TEXT_HEIGHT, toJSON: () => ({}) };
  });
  return () => vi.restoreAllMocks();
});

const WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliett', 'kilo', 'lima'];
// 12 names of 34 to 38 characters that differ from their first character.
const LONG = WORDS.map((word) => `${word}-service-integration-test-suite`);
// 10 names of 80 characters that differ only in their last 2 characters.
const SHARED = Array.from({ length: 10 }, (_, index) => `${'Example shared prefix for a very long category name'.padEnd(72, '.')} item ${String(index + 1).padStart(2, '0')}`);

const dataOf = (names: string[]): CartesianData => ({ series: [{ name: 'Runs', points: names.map((x, index) => ({ x, y: index + 1 })) }] });
const ticksOf = (container: HTMLElement, axis: 'x' | 'y') => [...container.querySelectorAll(`.recharts-${axis}Axis-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent ?? '');
/** The x column of the chart's text alternative. */
const namesOf = (label: string) =>
  within(within(screen.getByRole('figure', { name: label })).getByRole('table', { hidden: true }))
    .getAllByRole('row', { hidden: true })
    .slice(1)
    .map((row) => within(row).getAllByRole('cell', { hidden: true })[0].textContent);
/** The names a tick label can stand for: a whole name, or each name a cut label (its text before the ellipsis) begins. */
const namesTickedBy = (tick: string, names: string[]) => names.filter((name) => name === tick || (tick.endsWith('…') && name.startsWith(tick.slice(0, -1))));

describe('cartesian_chart long category names', () => {
  it('cuts the long names of a vertical bar chart with an ellipsis, so it labels at least half of the bars', () => {
    const { container } = render(<CartesianChart payload={{ render: { series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} label="Runs" />);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThanOrEqual(LONG.length / 2);
    for (const tick of ticks) {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      expect(namesTickedBy(tick, LONG), `should stand for one name: ${tick}`).toHaveLength(1);
    }
    expect(namesOf('Runs')).toEqual(LONG);
  });

  it('cuts the long names of a horizontal bar chart to its category column, a third of the chart wide', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} label="Runs" />);
    const ticks = ticksOf(container, 'y');
    expect(ticks).toHaveLength(LONG.length);
    ticks.forEach((tick, index) => {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      expect(tick.length * TICK_CHAR_WIDTH, `should fit the column: ${tick}`).toBeLessThanOrEqual(640 / 3);
      expect(namesTickedBy(tick, LONG), `should stand for its own name: ${tick}`).toEqual([LONG[index]]);
    });
    expect(namesOf('Runs')).toEqual(LONG);
  });

  // What draws as before: names that fit their room, names of 10 characters or fewer, turned ticks, and value and time axes.
  it.each<[string, CartesianRender, string[]]>([
    ['names that fit their bands', {}, ['alpha-service-test-suite', 'bravo-service-test-suite', 'charlie-service-test-suite']],
    ['names that fit the column of a horizontal chart', { orientation: 'horizontal' }, ['alpha-service-test-suite', 'bravo-service-test-suite']],
  ])('writes %s whole', (_case, chart, names) => {
    const axis = chart.orientation === 'horizontal' ? 'y' : 'x';
    const { container } = render(<CartesianChart payload={{ render: { ...chart, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const ticks = ticksOf(container, axis);
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(names, `should be a whole name: ${tick}`).toContain(tick);
  });

  it.each<[string, CartesianRender['x_axis'], number]>([
    ['-90', { tick_angle: -90 }, 1],
    ['-45', { tick_angle: -45 }, Math.SQRT1_2],
    ['auto', { tick_labels: 'every', tick_angle: 'auto' }, Math.SQRT1_2],
  ])('cuts long names on ticks turned %s, so the x axis takes a third of the chart height at most', (_angle, x_axis, sine) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} label="Runs" />);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      expect(tick.length * TICK_CHAR_WIDTH * sine + 16, `should fit a third of the height: ${tick}`).toBeLessThanOrEqual(320 / 3);
      expect(namesTickedBy(tick, LONG), `should stand for one name: ${tick}`).toHaveLength(1);
    }
    expect(namesOf('Runs')).toEqual(LONG);
  });

  it.each<[string, CartesianRender['x_axis'], number]>([
    ['-90', { tick_angle: -90 }, 1],
    ['-45', { tick_angle: -45 }, Math.SQRT1_2],
    ['auto', { tick_labels: 'every', tick_angle: 'auto' }, Math.SQRT1_2],
  ])('draws the bars of names with a long common beginning on ticks turned %s, the names cut to a third of the chart height', (_angle, x_axis, sine) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(SHARED) }} label="Runs" />);
    expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(SHARED.length);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(tick.length * TICK_CHAR_WIDTH * sine + 16, `should fit a third of the height: ${tick}`).toBeLessThanOrEqual(320 / 3);
    expect(namesOf('Runs')).toEqual(SHARED);
  });

  it('cuts names with a long common beginning to the category column of a horizontal chart, a third of the chart wide', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(SHARED) }} label="Runs" />);
    expect(container.querySelectorAll('.recharts-bar-rectangle')).toHaveLength(SHARED.length);
    const ticks = ticksOf(container, 'y');
    expect(ticks).toHaveLength(SHARED.length);
    for (const tick of ticks) expect(tick.length * TICK_CHAR_WIDTH, `should fit the column: ${tick}`).toBeLessThanOrEqual(640 / 3);
    expect(namesOf('Runs')).toEqual(SHARED);
  });

  it.each<[string, CartesianData]>([
    ['value', { series: [{ name: 'Runs', points: Array.from({ length: 60 }, (_, index) => ({ x: 1_000_000_000 + index * 123_456_789, y: index })) }] }],
    ['time', { series: [{ name: 'Runs', points: Array.from({ length: 60 }, (_, index) => ({ x: `2026-10-01T${String(index % 24).padStart(2, '0')}:${String(index).padStart(2, '0')}:07Z`, y: index })) }] }],
  ])('cuts no tick of a %s axis', (type, data) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: type as 'value' | 'time' }, series: [{ name: 'Runs', type: 'line' }] }, data }} />);
    const ticks = ticksOf(container, 'x');
    expect(ticks.length).toBeGreaterThan(0);
    for (const tick of ticks) expect(tick, `should be whole: ${tick}`).not.toContain('…');
  });
});

describe('cartesian_chart tick_angle auto', () => {
  const anglesOf = (container: HTMLElement) => [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => /rotate\((-?\d+)/.exec(tick.getAttribute('transform') ?? '')?.[1] ?? '0');
  const every: CartesianRender['x_axis'] = { tick_labels: 'every', tick_angle: 'auto' };
  // 32 names of 7 characters: a band of the 640 px chart is narrower than a label turned 45° needs, and as wide as one turned 90° needs.
  const MANY = Array.from({ length: 32 }, (_, index) => `name-${String(index + 1).padStart(2, '0')}`);

  it.each<[string, string[], string]>([
    ['level, when every whole name fits its band', ['alpha-service-test-suite', 'bravo-service-test-suite', 'charlie-service-test-suite'], '0'],
    ['at -45, when a name does not fit its band level', WORDS.map((word) => `${word}-service-test`.slice(0, 16)), '-45'],
    ['at -90, when a band is narrower than a label turned 45° needs', MANY, '-90'],
  ])('labels each bar with its whole name %s', (_case, names, angle) => {
    const { container } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(ticksOf(container, 'x')).toEqual(names);
    expect(new Set(anglesOf(container))).toEqual(new Set([angle]));
  });

  // A band of 51 names is 11.5 px wide: a label needs two bands at 45° and at 90°. A band of 60 names needs three at 45° and two at 90°.
  it.each<[number, string]>([
    [51, '-45'],
    [60, '-90'],
  ])('labels every other one of %i bars that no turn fits, at %s', (count, angle) => {
    const names = Array.from({ length: count }, (_, index) => `name-${String(index + 1).padStart(2, '0')}`);
    const { container } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set([angle]));
    expect(ticksOf(container, 'x')).toEqual(names.filter((_, index) => index % 2 === 0));
  });

  // Once a level label is cut, level can still keep more of it than a turn does: a turned label is capped at a third
  // of the chart's height, about 19 characters at 320 px, so the old rule, which turned as soon as a level label was
  // cut, showed less of every name.
  it.each<[string, number, number]>([
    ['one name of 120 characters', 1, 120],
    ['three names of 60 characters', 3, 60],
    ['four names of 25 characters', 4, 25],
  ])('keeps the ticks level when level keeps more of the label than a turn does: %s', (_case, count, chars) => {
    const names = Array.from({ length: count }, (_, index) => `category-${String(index + 1).padStart(2, '0')}-`.padEnd(chars, 'x'));
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set(['0']));
    const level = ticksOf(container, 'x');
    unmount();
    const turned = render(<CartesianChart payload={{ render: { x_axis: { ...every, tick_angle: -45 }, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    const turnedLabels = ticksOf(turned.container, 'x');
    turned.unmount();
    expect(turnedLabels.length, 'a turned axis draws labels').toBeGreaterThan(0);
    // Each label keeps more than the turned cut keeps of the same names, whatever that cut is at this height.
    const turnedCap = Math.max(...turnedLabels.map((tick) => tick.length));
    for (const tick of level) expect(tick.length, `should keep more than a turned label: ${tick}`).toBeGreaterThan(turnedCap);
  });

  it('turns to -45 when a turn keeps more of the labels than level does, and labels each bar with its cut length', () => {
    // 22 names of 40 characters: level cuts each label to 7 characters on every other band, a -45 label keeps 18
    // characters and its ellipsis on all of them, with the first one's cut length for the room left of it.
    const names = Array.from({ length: 22 }, (_, index) => `integration-test-category-${String(index + 1).padStart(2, '0')}-xxxxxxxxxxx`);
    expect(names.every((name) => name.length === 40)).toBe(true);
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set(['-45']));
    const ticks = ticksOf(container, 'x');
    expect(ticks, 'every bar is labelled').toHaveLength(names.length);
    for (const tick of ticks) {
      expect(tick.endsWith('…'), `should be cut: ${tick}`).toBe(true);
      // The equality with the explicit -45 render below shares this cut path, so a regression that shortens the
      // turned cut passes both renders. The floor holds whatever that equality compares: a label keeps more than
      // the ellipsis alone, and at least the characters the code itself calls the minimum a viewer reads.
      expect(tick.length, `more than the ellipsis alone: ${tick}`).toBeGreaterThan(1);
      expect(tick.slice(0, -1).length, `keeps the minimum a viewer reads: ${tick}`).toBeGreaterThanOrEqual(MIN_LABEL_CHARS);
    }
    unmount();
    // The labels the auto turn draws are the ones an explicit -45 with the same tick_labels draws for these names.
    const turned = render(<CartesianChart payload={{ render: { x_axis: { ...every, tick_angle: -45 }, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(ticksOf(turned.container, 'x')).toEqual(ticks);
    turned.unmount();
  });

  it('labels each bar at -45 when a long first name takes only the room it needs and leaves each band wide enough', () => {
    // 26 bands of about 21.5 px: a label turned 45° needs 21.2 px.
    const names = ['synthetic-suite-01', ...Array.from({ length: 25 }, (_, index) => `name-${String(index + 2).padStart(2, '0')}`)];
    const { container } = render(<CartesianChart payload={{ render: { x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(names) }} />);
    expect(ticksOf(container, 'x')).toEqual(names);
    expect(new Set(anglesOf(container))).toEqual(new Set(['-45']));
  });

  it('writes the categories of a horizontal chart level', () => {
    const { container } = render(<CartesianChart payload={{ render: { orientation: 'horizontal', x_axis: every, series: [{ name: 'Runs', type: 'bar' }] }, data: dataOf(LONG) }} />);
    expect(container.querySelector('.recharts-yAxis-tick-labels [transform*="rotate(-"]')).toBeNull();
  });

  it('keeps the ticks of a value axis level', () => {
    const data: CartesianData = { series: [{ name: 'Runs', points: Array.from({ length: 60 }, (_, index) => ({ x: 1_000_000_000 + index * 123_456_789, y: index })) }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', tick_angle: 'auto' }, series: [{ name: 'Runs', type: 'line' }] }, data }} />);
    expect(new Set(anglesOf(container))).toEqual(new Set(['0']));
  });
});

describe('cartesian_chart room left of a turned first label', () => {
  // 10 names of `chars` characters each.
  const namesOf = (chars: number) => Array.from({ length: 10 }, (_, index) => `team-${String(index + 1).padStart(2, '0')}-`.padEnd(chars, 'x'));
  const drawn = (names: string[], tick_angle: -45 | 0, type: 'bar' | 'line' = 'bar') => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis: { tick_angle }, series: [{ name: 'Runs', type }] }, data: dataOf(names) }} />);
    const first = container.querySelector('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')!;
    const plotLeft = Number(container.querySelector('.recharts-cartesian-grid-horizontal line')?.getAttribute('x1'));
    // A label turned 45° ends at its tick and runs left by its estimated width times cos 45°.
    const labelLeft = Number(first.getAttribute('x')) - (first.textContent ?? '').length * TICK_CHAR_WIDTH * Math.SQRT1_2;
    unmount();
    return { plotLeft, labelLeft };
  };

  it('adds no room when the first label fits within the y axis and half a band', () => {
    // A 14-character label turned 45° runs about 64 px left: past the 44 px y axis, within the y axis and half of a 59 px band.
    const turned = drawn(namesOf(14), -45);
    expect(turned.plotLeft).toBe(drawn(namesOf(14), 0).plotLeft);
    expect(turned.labelLeft).toBeGreaterThanOrEqual(0);
  });

  // A bar chart's first tick stands in the middle of its band, a line chart's on the plot's left edge.
  it.each(['bar', 'line'] as const)('adds only the room that a longer first label of a %s chart needs, so it ends at the left edge of the chart', (type) => {
    const { labelLeft } = drawn(namesOf(19), -45, type);
    expect(labelLeft).toBeGreaterThanOrEqual(0);
    expect(labelLeft).toBeLessThan(2);
  });
});

describe('cartesian_chart labels at the edges of a category axis', () => {
  const MONTHS = ['Aug 1', 'Sep 1', 'Oct 1'];
  // 3 names of 20 characters: wider than twice the 44 px y axis when level.
  const TEAMS = ['Synthetic team alpha', 'Synthetic team bravo', 'Synthetic team gamma'];
  const drawn = (names: string[], type: 'line' | 'area' | 'bar', x_axis: CartesianRender['x_axis']) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type }] }, data: dataOf(names) }} />);
    const chartWidth = Number(container.querySelector('svg.recharts-surface')?.getAttribute('width'));
    const ticks = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')];
    const xOf = (tick: Element) => Number(tick.getAttribute('x'));
    const widthOf = (tick: Element) => (tick.textContent ?? '').length * TICK_CHAR_WIDTH;
    const plotRight = Number(container.querySelector('.recharts-cartesian-grid-horizontal line')?.getAttribute('x2'));
    const edges = { chartWidth, plotRight, first: ticks[0], last: ticks.at(-1)!, xOf, widthOf };
    unmount();
    return edges;
  };

  it.each([
    ['line', MONTHS],
    ['area', MONTHS],
    ['line', TEAMS],
  ] as const)('keeps each level label of a %s chart inside the chart: %j', (type, names) => {
    const { chartWidth, first, last, xOf, widthOf } = drawn([...names], type, undefined);
    // A level label is centred on its tick.
    expect(xOf(first) - widthOf(first) / 2, `should not pass the left edge: ${first.textContent}`).toBeGreaterThanOrEqual(0);
    expect(xOf(last) + widthOf(last) / 2, `should not pass the right edge: ${last.textContent}`).toBeLessThanOrEqual(chartWidth);
  });

  it.each([
    [-45, Math.SQRT1_2],
    [-90, 1],
  ] as const)('keeps room right of the last label of a line chart turned %i, whose line stands right of its tick', (tick_angle, sine) => {
    const { chartWidth, last, xOf } = drawn(MONTHS, 'line', { tick_angle });
    expect(xOf(last) + TICK_TEXT_HEIGHT * sine, `should not pass the right edge: ${last.textContent}`).toBeLessThanOrEqual(chartWidth);
  });

  it('keeps the plot of a line chart as wide when its last category has no label', () => {
    // 60 names of 7 characters: the level axis labels only some categories, and not the 60th.
    const names = Array.from({ length: 60 }, (_, index) => `name-${String(index + 1).padStart(2, '0')}`);
    const unlabelledLast = drawn(names, 'line', undefined);
    expect(unlabelledLast.last.textContent).not.toBe(names.at(-1));
    expect(unlabelledLast.plotRight).toBe(drawn(['A', ...names.slice(1, -1), 'B'], 'line', undefined).plotRight);
    const whole = drawn(names, 'line', { tick_labels: 'every' });
    expect(whole.last.textContent, 'with tick_labels every').not.toBe(names.at(-1));
    expect(whole.plotRight, 'with tick_labels every').toBe(unlabelledLast.plotRight);
  });

  it.each<[string, CartesianRender['x_axis']]>([
    ['auto', undefined],
    ['every', { tick_labels: 'every' }],
  ])('keeps the plot of a bar chart as wide whatever its last label, which stands in the middle of its band (tick_labels %s)', (_mode, x_axis) => {
    const plotRightOf = (names: string[]) => drawn(names, 'bar', x_axis).plotRight;
    expect(plotRightOf(MONTHS)).toBe(plotRightOf(['A', 'B', 'C']));
    expect(plotRightOf(TEAMS)).toBe(plotRightOf(['A', 'B', 'C']));
  });
});

describe('cartesian_chart tick_labels every on a level axis', () => {
  // 37 days, named as a host names a daily category: Sep 1 to Oct 7. At this count the room kept at the plot's edges
  // decides whether a whole label fits.
  const DAYS = Array.from({ length: 37 }, (_, index) => (index < 30 ? `Sep ${index + 1}` : `Oct ${index - 29}`));
  const labelsOf = (names: string[], type: 'line' | 'bar', x_axis: CartesianRender['x_axis']) => {
    const { container, unmount } = render(<CartesianChart payload={{ render: { x_axis, series: [{ name: 'Runs', type }] }, data: dataOf(names) }} />);
    const labels = [...container.querySelectorAll('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value')].map((tick) => {
      const text = tick.textContent ?? '';
      const half = (text.length * TICK_CHAR_WIDTH) / 2;
      return { text, left: Number(tick.getAttribute('x')) - half, right: Number(tick.getAttribute('x')) + half };
    });
    unmount();
    return labels;
  };

  it.each<[string, 'line' | 'bar', string[]]>([
    ['37 days of a line chart', 'line', DAYS],
    ['37 days of a bar chart', 'bar', DAYS],
    ['7 names of 30 characters of a bar chart', 'bar', LONG.slice(0, 7).map((name) => name.slice(0, 30))],
  ])('writes the whole name of every n-th one of %s, no two names touching and none past the chart', (_case, type, names) => {
    const labels = labelsOf(names, type, { tick_labels: 'every' });
    const step = names.indexOf(labels[1]?.text);
    expect(step, 'the names are thinned out').toBeGreaterThan(1);
    expect(labels.map((label) => label.text)).toEqual(names.filter((_, index) => index % step === 0));
    labels.slice(1).forEach((label, index) => expect(label.left, `should keep apart: ${labels[index].text} and ${label.text}`).toBeGreaterThan(labels[index].right));
    expect(labels[0].left, `should not pass the left edge: ${labels[0].text}`).toBeGreaterThanOrEqual(0);
    expect(labels.at(-1)!.right, `should not pass the right edge: ${labels.at(-1)!.text}`).toBeLessThanOrEqual(640);
  });

  it('cuts the names of the same days of a line chart with tick_labels auto', () => {
    expect(labelsOf(DAYS, 'line', undefined).some((label) => label.text.endsWith('…'))).toBe(true);
  });
});

describe('cartesian_chart tick_labels all', () => {
  const NAMES = Array.from({ length: 40 }, (_, index) => `repo-${index + 1}`);
  // Values none of the value axis ticks reads as, so the written values can be counted by their text.
  const RUNS: CartesianData = { series: [{ name: 'Runs', points: NAMES.map((x, index) => ({ x, y: 1000 + index })) }] };
  const valuesOf = (container: HTMLElement) => [...container.querySelectorAll('svg text')].filter((text) => /^1,0\d\d$/.test(text.textContent ?? ''));
  const minHeightOf = (container: HTMLElement) => container.querySelector<HTMLElement>('[role="figure"]')!.style.minBlockSize;

  it('names every category of a horizontal chart and writes every value, in a chart taller than its cell', () => {
    const chart: CartesianRender = { orientation: 'horizontal', value_labels: 'always', series: [{ name: 'Runs', type: 'bar' }] };
    const thinned = render(<CartesianChart payload={{ render: chart, data: RUNS }} />);
    expect(ticksOf(thinned.container, 'y').length, 'without all the 320 px chart thins the names').toBeLessThan(NAMES.length);
    thinned.unmount();

    const { container } = render(<CartesianChart payload={{ render: { ...chart, x_axis: { tick_labels: 'all' } }, data: RUNS }} />);
    expect(ticksOf(container, 'y')).toEqual(NAMES);
    expect(valuesOf(container), 'every bar has its value').toHaveLength(NAMES.length);
    // The chart asks for more height than its 320 px cell, which then scrolls.
    expect(Number.parseFloat(minHeightOf(container))).toBeGreaterThan(320);
  });

  it('labels a vertical chart as without it, and sets no height of its own', () => {
    const chart: CartesianRender = { series: [{ name: 'Runs', type: 'bar' }] };
    const { container } = render(<CartesianChart payload={{ render: { ...chart, x_axis: { tick_labels: 'all' } }, data: RUNS }} />);
    expect(minHeightOf(container)).toBe('');
    const plain = render(<CartesianChart payload={{ render: chart, data: RUNS }} />);
    expect(ticksOf(container, 'x')).toEqual(ticksOf(plain.container, 'x'));
  });
});
