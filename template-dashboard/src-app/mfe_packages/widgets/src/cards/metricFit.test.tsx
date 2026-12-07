import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { MetricCardData, MetricCardRender } from '../types';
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

// The card is the one element the host holds. jsdom lays nothing out, so its content height is the sum of the parts
// it draws: the number, the caption, the sparkline and the link.
let host: HTMLElement;
const contentHeightOf = (card: HTMLElement) =>
  32 + (screen.queryByText('deploys in the window') ? 36 : 0) + (card.querySelector('.recharts-wrapper') ? 40 : 0) + (card.querySelector('a') ? 24 : 0);

beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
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
    return this.parentElement === host ? contentHeightOf(this) : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.parentElement === host ? size.height : 0;
  });
});

afterEach(() => {
  globalThis.ResizeObserver = original;
  observers.clear();
  size = { width: 640, height: 200 };
  vi.restoreAllMocks();
});

const DATA: MetricCardData = { value: 42, previous_value: 40, sparkline: [1, 2, 3] };
const LINKED: MetricCardRender = { value_label: 'deploys in the window', link: { text: 'All deploys', href: '/deploys' } };
const card = (cardRender = LINKED) => <MetricCard payload={{ render: cardRender, data: DATA }} />;

const drawn = (container: HTMLElement) => ({
  number: screen.queryByText('42') !== null,
  caption: screen.queryByText('deploys in the window') !== null,
  sparkline: container.querySelector('.recharts-wrapper') !== null,
  link: screen.queryByRole('link', { name: 'All deploys' }) !== null,
});

describe('a metric card too low for its sparkline', () => {
  it.each([
    [200, { number: true, caption: true, sparkline: true, link: true }],
    [100, { number: true, caption: true, sparkline: false, link: true }],
    [40, { number: true, caption: true, sparkline: false, link: true }],
  ])('at %i px leaves out the sparkline alone, and keeps the number, the caption and the link', (height, expected) => {
    size = { width: 640, height };
    const { container } = render(card(), { container: host });
    expect(drawn(container), `a card ${height} px high`).toEqual(expected);
  });

  it('draws the sparkline again once its box is tall enough', () => {
    size = { width: 640, height: 100 };
    const { container } = render(card(), { container: host });
    expect(drawn(container).sparkline).toBe(false);

    resizeAll({ width: 640, height: 200 });

    expect(drawn(container).sparkline).toBe(true);
  });

  it('draws the sparkline again once a new payload fits the same box', () => {
    size = { width: 640, height: 110 };
    const { container, rerender } = render(card(), { container: host });
    expect(drawn(container).sparkline).toBe(false);

    rerender(card({ value_label: 'deploys in the window' }));

    expect(drawn(container)).toEqual({ number: true, caption: true, sparkline: true, link: false });
  });
});
