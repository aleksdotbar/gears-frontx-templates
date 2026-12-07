import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';
import type { CartesianData, CartesianRender } from '../types';
import { CartesianChart } from './CartesianChart';
import { durationTicks } from './ticks';

const HOURS: ValueFormat = { value_type: 'duration', unit: 'h', compound: true };
const MINUTES: ValueFormat = { value_type: 'duration', unit: 'min', compound: true };
const SECONDS: ValueFormat = { value_type: 'duration', unit: 's', compound: true };

const ticksOf = (container: HTMLElement, axis: 'x' | 'y') =>
  [...container.querySelectorAll(`.recharts-${axis}Axis-tick-labels .recharts-cartesian-axis-tick-value`)].map((tick) => tick.textContent ?? '');

const line = (ys: number[]): CartesianData => ({ series: [{ name: 'Wait', points: ys.map((y, index) => ({ x: `d${index}`, y })) }] });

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

  it.each<[string, number[], ValueFormat, string[]]>([
    ['hours', [0.3, 4.25, 2], HOURS, ['0', '1h', '2h', '3h', '4h', '5h']],
    ['hours under one', [0.2, 0.85], HOURS, ['0', '15m', '30m', '45m', '1h']],
    ['minutes over four hours', [40, 250], MINUTES, ['0', '1h', '2h', '3h', '4h', '5h']],
  ])('stand on the value axis of a chart of %s with tick_steps duration at whole clock steps', (_name, ys, format, ticks) => {
    const { container } = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'duration' }, series: [{ name: 'Wait', type: 'line' }] }, data: line(ys), value_format: format }} />);
    expect(ticksOf(container, 'y')).toEqual(ticks);
  });

  it('stand on the value axis of a horizontal chart with tick_steps duration', () => {
    const across: CartesianRender = { orientation: 'horizontal', y_axis: { tick_steps: 'duration' }, series: [{ name: 'Wait', type: 'bar' }] };
    const { container } = render(<CartesianChart payload={{ render: across, data: line([0.3, 4.25, 2]), value_format: HOURS }} />);
    expect(ticksOf(container, 'x')).toEqual(['0', '1h', '2h', '3h', '4h', '5h']);
  });

  it('stand on both duration axes of a scatter chart with tick_steps duration, the x axis reaching its reference line', () => {
    const data: CartesianData = { series: [{ name: 'Jobs', points: [{ x: 10, y: 10 }, { x: 900, y: 400 }] }] };
    const scatter = (reference_lines?: CartesianRender['reference_lines']) =>
      render(
        <CartesianChart
          payload={{
            render: { x_axis: { type: 'value', value_format: SECONDS, tick_steps: 'duration' }, y_axis: { tick_steps: 'duration' }, series: [{ name: 'Jobs', type: 'scatter' }], reference_lines },
            data,
            value_format: SECONDS,
          }}
        />,
      ).container;
    const plain = scatter();
    expect(ticksOf(plain, 'x')).toEqual(['0', '5m', '10m', '15m']);
    expect(ticksOf(plain, 'y')).toEqual(['0', '2m', '4m', '6m', '8m']);
    expect(ticksOf(scatter([{ axis: 'x', value: 1200 }]), 'x')).toEqual(['0', '5m', '10m', '15m', '20m']);
  });

  it('stand on the value x axis of a line chart with tick_steps duration', () => {
    const data: CartesianData = { series: [{ name: 'Jobs', points: [{ x: 10, y: 1 }, { x: 900, y: 2 }] }] };
    const { container } = render(<CartesianChart payload={{ render: { x_axis: { type: 'value', value_format: SECONDS, tick_steps: 'duration' }, series: [{ name: 'Jobs', type: 'line' }] }, data }} />);
    expect(ticksOf(container, 'x')).toEqual(['0', '5m', '10m', '15m']);
  });

  it('are the ticks the chart finds itself without tick_steps duration, a zero tick with its unit', () => {
    const steps = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'duration' }, series: [{ name: 'Wait', type: 'line' }] }, data: line([0.2, 0.85]), value_format: HOURS }} />);
    const plain = render(<CartesianChart payload={{ render: { series: [{ name: 'Wait', type: 'line' }] }, data: line([0.2, 0.85]), value_format: HOURS }} />);
    const auto = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'auto' }, series: [{ name: 'Wait', type: 'line' }] }, data: line([0.2, 0.85]), value_format: HOURS }} />);
    expect(ticksOf(plain.container, 'y')).not.toEqual(ticksOf(steps.container, 'y'));
    expect(ticksOf(auto.container, 'y')).toEqual(ticksOf(plain.container, 'y'));
    expect(ticksOf(plain.container, 'y')[0]).not.toBe('0');
  });

  // A zero has no unit: written in the axis unit it adds nothing, and in a smaller one (0m on an hours axis) it misleads.
  it.each<[string, ValueFormat]>([
    ['milliseconds', { value_type: 'duration', unit: 'ms', compound: true }],
    ['compound hours', HOURS],
    ['plain minutes', { value_type: 'duration', unit: 'min' }],
  ])('writes the zero tick of a duration axis in %s with tick_steps duration as a bare 0, and the other ticks with their unit', (_case, value_format) => {
    const { container } = render(<CartesianChart payload={{ render: { y_axis: { tick_steps: 'duration' }, series: [{ name: 'time', type: 'bar' }] }, value_format, data: line([20, 40]) }} />);
    const ticks = ticksOf(container, 'y');
    expect(ticks[0]).toBe('0');
    expect(ticks.slice(1).every((tick) => tick !== '0' && /\D$/.test(tick)), `should keep the unit: ${ticks.join(' ')}`).toBe(true);
  });
});
