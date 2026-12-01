import { describe, expect, it } from 'vitest';
import { installmentSchedule } from './debts.math.js';

describe('installmentSchedule', () => {
  it('cuotas iguales y la última se lleva el resto', () => {
    const plan = installmentSchedule(100_000n, 3, '2026-12-05', 0n);
    expect(plan.map((item) => item.amount)).toEqual([33_333n, 33_333n, 33_334n]);
    expect(plan.map((item) => item.dueDate)).toEqual(['2026-12-05', '2027-01-05', '2027-02-05']);
    expect(plan.reduce((sum, item) => sum + item.amount, 0n)).toBe(100_000n);
  });

  it('fin de mes: se ajusta al último día sin correr las siguientes', () => {
    const plan = installmentSchedule(30n, 3, '2027-01-31', 0n);
    expect(plan.map((item) => item.dueDate)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
  });

  it('los abonos cubren las cuotas en orden, también a medias', () => {
    const plan = installmentSchedule(90_000n, 3, '2026-12-01', 40_000n);
    expect(plan.map((item) => item.paid)).toEqual([30_000n, 10_000n, 0n]);
    expect(installmentSchedule(90_000n, 3, '2026-12-01', 90_000n).every((item) => item.paid === item.amount)).toBe(true);
  });
});
