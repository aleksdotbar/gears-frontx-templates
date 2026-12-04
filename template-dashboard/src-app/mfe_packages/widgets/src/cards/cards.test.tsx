import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ValueFormat } from '@gears-frontx/frontx-dashboard-root/contract';

import { DEFAULT_WIDGET_TEXTS, type WidgetTexts } from '../states';
import type { MetricCardRender, RadialProgressData, RadialProgressRender } from '../types';
import { MetricCard } from './MetricCard';
import { ActivityFeed } from './ActivityFeed';
import { ProgressListCard } from './ProgressListCard';
import { RadialProgress } from './RadialProgress';
import { RankedListCard } from './RankedListCard';
import { SummaryCard } from './SummaryCard';
import { ACTIVITY_FEED_SAMPLE, METRIC_CARD_SAMPLE, PROGRESS_LIST_CARD_SAMPLE, RANKED_LIST_CARD_SAMPLE, SUMMARY_CARD_SAMPLE } from '../samples';

const PAINTS = [
  ['variantSuccess', 'success'],
  ['variantDanger', 'danger'],
  ['variantSecondary', 'neutral'],
] as const;

/**
 * The kit badges under an element, found by the class of a badge paint. A kit link carries variant classes of its own
 * (variantDefault, variantMuted, variantInherit), so a bare `[class*="variant"]` would find it too.
 */
const badgesIn = (element: Element) => [...element.querySelectorAll('*')].filter((node) => /variant(Success|Danger|Secondary|Warning|Info)/.test(node.getAttribute('class') ?? ''));

describe('metric_card', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows the headline, the caption and the trend with its icon named', () => {
    render(<MetricCard payload={METRIC_CARD_SAMPLE} />);
    expect(screen.getByText('44,000')).toBeTruthy();
    expect(screen.getByText('vs previous 28 days')).toBeTruthy();
    // The icon carries an accessible name (English, gears-frontx-templates#105), and the change stands beside it: the direction never rides on colour alone.
    expect(screen.getByRole('img', { name: 'Up' }).parentElement?.textContent).toBe('10%');
  });

  it('names the trend icon for each direction, from the texts', () => {
    const trend = (value: number, previous: number, texts?: WidgetTexts) => {
      const { unmount } = render(<MetricCard payload={{ render: {}, data: { value, previous_value: previous } }} texts={texts} />);
      const icon = screen.getByRole('img');
      const named = { name: icon.getAttribute('aria-label'), change: icon.parentElement?.textContent };
      unmount();
      return named;
    };
    expect(trend(110, 100)).toEqual({ name: 'Up', change: '10%' });
    expect(trend(90, 100)).toEqual({ name: 'Down', change: '-10%' });
    expect(trend(100, 100)).toEqual({ name: 'No change', change: '0%' });
    const german: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, trend: { up: 'steigend', down: 'fallend', flat: 'unverändert' } };
    expect(trend(110, 100, german).name).toBe('steigend');
  });

  it('paints the trend by the direction that improves, keeping the icon on the value\'s own direction', () => {
    const paint = (value: number, better?: 'higher' | 'lower' | 'neutral') => {
      const { unmount } = render(<MetricCard payload={{ render: better ? { better } : {}, data: { value, previous_value: 100 } }} />);
      const icon = screen.getByRole('img');
      const badge = icon.parentElement?.className ?? '';
      // The kit Badge names its variant in its class (variantSuccess, variantDanger, variantSecondary).
      const painted = { name: icon.getAttribute('aria-label'), paint: PAINTS.find(([variant]) => badge.includes(variant))?.[1] ?? badge };
      unmount();
      return painted;
    };
    expect(paint(120)).toEqual({ name: 'Up', paint: 'success' });
    expect(paint(80)).toEqual({ name: 'Down', paint: 'danger' });
    expect(paint(80, 'lower')).toEqual({ name: 'Down', paint: 'success' });
    expect(paint(120, 'lower')).toEqual({ name: 'Up', paint: 'danger' });
    expect(paint(100, 'lower')).toEqual({ name: 'No change', paint: 'neutral' });
    // With neither direction better, a rise and a fall both paint neutral; the icon keeps the value's direction.
    expect(paint(120, 'neutral')).toEqual({ name: 'Up', paint: 'neutral' });
    expect(paint(80, 'neutral')).toEqual({ name: 'Down', paint: 'neutral' });
  });

  it('shows no trend without a previous value, and the icon alone against 0', () => {
    const { unmount } = render(<MetricCard payload={{ render: {}, data: { value: 44_000, previous_value: null } }} />);
    expect(screen.getByText('44,000')).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    unmount();
    const { unmount: unmountZero } = render(<MetricCard payload={{ render: {}, data: { value: -3, previous_value: 0 } }} />);
    expect(screen.getByText('-3')).toBeTruthy();
    // Against a previous value of 0 there is no change to show, so the direction icon stands alone.
    expect(screen.getByRole('img', { name: 'Down' }).parentElement?.textContent).toBe('');
    unmountZero();
  });

  it('shows no caption without value_label', () => {
    render(<MetricCard payload={{ ...METRIC_CARD_SAMPLE, render: {} }} />);
    expect(screen.getByText('44,000')).toBeTruthy();
    expect(screen.queryByText('vs previous 28 days')).toBeNull();
  });

  it('formats the headline by value_format', () => {
    const { unmount } = render(<MetricCard payload={{ render: {}, value_format: { value_type: 'percent' }, data: { value: 0.25 } }} />);
    expect(screen.getByText('25%')).toBeTruthy();
    unmount();
    render(<MetricCard payload={{ render: {}, value_format: { value_type: 'duration', unit: 's' }, data: { value: 90 } }} />);
    expect(screen.getByText('90 sec')).toBeTruthy();
  });

  it('lets the unit word wrap under the number in a narrow card, the number staying whole', () => {
    const { container } = render(<MetricCard payload={{ render: {}, value_format: { value_type: 'number', unit_label: 'commits' }, data: { value: 12_345 } }} />);
    const headline = container.querySelector('strong')!;
    // An ordinary space, where a line can break, not the no-break space a value and its unit share elsewhere.
    expect(headline.textContent).toBe('12,345 commits');
    // The unit is a piece of its own after the number, and the number itself has no place to break.
    const unit = screen.getByText('commits');
    expect(unit.parentElement).toBe(headline);
    expect(headline.firstChild!.textContent).toBe('12,345');
  });

  it('draws the sparkline and breaks it at a null point', () => {
    const { container, unmount } = render(<MetricCard payload={{ render: {}, data: { value: 3, sparkline: [1, null, 3, 5] } }} />);
    const curve = container.querySelector('.recharts-area-curve');
    expect(curve).not.toBeNull();
    // The null step is a gap: the path starts once before it and once after it.
    expect(((curve?.getAttribute('d') ?? '').match(/M/g) ?? []).length).toBe(2);
    unmount();
    const { container: bare } = render(<MetricCard payload={{ render: {}, data: { value: 3 } }} />);
    expect(bare.querySelector('.recharts-area-curve')).toBeNull();
  });

  it('names the hovered sparkline point and its value in the value format with sparkline_labels, and shows no tooltip without them', async () => {
    const card = (labels?: string[]) =>
      render(<MetricCard payload={{ render: {}, value_format: { value_type: 'percent' }, data: { value: 0.8, sparkline: [0.5, null, 0.75, 0.8], ...(labels ? { sparkline_labels: labels } : {}) } }} />);
    // The fixed size of the tests draws the sparkline 640 px wide, a point at each end.
    const hover = (container: HTMLElement, x: number) => fireEvent.mouseMove(container.querySelector('.recharts-wrapper')!, { clientX: x, clientY: 100, pageX: x, pageY: 100 });
    const tooltip = (container: HTMLElement) => container.querySelector('.recharts-tooltip-wrapper')?.textContent ?? '';

    const { container, unmount } = card(['Nov 2', 'Nov 3', 'Nov 4', 'Nov 5']);
    hover(container, 2);
    await waitFor(() => expect(tooltip(container)).toBe('Nov 250%'));
    hover(container, 638);
    await waitFor(() => expect(tooltip(container)).toBe('Nov 580%'));
    unmount();

    const { container: bare } = card();
    hover(bare, 2);
    await waitFor(() => expect(bare.querySelector('.recharts-active-dot')).not.toBeNull());
    expect(tooltip(bare)).toBe('');
  });

  it('keeps a floor height for the sparkline row, so a low cell never draws it at 0 px, and none for a card without one', async () => {
    // jsdom loads no stylesheet, so the test reads the widgets' styles from disk and reads the rows the cascade gives the card.
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    // A file URL from a variable: Vite rewrites `new URL(path, import.meta.url)` written in place into a URL of its server.
    const here = import.meta.url;
    const css = fs.readFileSync(new URL('../widgets.module.css', here), 'utf8');
    document.head.append(Object.assign(document.createElement('style'), { textContent: css }));
    const rowsOf = (data: { value: number; sparkline?: number[] }) => {
      const { container, unmount } = render(<MetricCard payload={{ render: {}, data }} />);
      const rows = getComputedStyle(container.querySelector('.metric')!).getPropertyValue('grid-template-rows');
      unmount();
      return rows;
    };
    expect(rowsOf({ value: 3, sparkline: [1, 2, 3] })).toBe('auto minmax(var(--space-8), 1fr) auto');
    expect(rowsOf({ value: 3 })).toBe('auto minmax(0, 1fr) auto');
    document.head.replaceChildren();
  });

  it('keeps the caption on one line ended in an ellipsis under value_label_overflow truncate, the full caption on hover and in its text, and wraps it otherwise', async () => {
    // jsdom loads no stylesheet, so the test reads the widgets' styles from disk.
    const fs = (await import(/* @vite-ignore */ 'node:fs' as string)) as { readFileSync(path: URL, encoding: 'utf8'): string };
    const here = import.meta.url;
    document.head.append(Object.assign(document.createElement('style'), { textContent: fs.readFileSync(new URL('../widgets.module.css', here), 'utf8') }));
    const caption = 'Median hours from the first review request to the approval';
    const drawn = (overflow?: MetricCardRender['value_label_overflow']) => {
      const { unmount } = render(<MetricCard payload={{ render: { value_label: caption, ...(overflow ? { value_label_overflow: overflow } : {}) }, data: { value: 18 } }} />);
      const shown = screen.getByText(caption);
      const style = getComputedStyle(shown);
      // The caption's line may shrink below the caption, so the head's grid gives it the card's width and the ellipsis shows.
      const shrinks = ['0', '0px'].includes(getComputedStyle(shown.parentElement!).getPropertyValue('min-inline-size'));
      const result = { lines: style.whiteSpace === 'nowrap' ? 'one' : 'many', end: style.textOverflow, shrinks, hover: shown.getAttribute('title'), text: shown.textContent };
      unmount();
      return result;
    };

    expect(drawn('truncate')).toEqual({ lines: 'one', end: 'ellipsis', shrinks: true, hover: caption, text: caption });
    for (const overflow of [undefined, 'wrap'] as const) expect(drawn(overflow), `value_label_overflow ${String(overflow)}`).toEqual({ lines: 'many', end: '', shrinks: false, hover: null, text: caption });
    document.head.replaceChildren();
  });

  it('shows the empty state for a null value', () => {
    render(<MetricCard payload={{ ...METRIC_CARD_SAMPLE, data: { ...METRIC_CARD_SAMPLE.data, value: null } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('shows a dash with the caption, the sparkline and the link for a null value under null_value dash, and no trend or comparison', () => {
    const { container } = render(
      <MetricCard
        payload={{
          render: { value_label: 'Deploys', null_value: 'dash', link: { text: 'All deploys', href: '/deploys' } },
          data: { value: null, previous_value: 10, reference_value: 12, sparkline: [1, 2, 3] },
        }}
      />,
    );
    const headline = container.querySelector('strong');
    expect(headline?.textContent).toBe('—No value');
    expect(headline?.querySelector('[aria-hidden="true"]')?.textContent).toBe('—');
    expect(screen.getByText('Deploys')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'All deploys' })).toBeTruthy();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText(/Reference/)).toBeNull();
    expect(badgesIn(container)).toEqual([]);
    expect(screen.queryByText('No data to show')).toBeNull();
  });

  it('keeps the unit word off the dash of a null value', () => {
    const { container } = render(<MetricCard payload={{ render: { null_value: 'dash' }, value_format: { value_type: 'number', unit_label: 'commits' }, data: { value: null } }} />);
    expect(container.querySelector('strong')?.textContent).toBe('—No value');
  });

  it.each<MetricCardRender['null_value']>([undefined, 'empty', 'dash'])('shows the empty state for an absent value under null_value %s', (nullValue) => {
    render(<MetricCard payload={{ render: nullValue ? { value_label: 'Deploys', null_value: nullValue } : { value_label: 'Deploys' }, data: { previous_value: 10 } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
    expect(screen.queryByText('Deploys')).toBeNull();
  });

  it('shows a number value under null_value dash as it shows one without it', () => {
    const { container } = render(<MetricCard payload={{ render: { null_value: 'dash' }, data: { value: 0 } }} />);
    expect(container.querySelector('strong')?.textContent).toBe('0');
  });

  it('shows its cannot-be-shown state without data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<MetricCard payload={{ render: {} }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  });
});

describe('summary_card', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows one label/value line per row, in delivered order', () => {
    const { container } = render(<SummaryCard payload={SUMMARY_CARD_SAMPLE} />);
    expect([...container.querySelectorAll('dl > div')].map((row) => row.textContent)).toEqual(['Sessions128,940', 'Conversions4,383', 'P75 latency (ms)812']);
  });

  it('keeps a row with a null label and shows a null value as empty', () => {
    const { container } = render(<SummaryCard payload={{ render: {}, data: { rows: [{ label: null, value: 5 }, { label: 'Bounce rate', value: null }] } }} />);
    expect([...container.querySelectorAll('dl > div')].map((row) => row.textContent)).toEqual(['5', 'Bounce rate']);
  });

  it('formats every row by value_format', () => {
    const { container, unmount } = render(
      <SummaryCard
        payload={{ render: {}, value_format: { value_type: 'percent' }, data: { rows: [{ label: 'Visitor to signup', value: 0.25 }, { label: 'Signup to active', value: null }] } }}
      />,
    );
    expect([...container.querySelectorAll('dl > div')].map((row) => row.textContent)).toEqual(['Visitor to signup25%', 'Signup to active']);
    unmount();
    render(<SummaryCard payload={{ render: {}, value_format: { value_type: 'duration', unit: 'min' }, data: { rows: [{ label: 'Session length', value: 90 }] } }} />);
    expect(screen.getByText('90 min')).toBeTruthy();
  });

  it('writes each row of a compound duration as its two largest parts', () => {
    const { container } = render(
      <SummaryCard payload={{ render: {}, value_format: { value_type: 'duration', unit: 'h', compound: true }, data: { rows: [{ label: 'Lead time', value: 52 }, { label: 'Review', value: 0.75 }] } }} />,
    );
    expect([...container.querySelectorAll('dl > div')].map((row) => row.textContent)).toEqual(['Lead time2d 4h', 'Review45m']);
  });

  it('shows the empty state for no rows', () => {
    render(<SummaryCard payload={{ render: {}, data: { rows: [] } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('shows its cannot-be-shown state without data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<SummaryCard payload={{ render: {} }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  });
});

describe('ranked_list_card', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never re-orders rows that are not sorted by value', () => {
    const rows = [3, 9, 1].map((value, index) => ({ label: `r${index}`, value }));
    const { container } = render(<RankedListCard payload={{ render: {}, data: { rows } }} />);
    expect([...container.querySelectorAll('ol > li')].map((row) => row.textContent)).toEqual(['1r03', '2r19', '3r21']);
  });

  it('shows one ranked row per data row, in the delivered order, under the render headings', () => {
    const { container } = render(<RankedListCard payload={RANKED_LIST_CARD_SAMPLE} />);
    expect(screen.getByText('Commits')).toBeTruthy();
    expect(screen.getByText('Reviewers')).toBeTruthy();
    expect([...container.querySelectorAll('ol > li')].map((row) => row.textContent)).toEqual([
      '1gears-frontx/ui-kit1,28434',
      '2gears-frontx/dashboard98627',
      '3gears-frontx/mfes61219',
      '4gears-frontx/templates34111',
    ]);
  });

  it('names the value columns by the default headings where the render names none', () => {
    render(<RankedListCard payload={{ render: {}, data: { rows: [{ label: 'api', value: 5, secondary: 2 }] } }} />);
    expect(screen.getByText('Value')).toBeTruthy();
    expect(screen.getByText('Secondary')).toBeTruthy();
  });

  it('hides the secondary column and its heading when no row has a secondary value', () => {
    const { container } = render(
      <RankedListCard payload={{ render: { secondary_label: 'Reviewers' }, data: { rows: [{ label: 'api', value: 5 }, { label: 'web', value: 3 }] } }} />,
    );
    expect(screen.queryByText('Reviewers')).toBeNull();
    expect([...container.querySelectorAll('ol > li')].map((row) => row.textContent)).toEqual(['1api5', '2web3']);
  });

  it('keeps a row with a null label, keeps the secondary column for an explicit null, and shows null values as empty', () => {
    const { container } = render(
      <RankedListCard payload={{ render: {}, data: { rows: [{ label: null, value: 5 }, { label: 'Coverage', value: null, secondary: null }] } }} />,
    );
    expect(screen.getByText('Secondary')).toBeTruthy();
    expect([...container.querySelectorAll('ol > li')].map((row) => row.textContent)).toEqual(['15', '2Coverage']);
  });

  it('formats every value by value_format', () => {
    render(<RankedListCard payload={{ render: {}, value_format: { value_type: 'percent' }, data: { rows: [{ label: 'Coverage', value: 0.25, secondary: 0.5 }] } }} />);
    expect(screen.getByText('25%')).toBeTruthy();
    expect(screen.getByText('50%')).toBeTruthy();
  });

  it('shows the empty state for no rows', () => {
    render(<RankedListCard payload={{ ...RANKED_LIST_CARD_SAMPLE, data: { rows: [] } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('shows its cannot-be-shown state without data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<RankedListCard payload={{ render: {} }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  });
});

describe('progress_list_card', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows one bar per row, in the delivered order, with the current and target values as text', () => {
    const { container } = render(<ProgressListCard payload={PROGRESS_LIST_CARD_SAMPLE} />);
    expect([...container.querySelectorAll('ul > li')].map((row) => row.children[0].textContent)).toEqual([
      'Platform118 of 120',
      'Billing64 of 80',
      'Growth41 of 40',
      'Foundations12 of 60',
    ]);
  });

  it('gives every bar the progressbar role, named by its label, with its values as its value text', () => {
    render(<ProgressListCard payload={PROGRESS_LIST_CARD_SAMPLE} />);
    expect(screen.getAllByRole('progressbar')).toHaveLength(4);
    const platform = screen.getByRole('progressbar', { name: 'Platform' });
    expect(platform.getAttribute('aria-valuenow')).toBe('98.33');
    expect(platform.getAttribute('aria-valuetext')).toBe('118 of 120');
    // A row at or over its target has a full bar.
    expect(screen.getByRole('progressbar', { name: 'Growth' }).getAttribute('aria-valuenow')).toBe('100');
  });

  it('fills the bar at or over the target and keeps it empty for a null current or a null or zero target', () => {
    const { container } = render(
      <ProgressListCard
        payload={{
          render: {},
          data: {
            rows: [
              { label: 'At target', current: 40, target: 40 },
              { label: 'Over target', current: 41, target: 40 },
              { label: 'No current', current: null, target: 40 },
              { label: 'No target', current: 10, target: null },
              { label: 'Zero target', current: 10, target: 0 },
            ],
          },
        }}
      />,
    );
    expect([...container.querySelectorAll('[role="progressbar"]')].map((bar) => bar.getAttribute('aria-valuenow'))).toEqual(['100', '100', '0', '0', '0']);
    // A missing side shows as a plain hyphen, in the text and the value text alike, so the row keeps saying which side it lacks.
    expect([...container.querySelectorAll('ul > li')].map((row) => row.children[0].textContent)).toEqual([
      'At target40 of 40',
      'Over target41 of 40',
      'No current- of 40',
      'No target10 of -',
      'Zero target10 of 0',
    ]);
    expect(screen.getByRole('progressbar', { name: 'No current' }).getAttribute('aria-valuetext')).toBe('- of 40');
    expect(screen.getByRole('progressbar', { name: 'No target' }).getAttribute('aria-valuetext')).toBe('10 of -');
  });

  it('never fills a bar below its target, as the ring does not (2999999999999 of 3000000000000)', () => {
    render(<ProgressListCard payload={{ render: {}, data: { rows: [{ label: 'Near', current: 2999999999999, target: 3000000000000 }] } }} />);
    expect(screen.getByRole('progressbar', { name: 'Near' }).getAttribute('aria-valuenow')).toBe('99.99');
  });

  it('formats the values by value_format', () => {
    render(<ProgressListCard payload={{ render: {}, value_format: { value_type: 'percent' }, data: { rows: [{ label: 'Rollout', current: 0.5, target: 0.8 }] } }} />);
    expect(screen.getByText('50% of 80%')).toBeTruthy();
    expect(screen.getByRole('progressbar', { name: 'Rollout' }).getAttribute('aria-valuenow')).toBe('62.5');
  });

  it('keeps a row with a null label, and takes the wordings from the texts', () => {
    const german: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, progress: { ...DEFAULT_WIDGET_TEXTS.progress, of: 'von' } };
    const { container } = render(<ProgressListCard payload={{ render: {}, data: { rows: [{ label: null, current: 1, target: 2 }] } }} texts={german} />);
    expect(container.querySelectorAll('ul > li')).toHaveLength(1);
    expect(screen.getByText('1 von 2')).toBeTruthy();
    // A null label names no bar.
    expect(screen.getByRole('progressbar').getAttribute('aria-label')).toBeNull();
  });

  it('shows the empty state for no rows', () => {
    render(<ProgressListCard payload={{ ...PROGRESS_LIST_CARD_SAMPLE, data: { rows: [] } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('shows its cannot-be-shown state without data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ProgressListCard payload={{ render: {} }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  });
});

describe('metric_card reference and link', () => {
  afterEach(() => vi.restoreAllMocks());
  const metric = (data: Record<string, unknown>, renderOptions: Record<string, unknown> = {}, texts?: WidgetTexts) =>
    render(<MetricCard payload={{ render: renderOptions, data: { value: 110, ...data } }} texts={texts} />);

  it('shows the reference under the headline with the difference, absolute and in percent, painted by the better rule', () => {
    const { container } = metric({ reference_value: 100 }, { reference_label: 'Last week' });
    expect(screen.getByText('Last week 100')).toBeTruthy();
    const badge = badgesIn(container)[0];
    expect(badge.textContent).toBe('Difference from Last week: +10 (+10%)');
    expect(badge.className).toContain('variantSuccess');
  });

  it('paints a worse reference difference danger under better lower, and neutral under better neutral', () => {
    const paint = (better: string) => {
      const { container, unmount } = metric({ reference_value: 100 }, { better });
      const name = badgesIn(container)[0].className;
      unmount();
      return name;
    };
    expect(paint('lower')).toContain('variantDanger');
    expect(paint('neutral')).toContain('variantSecondary');
  });

  it('shows the difference alone against a zero reference, and nothing for a null one', () => {
    const { container, unmount } = metric({ reference_value: 0 });
    expect(badgesIn(container)[0].textContent).toBe('Difference from Reference: +110');
    unmount();
    const { container: none } = metric({ reference_value: null });
    expect(badgesIn(none)).toEqual([]);
    expect(screen.queryByText(/Reference/)).toBeNull();
  });

  // Each part carries a sign only when it does not show as zero; the badge is flat only when every shown part is zero,
  // otherwise its direction is the sign of the raw difference, painted by the better rule.
  it.each<{ case: string; value: number; reference: number; render: MetricCardRender; format?: ValueFormat; text: string; paint: string }>([
    // 0.3 - (0.1 + 0.2) is about -5.6e-17 in floating point: both parts show as zero.
    { case: '0.3 against 0.1 + 0.2', value: 0.3, reference: 0.1 + 0.2, render: {}, text: '0 (0%)', paint: 'neutral' },
    { case: '1.4 against 1, no decimals', value: 1.4, reference: 1, render: {}, format: { value_type: 'number', decimals: 0 }, text: '0 (+40%)', paint: 'success' },
    // The default format keeps three fraction digits: 0.0001 shows as 0.
    { case: '0.0002 against 0.0001', value: 0.0002, reference: 0.0001, render: {}, text: '0 (+100%)', paint: 'success' },
    { case: '0 against 0', value: 0, reference: 0, render: {}, text: '0', paint: 'neutral' },
    { case: '5 against 0', value: 5, reference: 0, render: {}, text: '+5', paint: 'success' },
    { case: '-5 against 0', value: -5, reference: 0, render: {}, text: '-5', paint: 'danger' },
    { case: '0.0002 against 0', value: 0.0002, reference: 0, render: {}, text: '0', paint: 'neutral' },
    { case: '-5 against -10', value: -5, reference: -10, render: {}, text: '+5 (+50%)', paint: 'success' },
    { case: '-10 against -5', value: -10, reference: -5, render: {}, text: '-5 (-100%)', paint: 'danger' },
    { case: '0.5 against 0.25', value: 0.5, reference: 0.25, render: {}, text: '+0.25 (+100%)', paint: 'success' },
    { case: '1000001 against 1000000', value: 1000001, reference: 1000000, render: {}, text: '+1 (0%)', paint: 'success' },
    { case: '999999 against 1000000', value: 999999, reference: 1000000, render: {}, text: '-1 (0%)', paint: 'danger' },
    { case: 'a rise, better lower', value: 110, reference: 100, render: { better: 'lower' }, text: '+10 (+10%)', paint: 'danger' },
    { case: 'a fall, better lower', value: 90, reference: 100, render: { better: 'lower' }, text: '-10 (-10%)', paint: 'success' },
    { case: 'a rise, better neutral', value: 110, reference: 100, render: { better: 'neutral' }, text: '+10 (+10%)', paint: 'neutral' },
  ])('shows the difference of $case as $text, painted $paint', ({ value, reference, render: renderOptions, format, text, paint }) => {
    const { container } = render(<MetricCard payload={{ render: renderOptions, data: { value, reference_value: reference }, value_format: format }} />);
    const [badge] = badgesIn(container);
    expect(badge.textContent).toBe(`Difference from Reference: ${text}`);
    expect(PAINTS.find(([variant]) => badge.className.includes(variant))?.[1] ?? badge.className).toBe(paint);
  });

  it('takes the reference name and the difference wording from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, metric: { ...DEFAULT_WIDGET_TEXTS.metric, reference: 'Vergleich', difference: (name) => `Abstand zu ${name}` } };
    const { container } = metric({ reference_value: 120 }, {}, texts);
    expect(screen.getByText('Vergleich 120')).toBeTruthy();
    expect(badgesIn(container)[0].textContent).toBe('Abstand zu Vergleich: -10 (-8.33%)');
  });

  describe('with reference_display change', () => {
    const change = (value: number, reference: number | null, renderOptions: MetricCardRender = {}, format?: ValueFormat, texts?: WidgetTexts) =>
      render(<MetricCard payload={{ render: { reference_display: 'change', reference_label: 'since the previous period', ...renderOptions }, data: { value, reference_value: reference }, value_format: format }} texts={texts} />);
    const PERCENT: ValueFormat = { value_type: 'percent' };

    // A percent value changes by whole points, any other value by its whole relative percent; a sign only when it does not show as zero.
    it.each<{ case: string; value: number; reference: number; render?: MetricCardRender; format?: ValueFormat; text: string; icon: string; paint: string }>([
      { case: '263 against 210', value: 263, reference: 210, text: '+25%', icon: 'Up', paint: 'success' },
      { case: '270 against 324', value: 270, reference: 324, text: '-17%', icon: 'Down', paint: 'danger' },
      { case: '1004 against 1000', value: 1004, reference: 1000, text: '0%', icon: 'No change', paint: 'neutral' },
      { case: '99.6 against 100', value: 99.6, reference: 100, text: '0%', icon: 'No change', paint: 'neutral' },
      { case: '29 against 100', value: 29, reference: 100, text: '-71%', icon: 'Down', paint: 'danger' },
      { case: 'a rise, better lower', value: 40, reference: 32, render: { better: 'lower' }, text: '+25%', icon: 'Up', paint: 'danger' },
      { case: 'a rise, better neutral', value: 40, reference: 32, render: { better: 'neutral' }, text: '+25%', icon: 'Up', paint: 'neutral' },
      { case: 'a percent of 12.8% against 16%', value: 0.128, reference: 0.16, format: PERCENT, text: '-3 pp', icon: 'Down', paint: 'danger' },
      { case: 'a percent of 0.29 against 0.24', value: 0.29, reference: 0.24, format: PERCENT, text: '+5 pp', icon: 'Up', paint: 'success' },
      { case: 'a percent of 50.4% against 50%', value: 0.504, reference: 0.5, format: PERCENT, text: '0 pp', icon: 'No change', paint: 'neutral' },
      { case: 'a percent against 0%', value: 0.25, reference: 0, format: PERCENT, text: '+25 pp', icon: 'Up', paint: 'success' },
      { case: 'a percent with decimals 2', value: 0.1234, reference: 0.1, format: { value_type: 'percent', decimals: 2 }, text: '+2 pp', icon: 'Up', paint: 'success' },
      { case: 'a duration', value: 40, reference: 32, format: { value_type: 'duration', unit: 'h' }, text: '+25%', icon: 'Up', paint: 'success' },
    ])('shows $case as $text with the $icon icon, painted $paint, before the reference name', ({ value, reference, render: renderOptions, format, text, icon, paint }) => {
      const { container } = change(value, reference, renderOptions, format);
      const [badge] = badgesIn(container);
      expect(badge.textContent).toBe(text);
      expect(within(badge as HTMLElement).getByRole('img', { name: icon })).toBeTruthy();
      expect(PAINTS.find(([variant]) => badge.className.includes(variant))?.[1] ?? badge.className).toBe(paint);
      expect(badge.nextElementSibling?.textContent).toBe('since the previous period');
      expect(container.textContent).not.toContain(String(reference));
    });

    it('shows the direction icon alone against a 0 reference that is no percent, and nothing for a null one', () => {
      const { container, unmount } = change(5, 0);
      const [badge] = badgesIn(container);
      expect(badge.textContent).toBe('');
      expect(within(badge as HTMLElement).getByRole('img', { name: 'Up' })).toBeTruthy();
      expect(badge.nextElementSibling?.textContent).toBe('since the previous period');
      unmount();
      const { container: none } = change(5, null);
      expect(badgesIn(none)).toEqual([]);
      expect(screen.queryByText('since the previous period')).toBeNull();
    });

    it('takes the points wording from the texts', () => {
      const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, metric: { ...DEFAULT_WIDGET_TEXTS.metric, points: (points) => `${points} Pp.` } };
      const { container } = change(0.128, 0.16, {}, PERCENT, texts);
      expect(badgesIn(container)[0].textContent).toBe('-3 Pp.');
    });

    it('writes no name beside the badge with reference_display badge, and keeps it as the badge title and the end of its accessible name', () => {
      const { container } = change(263, 210, { reference_display: 'badge' });
      const [badge] = badgesIn(container);
      expect(badge.textContent).toBe('+25% since the previous period');
      expect(badge.getAttribute('title')).toBe('since the previous period');
      expect(within(badge as HTMLElement).getByRole('img', { name: 'Up' })).toBeTruthy();
      expect(badge.nextElementSibling).toBeNull();
      expect(container.textContent).not.toContain(String(210));
    });

    it('keeps the values form with reference_display values', () => {
      const { container } = change(263, 210, { reference_display: 'values', reference_label: 'Last week' });
      expect(screen.getByText('Last week 210')).toBeTruthy();
      expect(badgesIn(container)[0].textContent).toBe('Difference from Last week: +53 (+25.24%)');
    });
  });

  describe('with change_position headline', () => {
    // The line a badge stands on: the headline's line holds the number, the line under it holds the caption.
    const lineOf = (container: HTMLElement, badge: Element) => (badge.parentElement === container.querySelector('strong')?.parentElement ? 'headline' : 'caption');
    const card = (data: Record<string, unknown>, renderOptions: MetricCardRender) =>
      render(<MetricCard payload={{ render: { value_label: 'Invoiced, all tools', ...renderOptions }, data: { value: 263, ...data } }} />);

    it.each<{ case: string; data: Record<string, unknown>; render: MetricCardRender; lines: string }>([
      { case: 'the trend', data: { previous_value: 210 }, render: { change_position: 'headline' }, lines: 'headline' },
      { case: 'a reference badge', data: { reference_value: 210 }, render: { change_position: 'headline', reference_display: 'badge' }, lines: 'headline' },
      { case: 'a reference change', data: { reference_value: 210 }, render: { change_position: 'headline', reference_display: 'change' }, lines: 'headline' },
      { case: 'reference values', data: { reference_value: 210 }, render: { change_position: 'headline' }, lines: 'caption' },
      { case: 'the trend and reference values', data: { previous_value: 210, reference_value: 210 }, render: { change_position: 'headline' }, lines: 'headline, caption' },
      { case: 'a reference badge by default', data: { reference_value: 210 }, render: { reference_display: 'badge' }, lines: 'caption' },
      { case: 'the trend under caption', data: { previous_value: 210 }, render: { change_position: 'caption' }, lines: 'caption' },
    ])('puts $case on these lines: $lines', ({ data, render: renderOptions, lines }) => {
      const { container } = card(data, renderOptions);
      expect(badgesIn(container).map((badge) => lineOf(container, badge)).join(', ')).toBe(lines);
      // The caption stands on its own line, under the number.
      expect(screen.getByText('Invoiced, all tools').parentElement).not.toBe(container.querySelector('strong')?.parentElement);
    });

    it('keeps the badge title and accessible name of reference_display badge, and the words of change beside its badge', () => {
      const { container, unmount } = card({ reference_value: 210 }, { change_position: 'headline', reference_display: 'badge', reference_label: 'since the previous period' });
      const [badge] = badgesIn(container);
      expect(badge.textContent).toBe('+25% since the previous period');
      expect(badge.getAttribute('title')).toBe('since the previous period');
      expect(badge.nextElementSibling).toBeNull();
      unmount();
      const { container: change } = card({ reference_value: 210 }, { change_position: 'headline', reference_display: 'change', reference_label: 'since the previous period' });
      expect(badgesIn(change)[0].nextElementSibling?.textContent).toBe('since the previous period');
    });

    it('draws no line under the number when nothing is left for it', () => {
      const { container } = render(<MetricCard payload={{ render: { change_position: 'headline' }, data: { value: 263, previous_value: 210 } }} />);
      const [badge] = badgesIn(container);
      expect(lineOf(container, badge)).toBe('headline');
      expect(container.querySelector('strong')!.parentElement!.parentElement?.children).toHaveLength(1);
    });
  });

  it('draws the link at the card foot, and a refused target as text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { unmount } = metric({}, { link: { text: 'All reports', href: '/reports' } });
    expect(screen.getByRole('link', { name: 'All reports' }).getAttribute('href')).toBe('/reports');
    unmount();
    metric({}, { link: { text: 'All reports', href: 'data:text/html,x' } });
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('All reports')).toBeTruthy();
    expect(warn).toHaveBeenCalledWith('[widget] a link is shown as text: the data: scheme');
  });

  it.each([
    ['empty', ''],
    ['only spaces', '   '],
    ['only a zero-width space', '​'],
  ])('draws a link text that is %s as text, with no link and no tab stop', (_kind, text) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { container } = metric({}, { link: { text, href: '/reports' } });
    expect(screen.queryByRole('link')).toBeNull();
    expect(container.querySelector('a, [href], [tabindex]')).toBeNull();
    expect(warn).not.toHaveBeenCalled();
  });

  it('finds the difference badge alone beside a foot link: the kit link is no badge', () => {
    const { container } = metric({ reference_value: 100 }, { link: { text: 'All reports', href: '/reports' } });
    expect(screen.getByRole('link', { name: 'All reports' })).toBeTruthy();
    expect(badgesIn(container).map((badge) => badge.textContent)).toEqual(['Difference from Reference: +10 (+10%)']);
  });

  it('draws as before without the new fields', () => {
    const { container } = render(<MetricCard payload={METRIC_CARD_SAMPLE} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(badgesIn(container)).toHaveLength(1);
  });
});

describe('ranked_list_card statuses and links', () => {
  afterEach(() => vi.restoreAllMocks());

  it('shows a status as a badge in its tone, neutral when the tones name none, and none for a null status', () => {
    const { container } = render(
      <RankedListCard
        payload={{
          render: { status_tones: { Late: 'danger', Done: 'success', Open: 'info', Waiting: 'warning' } },
          data: {
            rows: [
              { label: 'api', value: 5, status: 'Late' },
              { label: 'web', value: 4, status: 'Done' },
              { label: 'docs', value: 3, status: 'Open' },
              { label: 'ops', value: 2, status: 'Waiting' },
              { label: 'ui', value: 1, status: 'Paused' },
              { label: 'cli', value: 0, status: null },
            ],
          },
        }}
      />,
    );
    const badges = [...container.querySelectorAll('ol > li')].flatMap((row) => badgesIn(row)).map((badge) => [badge.textContent, /variant([A-Z][a-z]+)/.exec(badge.className)![1]]);
    expect(badges).toEqual([
      ['Late', 'Danger'],
      ['Done', 'Success'],
      ['Open', 'Info'],
      ['Waiting', 'Warning'],
      ['Paused', 'Secondary'],
    ]);
  });

  it('draws a status with no tones at all in the neutral badge', () => {
    const { container } = render(<RankedListCard payload={{ render: {}, data: { rows: [{ label: 'api', value: 5, status: 'Open' }] } }} />);
    expect(badgesIn(container.querySelector('ol > li')!)[0].className).toContain('variantSecondary');
  });

  it('makes a row label a link to its target, and a refused target plain text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <RankedListCard
        payload={{
          render: {},
          data: {
            rows: [
              { label: 'api', value: 5, href: '/services/api' },
              { label: 'web', value: 4, href: 'https://example.org/web' },
              { label: 'ops', value: 3, href: 'javascript:alert(1)' },
              { label: 'ui', value: 2, href: null },
            ],
          },
        }}
      />,
    );
    expect(screen.getByRole('link', { name: 'api' }).getAttribute('href')).toBe('/services/api');
    expect(screen.getByRole('link', { name: 'web (opens in a new tab)' }).getAttribute('target')).toBe('_blank');
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByText('ops')).toBeTruthy();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('draws no link for a row with a target and a null, empty, blank or invisible label: a link needs a name', () => {
    const { container } = render(
      <RankedListCard
        payload={{
          render: {},
          data: {
            rows: [
              { label: null, value: 5, href: '/services/api' },
              { label: '', value: 4, href: 'https://example.org/web' },
              { label: '   ', value: 4, href: '/blank' },
              { label: '​', value: 4, href: '/zero-width' },
              { label: 'docs', value: 3, href: '/docs' },
              // A label of 0 is text: it keeps its link.
              { label: 0, value: 2, href: '/zero' },
            ],
          },
        }}
      />,
    );
    expect(screen.getAllByRole('link').map((link) => link.textContent)).toEqual(['docs', '0']);
    // The only tab stops are the two links: a blank label leaves none.
    expect([...container.querySelectorAll('a, [href], [tabindex]')].map((node) => node.textContent)).toEqual(['docs', '0']);
    expect(screen.queryByText('null')).toBeNull();
  });

  it('draws no badge for an empty, blank or invisible status, even one the tones name', () => {
    const { container } = render(
      <RankedListCard
        payload={{
          render: { status_tones: { '': 'danger', '  ': 'danger', '\u200B': 'danger' } },
          data: {
            rows: [
              { label: 'api', value: 5, status: '' },
              { label: 'ui', value: 4, status: '  ' },
              { label: 'cli', value: 4, status: '\u200B' },
              { label: 'ops', value: 4, status: '\u00AD\uFEFF\u2800' },
              { label: 'web', value: 4, status: 'Open' },
            ],
          },
        }}
      />,
    );
    expect(badgesIn(container).map((badge) => badge.textContent)).toEqual(['Open']);
  });
});

describe('progress_list_card goals', () => {
  const bar = (name: string) => screen.getByRole('progressbar', { name });
  const markOf = (name: string) => bar(name).closest('li')!.querySelector<HTMLElement>('[class*="progressGoal"]');

  it('marks a goal on its bar and names it in the value text and the tooltip', () => {
    render(<ProgressListCard payload={{ render: {}, data: { rows: [{ label: 'Docs', current: 30, target: 50, goal: 40 }] } }} />);
    expect(bar('Docs').getAttribute('aria-valuetext')).toBe('30 of 50, Goal: 40');
    expect(markOf('Docs')!.style.getPropertyValue('--goal-at')).toBe('80%');
    expect(bar('Docs').closest('[title]')!.getAttribute('title')).toBe('Goal: 40');
  });

  it('stands a goal outside the bar at the nearer end and says so, and shows a goal without a target in the text alone', () => {
    render(
      <ProgressListCard
        payload={{
          render: { goal_label: 'Plan' },
          data: {
            rows: [
              { label: 'Over', current: 30, target: 50, goal: 60 },
              { label: 'Under', current: 30, target: 50, goal: -5 },
              { label: 'No target', current: 30, target: null, goal: 40 },
              { label: 'No goal', current: 30, target: 50, goal: null },
            ],
          },
        }}
      />,
    );
    expect(bar('Over').getAttribute('aria-valuetext')).toBe('30 of 50, Plan: 60, outside the bar');
    expect(markOf('Over')!.style.getPropertyValue('--goal-at')).toBe('100%');
    expect(bar('Under').getAttribute('aria-valuetext')).toBe('30 of 50, Plan: -5, outside the bar');
    expect(markOf('Under')!.style.getPropertyValue('--goal-at')).toBe('0%');
    expect(bar('No target').getAttribute('aria-valuetext')).toBe('30 of -, Plan: 40');
    expect(markOf('No target')).toBeNull();
    expect(bar('No goal').getAttribute('aria-valuetext')).toBe('30 of 50');
    expect(markOf('No goal')).toBeNull();
  });

  it('keeps a goal on the exact end of the bar inside it, though its share carries binary error', () => {
    render(<ProgressListCard payload={{ render: {}, data: { rows: [{ label: 'Edge', current: 0.1, target: 0.3, goal: 0.1 + 0.2 }] } }} />);
    expect(bar('Edge').getAttribute('aria-valuetext')).toBe('0.1 of 0.3, Goal: 0.3');
    expect(markOf('Edge')!.style.getPropertyValue('--goal-at')).toBe('100%');
  });

  it('keeps a goal on the zero end of the bar inside it, though its share is a hair below 0', () => {
    render(<ProgressListCard payload={{ render: {}, data: { rows: [{ label: 'Zero', current: 0.1, target: 0.3, goal: 0.3 - 0.1 - 0.2 }] } }} />);
    expect(bar('Zero').getAttribute('aria-valuetext')).toBe('0.1 of 0.3, Goal: 0');
    expect(markOf('Zero')!.style.getPropertyValue('--goal-at')).toBe('0%');
  });

  it('takes the goal name and the outside note from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, progress: { of: 'von', goal: 'Ziel', goalOutside: 'ausserhalb' } };
    render(<ProgressListCard payload={{ render: {}, data: { rows: [{ label: 'Docs', current: 30, target: 50, goal: 60 }] } }} texts={texts} />);
    expect(bar('Docs').getAttribute('aria-valuetext')).toBe('30 von 50, Ziel: 60, ausserhalb');
  });
});

describe('radial_progress', () => {
  afterEach(() => vi.restoreAllMocks());
  const ring = () => screen.getByRole('progressbar', { name: 'Progress' });
  const draw = (data: RadialProgressData, options: RadialProgressRender = {}, texts?: WidgetTexts) =>
    render(<RadialProgress payload={{ render: options, data, value_format: { value_type: 'number' } }} texts={texts} />);
  const centreOf = (container: HTMLElement) => [...container.querySelectorAll('svg text')].map((text) => text.textContent);
  const fillOf = (container: HTMLElement) => container.querySelector('[class*="radialFill"]')!.getAttribute('stroke-dasharray');
  /** Where the goal tick stands, as a share of the ring clockwise from the top, read from its outer end. */
  const tickShareOf = (container: HTMLElement) => {
    const svg = container.querySelector('svg')!;
    const centre = Number(svg.getAttribute('viewBox')!.split(' ')[2]) / 2;
    const tick = container.querySelector('[class*="radialGoal"]');
    if (!tick) return null;
    const angle = Math.atan2(Number(tick.getAttribute('y2')) - centre, Number(tick.getAttribute('x2')) - centre);
    return Math.round((((angle / Math.PI + 0.5) / 2 + 1) % 1) * 1000) / 10;
  };
  const failsWith = (data: RadialProgressData, reason: string) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    draw(data);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(error).toHaveBeenCalledWith(`[widget] radial_progress: ${reason}`);
  };

  it.each([
    ['percent', ['75%']],
    ['value', ['30']],
    ['both', ['75%', '30']],
  ] as const)('draws the %s display in the hole, filling the ring by current over target', (display, centre) => {
    const { container } = draw({ current: 30, target: 40 }, { display });
    expect(centreOf(container)).toEqual(centre);
    expect(fillOf(container)).toBe('75 100');
    expect(ring().getAttribute('aria-valuenow')).toBe('75');
  });

  it('shows the percent without a display, and the caption under the numbers', () => {
    const { container } = draw({ current: 30, target: 40 }, { center_label: 'shipped' });
    expect(centreOf(container)).toEqual(['75%', 'shipped']);
  });

  // The shares table in finite.test.tsx owns the other rows; these two sit just under and exactly on the target.
  it.each([
    [99.7, 100, 99, '99.7'],
    [40, 40, 100, '100'],
  ])('shows %s of %s as %s percent, rounded down, in the hole and the whole value text (value now %s)', (current, target, shown, now) => {
    const { container } = draw({ current, target });
    expect(centreOf(container)).toEqual([`${shown}%`]);
    expect(ring().getAttribute('aria-valuetext')).toBe(`${shown}%, ${current} of ${target}`);
    expect(ring().getAttribute('aria-valuenow')).toBe(now);
  });

  it.each([
    [99.9999999999999, 100],
    [2999999999999, 3000000000000],
  ])('never rounds a percent below the target up to 100%, nor fills the ring or announces it full (%s of %s)', (current, target) => {
    const { container } = draw({ current, target });
    expect(centreOf(container)).toEqual(['99%']);
    expect(ring().getAttribute('aria-valuetext')!.split(', ')[0]).toBe('99%');
    expect(ring().getAttribute('aria-valuenow')).toBe('99.99');
    expect(fillOf(container)).toBe('99.99 100');
  });

  it('counts a current value whose share falls short of the target by binary error alone as reached, not over', () => {
    const { container } = draw({ current: 0.3, target: 0.1 + 0.2 });
    expect(centreOf(container)).toEqual(['100%']);
    expect(ring().getAttribute('aria-valuetext')).toBe('100%, 0.3 of 0.3');
    expect(ring().getAttribute('aria-valuenow')).toBe('100');
    expect(fillOf(container)).toBe('100 100');
  });

  it('keeps a goal on the exact end of the ring inside it, though its share carries binary error', () => {
    const { container } = draw({ current: 0.1, target: 0.3, goal: 0.1 + 0.2 });
    expect(tickShareOf(container)).toBe(0);
    expect(ring().getAttribute('aria-valuetext')).toBe('33%, 0.1 of 0.3, Goal: 0.3');
  });

  it('keeps a goal on the zero end of the ring inside it, though its share is a hair below 0', () => {
    const { container } = draw({ current: 0.1, target: 0.3, goal: 0.3 - 0.1 - 0.2 });
    expect(tickShareOf(container)).toBe(0);
    expect(ring().getAttribute('aria-valuetext')).toBe('33%, 0.1 of 0.3, Goal: 0');
  });

  it('reads a current value or goal of negative zero as 0', () => {
    const { container } = draw({ current: -0, target: 40, goal: -0 }, { display: 'both' });
    expect(centreOf(container)).toEqual(['0%', '0']);
    expect(ring().getAttribute('aria-valuetext')).toBe('0%, 0 of 40, Goal: 0');
  });

  it('stands a caption that does not fit the hole under the ring when the cell is taller than wide', () => {
    // A high small cell of a 390 px wide page: 137 px wide, 258 px high, so the hole is too small for the caption.
    const original = globalThis.ResizeObserver;
    globalThis.ResizeObserver = class {
      private readonly callback: ResizeObserverCallback;
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback;
      }
      observe(target: Element) {
        const rect = { width: 137, height: 258, top: 0, left: 0, right: 137, bottom: 258, x: 0, y: 0 };
        this.callback([{ target, contentRect: rect } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      const { container } = draw({ current: 34, target: 48 }, { display: 'both', center_label: "of the quarter's plan" });
      expect(centreOf(container)).toEqual(['70%', '34', "of the quarter's plan"]);
      const [, , width, height] = container.querySelector('svg')!.getAttribute('viewBox')!.split(' ').map(Number);
      // The ring keeps the square of the cell's width; the caption stands under it, inside the cell.
      expect(width).toBe(137);
      expect(height).toBeGreaterThan(137);
      expect(height).toBeLessThanOrEqual(258);
      const caption = container.querySelector('text[data-role="caption"]')!;
      expect(Number(caption.getAttribute('y'))).toBeGreaterThan(137);
      // At its own 12 px the caption, 21 characters at the widgets' estimate of 0.62 em each (jsdom measures no text),
      // is about 156 px, wider than the ring: it is set smaller, within the ring's width and not under the 9 px floor.
      const size = Number(caption.getAttribute('font-size'));
      expect(size).toBeLessThan(12);
      expect(size).toBeGreaterThanOrEqual(9);
      expect("of the quarter's plan".length * 0.62 * size).toBeLessThanOrEqual(137);
    } finally {
      globalThis.ResizeObserver = original;
    }
  });

  it('leaves a caption that does not fit the hole out, keeping the numbers', () => {
    const { container } = draw({ current: 30, target: 40 }, { display: 'both', center_label: 'of the quarterly roadmap items shipped so far' });
    expect(centreOf(container)).toEqual(['75%', '30']);
  });

  it.each([0, -5])('fails a cell whose target is %s, naming the reason', (target) => failsWith({ current: 3, target }, 'data.target is not above 0'));

  it('fails a cell whose current value is below 0, naming the reason', () => failsWith({ current: -1, target: 10 }, 'data.current is below 0'));

  it.each([
    ['current', { current: null, target: 10 }],
    ['target', { current: 3, target: null }],
  ] as const)('shows the empty state for a null %s', (_field, data) => {
    draw(data);
    expect(screen.getByText('No data to show')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('draws a full ring for a current value above the target and says it is over the target', () => {
    const { container } = draw({ current: 60, target: 40 });
    expect(fillOf(container)).toBe('100 100');
    expect(ring().getAttribute('aria-valuenow')).toBe('100');
    expect(ring().getAttribute('aria-valuetext')).toBe('150%, 60 of 40, over the target');
  });

  it('names the ring and reads the percent, the value, the target and the goal in its value text', () => {
    const { container } = draw({ current: 34, target: 48, goal: 40 }, { goal_label: 'Plan' });
    expect(ring().getAttribute('aria-valuemin')).toBe('0');
    expect(ring().getAttribute('aria-valuemax')).toBe('100');
    expect(ring().getAttribute('aria-valuetext')).toBe('70%, 34 of 48, Plan: 40');
    expect(ring().getAttribute('title')).toBe('Plan: 40');
    expect(container.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
  });

  it('draws the goal tick at goal over target', () => {
    const { container } = draw({ current: 30, target: 50, goal: 40 });
    expect(tickShareOf(container)).toBe(80);
    expect(ring().getAttribute('aria-valuetext')).toBe('60%, 30 of 50, Goal: 40');
  });

  it.each([60, -5])('stands a goal of %s outside the ring at its nearer end, the top, and says so', (goal) => {
    const { container } = draw({ current: 30, target: 50, goal });
    expect(tickShareOf(container)).toBe(0);
    expect(ring().getAttribute('aria-valuetext')).toBe(`60%, 30 of 50, Goal: ${goal}, outside the ring`);
  });

  it.each([
    ['null', { current: 30, target: 50, goal: null }],
    ['absent', { current: 30, target: 50 }],
  ] as const)('draws no tick for a %s goal', (_goal, data) => {
    expect(tickShareOf(draw(data).container)).toBeNull();
    expect(ring().getAttribute('aria-valuetext')).toBe('60%, 30 of 50');
  });

  describe('measuring its centre text', () => {
    // jsdom lays nothing out: each drawn line measures its width in em, as given here, times its font size.
    const measure = (emOf: Record<string, number>) =>
      Object.defineProperty(SVGElement.prototype, 'getComputedTextLength', {
        configurable: true,
        value(this: SVGElement) {
          return (emOf[this.textContent ?? ''] ?? 0) * Number(this.getAttribute('font-size'));
        },
      });
    // A 200 by 200 px body: a hole of 78.7 px.
    const original = globalThis.ResizeObserver;
    beforeEach(() => {
      globalThis.ResizeObserver = class {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(target: Element) {
          this.callback([{ target, contentRect: { width: 200, height: 200 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    });
    afterEach(() => {
      globalThis.ResizeObserver = original;
      delete (SVGElement.prototype as { getComputedTextLength?: unknown }).getComputedTextLength;
    });
    const CJK = '本季度计划完成度说明文字进展情况';

    it.each([
      ['a wide caption', 'percent', { '75%': 1.9, [CJK]: 16 }, ['75%']],
      ['a wide caption under both numbers', 'both', { '75%': 1.9, '30': 1.2, [CJK]: 16 }, ['75%', '30']],
      ['a wide second line, the caption first', 'both', { '75%': 1.9, '30': 20, [CJK]: 4 }, ['75%']],
    ] as const)('leaves out what does not fit the hole by its measured width: %s', (_case, display, emOf, centre) => {
      measure(emOf);
      const { container } = draw({ current: 30, target: 40 }, { display, center_label: CJK });
      expect(centreOf(container)).toEqual(centre);
      // Every drawn line's corners stay inside the hole.
      const track = container.querySelector('[class*="radialTrack"]')!;
      const centreAt = Number(track.getAttribute('cx'));
      const hole = Number(track.getAttribute('r')) - Number(track.getAttribute('stroke-width')) / 2;
      for (const text of container.querySelectorAll('svg text')) {
        const size = Number(text.getAttribute('font-size'));
        const reach = Math.hypot(((emOf as Record<string, number>)[text.textContent!] * size) / 2, Math.abs(Number(text.getAttribute('y')) - centreAt) + (size * 1.2) / 2);
        expect(reach).toBeLessThanOrEqual(hole);
      }
    });
  });

  it('takes its name and every wording from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, radial: { name: 'Fortschritt', of: 'von', goal: 'Ziel', overTarget: 'über dem Ziel', goalOutside: 'ausserhalb' } };
    draw({ current: 60, target: 40, goal: 50 }, {}, texts);
    expect(screen.getByRole('progressbar', { name: 'Fortschritt' }).getAttribute('aria-valuetext')).toBe('150%, 60 von 40, über dem Ziel, Ziel: 50, ausserhalb');
  });

  describe('in a low cell', () => {
    const original = globalThis.ResizeObserver;
    afterEach(() => {
      globalThis.ResizeObserver = original;
    });

    it('leaves the caption out and keeps the numbers inside the ring', () => {
      // A small low cell: the widget body reports 264 by 110 px.
      globalThis.ResizeObserver = class {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(target: Element) {
          this.callback([{ target, contentRect: { width: 264, height: 110 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      const { container } = draw({ current: 30, target: 40 }, { display: 'both', center_label: 'shipped' });
      expect(centreOf(container)).toEqual(['75%', '30']);
      expect(container.querySelector('svg')!.getAttribute('viewBox')).toBe('0 0 110 110');
    });

    it('draws nothing in a body too small for the ring, keeping its value text', () => {
      globalThis.ResizeObserver = class {
        private readonly callback: ResizeObserverCallback;
        constructor(callback: ResizeObserverCallback) {
          this.callback = callback;
        }
        observe(target: Element) {
          this.callback([{ target, contentRect: { width: 10, height: 10 } } as unknown as ResizeObserverEntry], this as unknown as ResizeObserver);
        }
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
      const { container } = draw({ current: 30, target: 40, goal: 20 }, { display: 'both' });
      expect(container.querySelector('svg')!.children).toHaveLength(0);
      expect(ring().getAttribute('aria-valuetext')).toBe('75%, 30 of 40, Goal: 20');
    });
  });
});

describe('activity_feed', () => {
  // The clock the expected relative times are written against: the fake now stands on Wednesday 2026-11-04 at noon UTC,
  // so the tests hold whatever wall clock they run on; the suite runs in UTC (vitest.config.ts), and the tests that read
  // the host zone set their own.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-04T12:00:00Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  const item = (title: string, time: string, rest: object = {}) => ({ title, time, ...rest });

  it('shows one item per data item, in the delivered order, each with its time element, title and text', () => {
    const { container } = render(
      <ActivityFeed
        payload={{
          render: { time_style: 'absolute' },
          data: {
            items: [
              item('REQ-1042 in payments-api', '2026-11-04T09:24:00Z', { text: 'Fix retry policy' }),
              item('Deploy of 2026-11-01', '2026-11-01', { text: 'payments-api and web-console' }),
              item('REQ-1040 in web-console', '2026-10-30T18:05:00Z'),
            ],
          },
        }}
      />,
    );
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual([
      'REQ-1042 in payments-apiNov 4, 2026, 9:24 AMFix retry policy',
      'Deploy of 2026-11-01Nov 1, 2026payments-api and web-console',
      'REQ-1040 in web-consoleOct 30, 2026, 6:05 PM',
    ]);
    const times = [...container.querySelectorAll('time')].map((time) => time.getAttribute('datetime'));
    expect(times).toEqual(['2026-11-04T09:24:00Z', '2026-11-01', '2026-10-30T18:05:00Z']);
  });

  it('writes a relative time from the host clock: past and future items, and one of the moment', () => {
    const { container } = render(
      <ActivityFeed
        payload={{
          render: {},
          data: {
            items: [
              item('three days old', '2026-11-01T12:00:00Z'),
              item('of the moment', '2026-11-04T12:00:00Z'),
              item('in two hours', '2026-11-04T14:00:00Z'),
              item('two years old', '2024-11-04T12:00:00Z'),
            ],
          },
        }}
      />,
    );
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['three days old3 days ago', 'of the momentnow', 'in two hoursin 2 hours', 'two years old2 years ago']);
  });

  it('follows the host clock minute by minute while its times are relative, with no new data', () => {
    const { container, unmount } = render(<ActivityFeed payload={{ render: {}, data: { items: [item('of the moment', '2026-11-04T12:00:00Z')] } }} />);
    expect(container.querySelector('time')!.textContent).toBe('now');
    act(() => vi.advanceTimersByTime(60_000));
    expect(container.querySelector('time')!.textContent).toBe('1 minute ago');
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps no clock tick while its times are absolute, and stops the one it had when they turn absolute', () => {
    const items = [item('of the moment', '2026-11-04T12:00:00Z')];
    const { rerender } = render(<ActivityFeed payload={{ render: {}, data: { items } }} />);
    expect(vi.getTimerCount()).toBe(1);
    rerender(<ActivityFeed payload={{ render: { time_style: 'absolute' }, data: { items } }} />);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('writes the relative time in the host language', () => {
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('drei Tage alt', '2026-11-01T12:00:00Z')] } }} locale="de" />);
    expect(screen.getByText('vor 3 Tagen')).toBeTruthy();
  });

  it('writes a relative bare date as whole calendar days from today, moving up to weeks, months and years', () => {
    const { container } = render(
      <ActivityFeed
        payload={{
          render: {},
          data: {
            items: [
              item('today', '2026-11-04'),
              item('yesterday', '2026-11-03'),
              item('tomorrow', '2026-11-05'),
              item('in three days', '2026-11-07'),
              item('six days ago', '2026-10-29'),
              item('a week ago', '2026-10-28'),
              item('a month ago', '2026-10-03'),
              item('a year ago', '2025-11-10'),
            ],
          },
        }}
      />,
    );
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual([
      'todaytoday',
      'yesterdayyesterday',
      'tomorrowtomorrow',
      'in three daysin 3 days',
      'six days ago6 days ago',
      'a week agolast week',
      'a month agolast month',
      'a year agolast year',
    ]);
  });

  it('counts a relative bare date from the date of the host zone, west of UTC too', () => {
    // 03:00 UTC on Nov 4 is still the evening of Nov 3 in Los Angeles: there Nov 3 is today and Nov 4 tomorrow.
    vi.stubEnv('TZ', 'America/Los_Angeles');
    try {
      vi.setSystemTime(new Date('2026-11-04T03:00:00Z'));
      const { container } = render(<ActivityFeed payload={{ render: {}, data: { items: [item('a', '2026-11-03'), item('b', '2026-11-04'), item('c', '2026-11-02')] } }} />);
      expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['atoday', 'btomorrow', 'cyesterday']);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('moves a relative date-time up a unit when its rounded count reaches the next unit', () => {
    const { container } = render(
      <ActivityFeed
        payload={{
          render: {},
          data: {
            items: [
              item('59.7 minutes', '2026-11-04T11:00:20Z'),
              item('6.6 days', '2026-10-28T21:36:00Z'),
              item('360 days', '2025-11-09T12:00:00Z'),
              item('23.6 hours ahead', '2026-11-05T11:36:00Z'),
            ],
          },
        }}
      />,
    );
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['59.7 minutes1 hour ago', '6.6 dayslast week', '360 dayslast year', '23.6 hours aheadtomorrow']);
  });

  it('draws an absolute date-time in the host zone, with its time of day', () => {
    // 23:05 UTC on Nov 1 is 3:05 PM PST in Los Angeles; the bare date of the same day stays Nov 1 there.
    vi.stubEnv('TZ', 'America/Los_Angeles');
    try {
      render(<ActivityFeed payload={{ render: { time_style: 'absolute' }, data: { items: [item('a date-time', '2026-11-01T23:05:00Z'), item('a date', '2026-11-01')] } }} />);
      expect(screen.getByText('Nov 1, 2026, 3:05 PM')).toBeTruthy();
      expect(screen.getByText('Nov 1, 2026')).toBeTruthy();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('starts over at the first page when the page size changes and the items stay', () => {
    const items = Array.from({ length: 12 }, (_, index) => item(`t${index}`, '2026-11-01'));
    const { container, rerender } = render(<ActivityFeed payload={{ render: { page_size: 4 }, data: { items } }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(container.querySelectorAll('ul > li')).toHaveLength(8);
    rerender(<ActivityFeed payload={{ render: { page_size: 3 }, data: { items } }} />);
    expect(container.querySelectorAll('ul > li')).toHaveLength(3);
  });

  it('shows more items on Show more, in delivered order, and hides the button when everything is shown', () => {
    const items = Array.from({ length: 12 }, (_, index) => item(`t${index}`, '2026-11-01'));
    const { container } = render(<ActivityFeed payload={{ render: { page_size: 5 }, data: { items } }} />);
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['t03 days ago', 't13 days ago', 't23 days ago', 't33 days ago', 't43 days ago']);
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['t03 days ago', 't13 days ago', 't23 days ago', 't33 days ago', 't43 days ago', 't53 days ago', 't63 days ago', 't73 days ago', 't83 days ago', 't93 days ago']);
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toHaveLength(12);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('moves the focus to the first item each Show more reveals: its link, or the item itself', () => {
    const items = Array.from({ length: 12 }, (_, index) => item(`t${index}`, '2026-11-01', index === 5 ? { href: '/pulls/5' } : {}));
    const { container } = render(<ActivityFeed payload={{ render: { page_size: 5 }, data: { items } }} />);
    const rows = () => [...container.querySelectorAll('ul > li')];
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(document.activeElement).toBe(screen.getByRole('link', { name: 't5' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    // The button is gone after the last page; the focus stays in the list, on the first item it revealed.
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
    expect(document.activeElement).toBe(rows()[10]);
    expect(rows()[10].getAttribute('tabindex')).toBe('-1');
  });

  it('names its list for assistive technology', () => {
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('a', '2026-11-01')] } }} />);
    expect(screen.getByRole('list', { name: 'Activity' })).toBeTruthy();
  });

  it('pages by 10 without a page_size, and starts over when new data arrives', () => {
    const items = (prefix: string) => Array.from({ length: 12 }, (_, index) => item(`${prefix}${index}`, '2026-11-01'));
    const { container, rerender } = render(<ActivityFeed payload={{ render: {}, data: { items: items('a') } }} />);
    expect(container.querySelectorAll('ul > li')).toHaveLength(10);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(container.querySelectorAll('ul > li')).toHaveLength(12);
    rerender(<ActivityFeed payload={{ render: {}, data: { items: items('b') } }} />);
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['b03 days ago', 'b13 days ago', 'b23 days ago', 'b33 days ago', 'b43 days ago', 'b53 days ago', 'b63 days ago', 'b73 days ago', 'b83 days ago', 'b93 days ago']);
    expect(screen.getByRole('button', { name: 'Show more' })).toBeTruthy();
  });

  it('marks an item of each tone beside its title, and names the tone in text for assistive technology', () => {
    const { container } = render(
      <ActivityFeed
        payload={{
          render: {},
          data: {
            items: [
              item('open', '2026-11-01', { tone: 'info' }),
              item('blocked', '2026-11-01', { tone: 'warning' }),
              item('passed', '2026-11-01', { tone: 'success' }),
              item('failed', '2026-11-01', { tone: 'danger' }),
              item('plain', '2026-11-01'),
            ],
          },
        }}
      />,
    );
    const rows = [...container.querySelectorAll('ul > li')];
    // The relative times are all "3 days ago" (the items share one time), so each row reads mark meaning, title, time.
    expect(rows.map((row) => row.textContent)).toEqual(['Info: open3 days ago', 'Warning: blocked3 days ago', 'Success: passed3 days ago', 'Error: failed3 days ago', 'plain3 days ago']);
    // The mark is a named-in-text icon, never colour alone: an svg beside the title of a toned item, none without a tone.
    expect(rows.map((row) => row.querySelector('svg') !== null)).toEqual([true, true, true, true, false]);
  });

  it('draws an item of the neutral tone with no mark, like an item without a tone', () => {
    const { container } = render(
      <ActivityFeed
        payload={{
          render: {},
          data: { items: [item('open', '2026-11-01', { tone: 'info' }), item('queued', '2026-11-01', { tone: 'neutral' }), item('plain', '2026-11-01')] } }}
        />,
    );
    // The neutral tone carries no mark: its row draws its title and its time, and no mark beside the title.
    const rows = [...container.querySelectorAll('ul > li')];
    expect(rows.map((row) => row.querySelector('svg') !== null)).toEqual([true, false, false]);
    expect(rows[1].textContent).toContain('queued');
    expect(rows[1].querySelector('time')).not.toBeNull();
  });

  it('draws no tone mark when the render turns the tones off', () => {
    const { container } = render(
      <ActivityFeed payload={{ render: { show_tone: false }, data: { items: [item('open', '2026-11-01', { tone: 'info' }), item('plain', '2026-11-01')] } }} />,
    );
    expect([...container.querySelectorAll('ul > li')].map((row) => row.textContent)).toEqual(['open3 days ago', 'plain3 days ago']);
    expect(container.querySelector('svg')).toBeNull();
  });

  it('takes its wordings from the texts', () => {
    const texts: WidgetTexts = { ...DEFAULT_WIDGET_TEXTS, feed: { name: 'Aktivität', showMore: 'Mehr anzeigen', tone: { neutral: 'Neutral', success: 'Erfolg', warning: 'Warnung', danger: 'Kritisch', info: 'Info' } } };
    const { container } = render(
      <ActivityFeed payload={{ render: { page_size: 3 }, data: { items: [item('a', '2026-11-01', { tone: 'warning' }), ...Array.from({ length: 3 }, (_, index) => item(`t${index}`, '2026-11-01'))] } }} locale="de" texts={texts} />,
    );
    expect(screen.getByText('Warnung:', { exact: false })).toBeTruthy();
    expect(container.querySelector('ul > li')!.textContent).toMatch(/^Warnung: /);
    fireEvent.click(screen.getByRole('button', { name: 'Mehr anzeigen' }));
    expect(container.querySelectorAll('ul > li')).toHaveLength(4);
  });

  it('makes a title a link to its target, and a refused target plain text', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <ActivityFeed
        payload={{
          render: {},
          data: {
            items: [
              item('REQ-1 in api', '2026-11-01', { href: '/pulls/1' }),
              item('REQ-2 in web', '2026-11-01', { href: 'https://example.org/pulls/2' }),
              item('REQ-3 in ops', '2026-11-01', { href: 'javascript:alert(1)' }),
              item('REQ-4 in ui', '2026-11-01'),
            ],
          },
        }}
      />,
    );
    expect(screen.getByRole('link', { name: 'REQ-1 in api' }).getAttribute('href')).toBe('/pulls/1');
    expect(screen.getByRole('link', { name: 'REQ-2 in web (opens in a new tab)' }).getAttribute('target')).toBe('_blank');
    expect(screen.getAllByRole('link')).toHaveLength(2);
    expect(screen.getByText('REQ-3 in ops')).toBeTruthy();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('shows the empty state for no items', () => {
    render(<ActivityFeed payload={{ ...ACTIVITY_FEED_SAMPLE, data: { items: [] } }} />);
    expect(screen.getByText('No data to show')).toBeTruthy();
  });

  it('shows its cannot-be-shown state without data', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: {} }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
  });

  it('fails its cell naming the item whose time is neither an ISO 8601 date-time nor a YYYY-MM-DD date', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('first', '2026-11-01'), item('second', 'Monday'), item('third', '2026-11-02')] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] activity_feed: data.items[1] needs an ISO 8601 date-time or a YYYY-MM-DD date as its time');
  });

  it('fails its cell naming the item whose date the calendar does not have', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('first', '2026-02-30')] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] activity_feed: data.items[0] needs an ISO 8601 date-time or a YYYY-MM-DD date as its time');
  });

  it('shows the items of the years 0000 to 0099, a date-time and a bare date, as the years they name', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: { time_style: 'absolute' }, data: { items: [item('first', '0099-12-31T10:00:00Z'), item('second', '0099-12-30'), item('third', '0045-06-01'), item('fourth', '0000-01-01'), item('fifth', '0001-01-01')] } }} />);
    expect(screen.queryByText('This widget cannot be shown')).toBeNull();
    expect(error).not.toHaveBeenCalled();
    expect(screen.getByText('first')).toBeTruthy();
    expect(screen.getByText('second')).toBeTruthy();
    // A bare date reads in UTC, so its text holds in any zone; the year 0 writes its era, 1 BC, so it does not read
    // as the year 1 beside it.
    const dates = Object.fromEntries([...document.querySelectorAll('time')].map((time) => [time.getAttribute('datetime'), time.textContent]));
    expect(dates['0099-12-30']).toBe('Dec 30, 99');
    expect(dates['0045-06-01']).toBe('Jun 1, 45');
    expect(dates['0000-01-01']).toBe('Jan 1, 1 BC');
    expect(dates['0001-01-01']).toBe('Jan 1, 1');
    expect(document.body.textContent).not.toMatch(/19\d\d/);
  });

  it('fails its cell naming the item whose date-time is on a day the calendar does not have', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('first', '2026-02-28T10:00:00Z'), item('second', '2026-02-30T10:00:00Z')] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] activity_feed: data.items[1] needs an ISO 8601 date-time or a YYYY-MM-DD date as its time');
  });

  it('fails its cell naming the item whose date-time has hour 24, which would read as the next day', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('first', '2026-11-04T23:59Z'), item('second', '2026-11-04T24:00Z')] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] activity_feed: data.items[1] needs an ISO 8601 date-time or a YYYY-MM-DD date as its time');
  });

  it('reads a date-time whose offset is written as +hhmm or +hh, with the minus forms, as that instant', () => {
    // Hong Kong stands 8 hours east of UTC: 10:00+0200 and 10:00+02 are 08:00 UTC, 4 PM there; 10:00-0530 is 15:30 UTC.
    vi.stubEnv('TZ', 'Asia/Hong_Kong');
    try {
      render(
        <ActivityFeed
          payload={{
            render: { time_style: 'absolute' },
            data: {
              items: [
                item('with minutes', '2026-11-04T10:00:00+0200'),
                item('hours alone', '2026-11-04T10:00:00+02'),
                item('minus with minutes', '2026-11-04T10:00:00-0530'),
                item('the colon form', '2026-11-04T10:00:00+02:00'),
              ],
            },
          }}
        />,
      );
      expect([...document.querySelectorAll('time')].map((time) => time.textContent)).toEqual([
        'Nov 4, 2026, 4:00 PM',
        'Nov 4, 2026, 4:00 PM',
        'Nov 4, 2026, 11:30 PM',
        'Nov 4, 2026, 4:00 PM',
      ]);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('writes the time element datetime with the offset as +hh:mm, from +hh and +hhmm', () => {
    render(
      <ActivityFeed
        payload={{
          render: { time_style: 'absolute' },
          data: { items: [item('hours alone', '2026-11-04T10:00:00+02'), item('with minutes', '2026-11-04T10:00:00+0200')] },
        }}
      />,
    );
    expect([...document.querySelectorAll('time')].map((time) => time.getAttribute('datetime'))).toEqual([
      '2026-11-04T10:00:00+02:00',
      '2026-11-04T10:00:00+02:00',
    ]);
  });

  it.each(['2026-11-04T10:00:00+2', '2026-11-04T10:00:00+020'])('fails its cell naming the item whose offset %s is none of the forms it takes', (time) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('first', time)] } }} />);
    expect(screen.getByText('This widget cannot be shown')).toBeTruthy();
    expect(error).toHaveBeenCalledWith('[widget] activity_feed: data.items[0] needs an ISO 8601 date-time or a YYYY-MM-DD date as its time');
  });

  it('draws with a locale that is not a BCP-47 tag, without throwing', () => {
    render(<ActivityFeed payload={{ render: {}, data: { items: [item('a', '2026-11-01T12:00:00Z')] } }} locale="pt_BR" />);
    expect(screen.getByText('a')).toBeTruthy();
  });
});
