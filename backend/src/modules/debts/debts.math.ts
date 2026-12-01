import { addMonths } from '../health/health.routes.js';

/** Cuotas permitidas en un plan de pago de una deuda. */
export const MIN_INSTALLMENTS = 2;
export const MAX_INSTALLMENTS = 60;

export interface DebtInstallment {
  /** 1..N */
  number: number;
  /** Vencimiento ('YYYY-MM-DD'): la primera cuota + (n − 1) meses. */
  dueDate: string;
  amount: bigint;
  /** Cuánto de esta cuota cubren los abonos (se aplican en orden). */
  paid: bigint;
}

/**
 * Plan de cuotas mensuales: todas iguales salvo la última, que se lleva el resto
 * (total − (N−1)×cuota, igual que las cuotas de tarjeta). Los abonos cubren las cuotas en orden.
 */
export function installmentSchedule(amount: bigint, count: number, firstDueDate: string, paidTotal: bigint): DebtInstallment[] {
  const base = amount / BigInt(count);
  let left = paidTotal;
  return Array.from({ length: count }, (_, index) => {
    const quota = index === count - 1 ? amount - base * BigInt(count - 1) : base;
    const paid = left >= quota ? quota : left > 0n ? left : 0n;
    left -= paid;
    return { number: index + 1, dueDate: addMonths(firstDueDate, index), amount: quota, paid };
  });
}
