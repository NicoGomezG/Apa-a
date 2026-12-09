import { describe, expect, it } from 'vitest';
import {
  daysBetween,
  daysLabel,
  daysWithoutPayment,
  debtUpdateBody,
  isLateRow,
  planProgress,
  resolvePlan,
  splitInstallments,
} from './deudas';

describe('deudas', () => {
  it('cuenta los días entre fechas, también entre meses y años', () => {
    expect(daysBetween('2026-11-01', '2026-11-27')).toBe(26);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-03-01', '2026-03-31')).toBe(30); // cambio de horario no afecta (UTC)
  });

  it('días sin pagar: desde el último pago o, si no hay, desde que empezó', () => {
    expect(daysWithoutPayment({ date: '2026-10-01', lastPaymentDate: null }, '2026-11-27')).toBe(57);
    expect(daysWithoutPayment({ date: '2026-10-01', lastPaymentDate: '2026-11-20' }, '2026-11-27')).toBe(7);
    expect(daysWithoutPayment({ date: '2026-11-28', lastPaymentDate: null }, '2026-11-27')).toBe(0);
  });

  it('etiqueta de días', () => {
    expect(daysLabel(0)).toBe('Hoy');
    expect(daysLabel(1)).toBe('1 día');
    expect(daysLabel(1200)).toBe('1.200 días');
  });

  it('vista previa de cuotas: iguales y la última con el resto (como el servidor)', () => {
    expect(splitInstallments(100_000n, 3)).toEqual({ quota: 33_333n, last: 33_334n });
    expect(splitInstallments(90_000n, 3)).toEqual({ quota: 30_000n, last: 30_000n });
    expect(splitInstallments(90_000n, 1)).toBeNull();
    expect(splitInstallments(2n, 3)).toBeNull();
  });

  it('plan del formulario: total o valor de cuota, y cuotas ya pagadas', () => {
    const base = { amount: 30_000n, count: 4, paid: 0, dueDate: '2026-12-10', date: '2026-12-01', today: '2026-12-01' };
    expect(resolvePlan({ ...base, mode: 'total' })).toEqual({ amount: 30_000n, firstDueDate: '2026-12-10', date: '2026-12-01' });
    // Con el valor de la cuota, el total es cuota × N.
    expect(resolvePlan({ ...base, mode: 'quota' })).toEqual({ amount: 120_000n, firstDueDate: '2026-12-10', date: '2026-12-01' });
    // Voy en la cuota 3 (2 pagadas): la primera venció 2 meses antes y la deuda parte ahí.
    expect(resolvePlan({ ...base, mode: 'quota', paid: 2 })).toEqual({ amount: 120_000n, firstDueDate: '2026-10-10', date: '2026-10-10' });
    // Si la próxima vence en más de un mes, la última "pagada" sería futura.
    expect(resolvePlan({ ...base, mode: 'quota', paid: 2, dueDate: '2027-01-10' })).toHaveProperty('error');
    expect(resolvePlan({ ...base, mode: 'quota', paid: 4 })).toHaveProperty('error');
    expect(resolvePlan({ ...base, mode: 'total', dueDate: '2026-11-30' })).toHaveProperty('error');
    expect(resolvePlan({ ...base, mode: 'total', amount: 3n })).toHaveProperty('error');
  });

  it('avance del plan: pagadas, la que toca y atrasadas', () => {
    const schedule = [
      { number: 1, dueDate: '2026-10-05', amount: '30000', paid: '30000' },
      { number: 2, dueDate: '2026-11-05', amount: '30000', paid: '10000' },
      { number: 3, dueDate: '2026-12-05', amount: '30000', paid: '0' },
    ];
    expect(planProgress({ schedule }, '2026-11-27')).toEqual({
      total: 3,
      paidCount: 1,
      next: { number: 2, dueDate: '2026-11-05', remaining: 20_000n },
      overdue: 1,
    });
    // El día del vencimiento todavía no está atrasada.
    expect(planProgress({ schedule }, '2026-11-05')?.overdue).toBe(0);
    expect(planProgress({ schedule: null }, '2026-11-27')).toBeNull();
  });
});

describe('editar una deuda', () => {
  const payload = {
    direction: 'owed_to_me' as const,
    contactId: null as string | null,
    personName: 'Pedro' as string | null,
    description: null,
    amount: '45000',
    currency: 'CLP',
    date: '2026-10-01',
    installments: null,
    firstDueDate: null,
  };

  it('con contacto no manda personName (el servidor usa el nombre del contacto)', () => {
    const body = debtUpdateBody({ ...payload, contactId: 'c1', personName: null });
    expect(body).not.toHaveProperty('personName');
    expect(body).toMatchObject({ contactId: 'c1', amount: '45000' });
    expect(body).not.toHaveProperty('direction');
    expect(body).not.toHaveProperty('currency');
  });

  it('sin contacto manda el nombre escrito', () => {
    expect(debtUpdateBody(payload)).toMatchObject({ contactId: null, personName: 'Pedro' });
  });
});

describe('días sin pagar en rojo', () => {
  const plan = { total: 3, paidCount: 1, next: null, overdue: 0 };

  it('sin plan: desde los 30 días', () => {
    expect(isLateRow({ days: 29, plan: null }, 30)).toBe(false);
    expect(isLateRow({ days: 30, plan: null }, 30)).toBe(true);
  });

  it('con plan al día no se marca, aunque pasen muchos días', () => {
    expect(isLateRow({ days: 90, plan }, 30)).toBe(false);
  });
});
