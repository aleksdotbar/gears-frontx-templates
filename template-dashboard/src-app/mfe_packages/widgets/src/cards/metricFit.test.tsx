import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetricCardRender } from '../types';
import { MetricCard } from './MetricCard';

// Every observed element reports the current size, at once and again on each `resizeAll`, as a browser reports a
// card whose cell changes height.
let size = { width: 640, height: 200 };
const observers = new Set<{ callback: ResizeObserverCallback; targets: Set<Element> }>();
const original = globalThis.ResizeObserver;
const report = (callback: ResizeObserverCallback, target: Element) =>
  callback([{ target, contentRect: { ...size, top: 0, left: 0, right: size.width, bottom: size.height, x: 0, y: 0 } } as unknown as ResizeObserverEntry], {} as ResizeObserver);
const resizeAll = (next: { width: number; height: number }) =>
  act(() => {
    size = next;
    for (const { callback, targets } of observers) for (const target of targets) report(callback, target);
  });

// jsdom lays nothing out, so the card's content height is the sum of the parts it draws: the number, the caption on
// two lines or one, the sparkline and the link.
const contentHeightOf = (card: HTMLElement) =>
  32 + (card.querySelector('.metricMetaOneLine') ? 16 : 36) + (card.querySelector('.recharts-wrapper') ? 40 : 0) + (card.querySelector('a') ? 24 : 0);

beforeEach(() => {
  globalThis.ResizeObserver = class {
    private readonly entry: { callback: ResizeObserverCallback; targets: Set<Element> };
    constructor(callback: ResizeObserverCallback) {
      this.entry = { callback, targets: new Set() };
      observers.add(this.entry);
    }
    observe(target: Element) {
      this.entry.targets.add(target);
      report(this.entry.callback, target);
    }
    unobserve(target: Element) {
      this.entry.targets.delete(target);
    }
    disconnect() {
      observers.delete(this.entry);
    }
  } as unknown as typeof ResizeObserver;
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('metric') ? contentHeightOf(this) : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('metric') ? size.height : 0;
  });
});

afterEach(() => {
  globalThis.ResizeObserver = original;
  observers.clear();
  size = { width: 640, height: 200 };
  vi.restoreAllMocks();
});

const DATA = { value: 42, previous_value: 40, sparkline: [1, 2, 3] };
const LINKED: MetricCardRender = { value_label: 'deploys in the window', link: { text: 'All deploys', href: '/deploys' } };
const card = (cardRender = LINKED) => <MetricCard payload={{ render: cardRender, data: DATA }} />;

const drawn = (container: HTMLElement) => ({
  number: screen.queryByText('42') !== null,
  sparkline: container.querySelector('.recharts-wrapper') !== null,
  wraps: container.querySelector('.metricMetaOneLine') === null,
  link: screen.queryByRole('link', { name: 'All deploys' }) !== null,
});

describe('a metric card shorter than its parts', () => {
  it.each([
    [200, { number: true, sparkline: true, wraps: true, link: true }],
    [100, { number: true, sparkline: false, wraps: true, link: true }],
    [80, { number: true, sparkline: false, wraps: false, link: true }],
    [60, { number: true, sparkline: false, wraps: false, link: false }],
    [30, { number: true, sparkline: false, wraps: false, link: false }],
  ])('at %i px leaves out the sparkline, then the second caption line, then the link, and keeps the number', (height, expected) => {
    size = { width: 640, height };
    const { container } = render(card());
    expect(drawn(container), `a card ${height} px high`).toEqual(expected);
  });

  it('draws every part again once its box is tall enough', () => {
    size = { width: 640, height: 60 };
    const { container } = render(card());
    expect(drawn(container).link).toBe(false);

    resizeAll({ width: 640, height: 200 });

    expect(drawn(container)).toEqual({ number: true, sparkline: true, wraps: true, link: true });
  });

  it('draws a part again once a new payload fits the same box', () => {
    size = { width: 640, height: 110 };
    const { container, rerender } = render(card());
    expect(drawn(container).sparkline).toBe(false);

    rerender(card({ value_label: 'deploys in the window' }));

    expect(drawn(container)).toEqual({ number: true, sparkline: true, wraps: true, link: false });
  });
});
