import { describe, expect, it } from 'vitest';
import { signedAmount, totalsByCurrency } from './movimientos';

describe('signo al editar un movimiento', () => {
  it('gasto en negativo e ingreso en positivo, aunque se cambie el tipo', () => {
    expect(signedAmount('income', 50000n, -50000n)).toBe(50000n);
    expect(signedAmount('expense', 50000n, 50000n)).toBe(-50000n);
    expect(signedAmount('expense', -50000n, -50000n)).toBe(-50000n);
  });

  it('traspasos y pagos de tarjeta mantienen si salía o entraba', () => {
    expect(signedAmount('transfer', 1000n, -500n)).toBe(-1000n);
    expect(signedAmount('card_payment', 1000n, 500n)).toBe(1000n);
  });
});

describe('totales de movimientos', () => {
  it('separa por moneda y no cuenta traspasos', () => {
    expect(
      totalsByCurrency([
        { kind: 'expense', amount: '-10000', currency: 'CLP' },
        { kind: 'expense', amount: '-1299', currency: 'USD' },
        { kind: 'income', amount: '500000', currency: 'CLP' },
        { kind: 'transfer', amount: '-20000', currency: 'CLP' },
      ]),
    ).toEqual([
      { currency: 'CLP', spent: 10000n, income: 500000n, hasIncome: true },
      { currency: 'USD', spent: 1299n, income: 0n, hasIncome: false },
    ]);
  });
});
