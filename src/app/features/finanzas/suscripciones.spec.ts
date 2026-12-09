import { describe, expect, it } from 'vitest';
import { addMonthsTo } from '../../core/format/format';
import type { Frequency } from './finance.models';
import { nextCharge } from './suscripciones';

/** Versión anterior (recorre mes a mes desde el inicio): la nueva tiene que dar lo mismo. */
function slowNextCharge(startDate: string, frequency: Frequency, today: string): string {
  if (startDate >= today) return startDate;
  const day = Number(startDate.slice(8, 10));
  const step = frequency === 'yearly' ? 12 : 1;
  let month = startDate.slice(0, 7);
  for (let i = 0; i < 1200; i += 1) {
    month = addMonthsTo(month, step);
    const [y, m] = month.split('-').map(Number) as [number, number];
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const candidate = `${month}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
    if (candidate >= today) return candidate;
  }
  return startDate;
}

describe('próximo cobro de una suscripción', () => {
  it('casos conocidos', () => {
    expect(nextCharge('2026-01-31', 'monthly', '2026-11-25')).toBe('2026-11-30');
    expect(nextCharge('2026-01-31', 'monthly', '2027-02-01')).toBe('2027-02-28');
    expect(nextCharge('2026-03-15', 'yearly', '2026-11-25')).toBe('2027-03-15');
    expect(nextCharge('2024-02-29', 'yearly', '2025-03-01')).toBe('2026-02-28');
    expect(nextCharge('2027-01-10', 'monthly', '2026-11-25')).toBe('2027-01-10');
    expect(nextCharge('2026-11-25', 'monthly', '2026-11-25')).toBe('2026-11-25');
  });

  it('da lo mismo que recorrer mes a mes desde el inicio', () => {
    const starts = ['2015-01-31', '2020-02-29', '2023-06-15', '2025-12-01', '2026-10-30', '2026-11-26'];
    const todays = ['2026-11-01', '2026-11-25', '2026-11-30', '2026-12-31', '2027-02-28', '2028-02-29'];
    for (const start of starts) {
      for (const today of todays) {
        for (const frequency of ['monthly', 'yearly'] as const) {
          expect(nextCharge(start, frequency, today), `${start} ${frequency} ${today}`).toBe(slowNextCharge(start, frequency, today));
        }
      }
    }
  });
});
