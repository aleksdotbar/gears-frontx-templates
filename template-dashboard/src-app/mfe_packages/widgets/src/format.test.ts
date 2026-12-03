import { describe, expect, it } from 'vitest';

import { formatValue } from './format';

/** 90 seconds as this runtime's ICU data writes it in English, so the test holds on any ICU version. */
const NINETY_SECONDS = new Intl.NumberFormat('en', { style: 'unit', unit: 'second' }).format(90);

describe('formatValue', () => {
  it('formats a plain number for the host language', () => {
    expect(formatValue(1234.5, undefined, 'en')).toBe('1,234.5');
    expect(formatValue(1234.5, undefined, 'de')).toBe('1.234,5');
  });

  it('formats percent and duration values for the host language', () => {
    expect(formatValue(0.25, { value_type: 'percent' }, 'en')).toBe('25%');
    expect(formatValue(90, { value_type: 'duration', unit: 's' }, 'en')).toBe(NINETY_SECONDS);
  });

  it('formats a currency value for the host language', () => {
    // Expected texts come from this runtime's ICU data, so the test holds on any ICU version.
    expect(formatValue(1234.5, { value_type: 'currency', currency: 'EUR' }, 'en')).toBe(new Intl.NumberFormat('en', { style: 'currency', currency: 'EUR' }).format(1234.5));
    expect(formatValue(1234.5, { value_type: 'currency', currency: 'EUR' }, 'de')).toBe(new Intl.NumberFormat('de', { style: 'currency', currency: 'EUR' }).format(1234.5));
    expect(formatValue(1234.5, { value_type: 'currency', currency: 'USD' }, 'en')).toBe('$1,234.50');
  });

  it('shows exactly decimals fraction digits for a number and a percent', () => {
    expect(formatValue(1234.567, { value_type: 'number', decimals: 0 }, 'en')).toBe('1,235');
    expect(formatValue(1234.5, { value_type: 'number', decimals: 2 }, 'en')).toBe('1,234.50');
    expect(formatValue(0.12345, { value_type: 'percent', decimals: 0 }, 'en')).toBe('12%');
    expect(formatValue(0.125, { value_type: 'percent', decimals: 2 }, 'en')).toBe('12.50%');
    expect(formatValue(1234.5, { value_type: 'currency', currency: 'USD', decimals: 0 }, 'en')).toBe('$1,235');
  });

  it('writes a value that shows as zero with no sign', () => {
    expect(formatValue(-0.004, { value_type: 'number', decimals: 2 }, 'en')).toBe('0.00');
  });

  it('writes the unit label after a number, joined by a no-break space', () => {
    expect(formatValue(1234, { value_type: 'number', unit_label: 'lines' }, 'en')).toBe('1,234 lines');
    expect(formatValue(1234.5, { value_type: 'number', unit_label: 'lines', decimals: 2 }, 'de')).toBe('1.234,50 lines');
  });

  it('keeps compact notation with a currency, decimals and a unit label', () => {
    expect(formatValue(1_234_000, { value_type: 'currency', currency: 'USD' }, 'en', 'compact')).toBe('$1.2M');
    expect(formatValue(1_234_000, { value_type: 'number', decimals: 2 }, 'en', 'compact')).toBe('1.23M');
    expect(formatValue(0.5, { value_type: 'percent', decimals: 1 }, 'en', 'compact')).toBe('50.0%');
    expect(formatValue(12_300, { value_type: 'number', unit_label: 'PRs' }, 'en', 'compact')).toBe('12K PRs');
  });

  it.each<[number, 'ms' | 's' | 'min' | 'h' | 'd', string]>([
    [52, 'h', '2d 4h'],
    [48, 'h', '2d'],
    [200, 'min', '3h 20m'],
    [45, 's', '45s'],
    [120, 'ms', '120ms'],
    [1.5, 'd', '1d 12h'],
    [90, 's', '1m 30s'],
    [45.4, 's', '45s'],
    [59.6, 's', '1m'],
    [23.996, 'h', '1d'],
    [999.6, 'ms', '1s'],
    [0.4, 'ms', '0ms'],
    [-0.4, 'ms', '0ms'],
    [0, 'h', '0h'],
    [0, 'min', '0m'],
    [-52, 'h', '-2d 4h'],
    [3_600_000, 'ms', '1h'],
    [86_400, 's', '1d'],
    [1000, 'd', '1000d'],
    [1234.5, 'd', '1234d 12h'],
    [-30_000, 'h', '-1250d'],
  ])('writes %d %s as the compound duration %s', (value, unit, text) => {
    expect(formatValue(value, { value_type: 'duration', unit, compound: true }, 'en')).toBe(text);
  });

  it('writes the parts of a compound duration without a group separator in every host language', () => {
    for (const locale of ['en', 'de', 'fr', 'hi']) {
      const text = formatValue(1234, { value_type: 'duration', unit: 'd', compound: true }, locale);
      expect(text, `no separator in ${locale}: ${text}`).toMatch(/^1234\D/);
    }
  });

  it('writes a compound duration with the narrow units and the unit list of the host language', () => {
    const narrow = (unit: string, amount: number) => new Intl.NumberFormat('de', { style: 'unit', unit, unitDisplay: 'narrow' }).format(amount);
    const list = new Intl.ListFormat('de', { type: 'unit', style: 'narrow' }).format([narrow('day', 2), narrow('hour', 4)]);
    expect(formatValue(52, { value_type: 'duration', unit: 'h', compound: true }, 'de')).toBe(list);
    expect(formatValue(52, { value_type: 'duration', unit: 'h', compound: true }, 'pt_BR')).toBe('2d 4h');
  });

  it('writes a compound duration in parts in compact notation too, and a duration that is not compound in its unit', () => {
    const fiftyTwoHours = new Intl.NumberFormat('en', { style: 'unit', unit: 'hour' }).format(52);
    expect(formatValue(52, { value_type: 'duration', unit: 'h', compound: true }, 'en', 'compact')).toBe('2d 4h');
    expect(formatValue(52, { value_type: 'duration', unit: 'h' }, 'en')).toBe(fiftyTwoHours);
    expect(formatValue(52, { value_type: 'duration', unit: 'h', compound: false }, 'en')).toBe(fiftyTwoHours);
  });

  it.each<[number, 'd' | 'h' | 'min' | 's', 'd' | 'h' | 'min' | 's', string]>([
    [16_078.517, 'h', 'h', '16,078h 31m'],
    [52, 'h', 'h', '52h'],
    [52.4, 'h', 'h', '52h 24m'],
    [23.996, 'h', 'h', '24h'],
    [0.5, 'h', 'h', '30m'],
    [0.2525, 'h', 'h', '15m'],
    [0.0149, 'h', 'h', '1m'],
    [0.004, 'h', 'h', '0m'],
    [0, 'h', 'h', '0m'],
    [-52.4, 'h', 'h', '-52h 24m'],
    [-0.5, 'h', 'h', '-30m'],
    [3000, 'min', 'h', '50h'],
    [1.5, 'd', 'h', '36h'],
    [200, 'min', 'min', '200m'],
    [1234.5, 'd', 'd', '1,234d 12h'],
    [0.01, 'd', 'd', '0h'],
  ])('writes %d %s from %s as only that part and the next, rounded to the next: %s', (value, unit, from, text) => {
    expect(formatValue(value, { value_type: 'duration', unit, compound: true, compound_from: from }, 'en')).toBe(text);
  });

  it.each<[number, 'd' | 'h' | 'min' | 's', 'd' | 'h' | 'min' | 's', string]>([
    [52, 'h', 'h', '52h'],
    [16078.5, 'h', 'h', '16,078h 30m'],
    [0.5, 'h', 'h', '30m'],
    [400, 's', 'h', '6m 40s'],
    [45, 's', 'h', '45s'],
    [983_640, 's', 'h', '273h 14m'],
    [2.5, 'd', 'h', '60h'],
    [0.25, 's', 'h', '250ms'],
    [-90, 'min', 'h', '-1h 30m'],
    [100_000, 's', 'min', '1,666m 40s'],
  ])('writes %d %s with compound_max %s as its two largest parts, the largest no larger than that part: %s', (value, unit, max, text) => {
    expect(formatValue(value, { value_type: 'duration', unit, compound: true, compound_max: max }, 'en')).toBe(text);
  });

  it('writes a compound duration whose milliseconds overflow in its own unit', () => {
    expect(formatValue(1e305, { value_type: 'duration', unit: 'd', compound: true }, 'en')).toBe(formatValue(1e305, { value_type: 'duration', unit: 'd' }, 'en'));
  });

  it('formats a number for a locale that is not a BCP-47 tag like en, without throwing', () => {
    // The locale property is a free string, so the host can deliver "pt_BR", which every Intl
    // constructor rejects with a RangeError; the widget still draws, with the English wording.
    expect(formatValue(1234.5, undefined, 'pt_BR')).toBe('1,234.5');
    expect(formatValue(0.25, { value_type: 'percent' }, 'pt_BR')).toBe('25%');
    expect(formatValue(90, { value_type: 'duration', unit: 's' }, 'pt_BR')).toBe(NINETY_SECONDS);
  });
});
