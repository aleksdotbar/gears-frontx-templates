import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';
import type { CartesianData } from '../types';
import { CartesianChart } from './CartesianChart';
import { durationTicks } from './ticks';

const HOURS: ValueFormat = { value_type: 'duration', unit: 'h', compound: true, compound_max: 'h' };
const SECONDS: ValueFormat = { value_type: 'duration', unit: 's', compound: true, compound_max: 'h' };

const ticksOf = (container: HTMLElement, axis: 'x' | 'y') =>
  [...container.querySelectorAll(`.recharts-${axis}Axis-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent ?? '');

describe('the ticks of a duration axis', () => {
  it.each<[string, number, number, ValueFormat, number[]]>([
    ['hours from 0', 0, 4.25, HOURS, [0, 1, 2, 3, 4, 5]],
    ['hours under one', 0, 0.85, HOURS, [0, 0.25, 0.5, 0.75, 1]],
    ['seconds of minutes', 10, 900, SECONDS, [0, 300, 600, 900]],
    ['seconds of days', 0, 983_640, SECONDS, [0, 432_000, 864_000, 1_296_000]],
    ['a span below zero', -90, 30, { value_type: 'duration', unit: 'min' }, [-90, -60, -30, 0, 30]],
  ])('fall on whole steps of the duration: %s', (_name, low, high, format, ticks) => {
    expect(durationTicks(low, high, format)).toEqual(ticks);
  });

  it('are left to the chart for a value that is no duration, or a span of one point', () => {
    expect(durationTicks(0, 10, { value_type: 'number' })).toBeNull();
    expect(durationTicks(0, 10, undefined)).toBeNull();
    expect(durationTicks(3, 3, HOURS)).toBeNull();
  });

  it('stand on the value axis of a duration chart with tick_steps duration, whole hours and minutes, never a step such as 51 minutes', () => {
    const data: CartesianData = { series: [{ name: 'Wait', points: [{ x: 'Mon', y: 0.3 }, { x: 'Tue', y: 4.25 }, { x: 'Wed', y: 2 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'duration' }, series: [{ name: 'Wait', type: 'line' }] }, data, value_format: HOURS }} />);
    expect(ticksOf(container, 'y')).toEqual(['0', '1h', '2h', '3h', '4h', '5h']);
    const across = render(
      <CartesianChart payload={{ render: { orientation: 'horizontal', y_axis: { tick_steps: 'duration' }, series: [{ name: 'Wait', type: 'bar' }] }, data, value_format: HOURS }} />,
    );
    expect(ticksOf(across.container, 'x')).toEqual(['0', '1h', '2h', '3h', '4h', '5h']);
  });

  it('stand on both duration axes of a scatter chart with tick_steps duration', () => {
    const data: CartesianData = { series: [{ name: 'Jobs', points: [{ x: 10, y: 10 }, { x: 900, y: 400 }] }] };
    const { container } = render(
      <CartesianChart
        payload={{
          render: { x_axis: { type: 'value', value_format: SECONDS, tick_steps: 'duration' }, y_axis: { tick_steps: 'duration' }, series: [{ name: 'Jobs', type: 'scatter' }] },
          data,
          value_format: SECONDS,
        }}
      />,
    );
    expect(ticksOf(container, 'x')).toEqual(['0', '5m', '10m', '15m']);
    expect(ticksOf(container, 'y')).toEqual(['0', '2m', '4m', '6m', '8m']);
  });

  it('are the ticks the chart finds for plain numbers without tick_steps duration', () => {
    const data: CartesianData = { series: [{ name: 'Wait', points: [{ x: 'Mon', y: 0.3 }, { x: 'Tue', y: 4.25 }, { x: 'Wed', y: 2 }] }] };
    const steps = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'duration' }, series: [{ name: 'Wait', type: 'line' }] }, data, value_format: HOURS }} />);
    const plain = render(<CartesianChart payload={{ render: { series: [{ name: 'Wait', type: 'line' }] }, data, value_format: HOURS }} />);
    const auto = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'auto' }, series: [{ name: 'Wait', type: 'line' }] }, data, value_format: HOURS }} />);
    expect(ticksOf(plain.container, 'y')).not.toEqual(ticksOf(steps.container, 'y'));
    expect(ticksOf(auto.container, 'y')).toEqual(ticksOf(plain.container, 'y'));
  });
});
