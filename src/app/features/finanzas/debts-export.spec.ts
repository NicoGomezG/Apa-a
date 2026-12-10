import { describe, expect, it } from 'vitest';
import { debtPeople, debtSheets } from './debts-export';
import type { Debt, DebtsOverview, GroupDebt } from './finance.models';

const debt = (data: Partial<Debt>): Debt => ({
  id: 'd1',
  direction: 'owed_to_me',
  contactId: null,
  personName: 'Pedro',
  description: 'Entradas',
  amount: '30000',
  currency: 'CLP',
  date: '2026-10-01',
  installments: null,
  firstDueDate: null,
  schedule: null,
  payments: [],
  paid: '0',
  pending: '30000',
  status: 'pending',
  lastPaymentDate: null,
  paidAt: null,
  pendingClp: '30000',
  ...data,
});

const group = (data: Partial<GroupDebt>): GroupDebt => ({
  key: 'g',
  groupId: 'g1',
  groupName: 'Asado',
  groupDate: '2026-11-01',
  shared: false,
  direction: 'i_owe',
  personName: 'Pedro',
  contactId: null,
  amount: '5000',
  currency: 'CLP',
  status: 'pending',
  date: '2026-11-01',
  pendingClp: '5000',
  ...data,
});

const overview: DebtsOverview = {
  debts: [
    debt({
      id: 'a',
      payments: [{ id: 'p1', amount: '10000', date: '2026-11-15' }],
      paid: '10000',
      pending: '20000',
      pendingClp: '20000',
      lastPaymentDate: '2026-11-15',
      installments: 3,
      firstDueDate: '2026-11-01',
      schedule: [
        { number: 1, dueDate: '2026-11-01', amount: '10000', paid: '10000' },
        { number: 2, dueDate: '2026-12-01', amount: '10000', paid: '0' },
        { number: 3, dueDate: '2027-01-01', amount: '10000', paid: '0' },
      ],
    }),
    debt({ id: 'b', personName: 'pedro', description: null, status: 'paid', paid: '1000', pending: '0', amount: '1000', pendingClp: '0', paidAt: '2026-09-02', date: '2026-09-01' }),
    debt({ id: 'c', personName: 'Ana', contactId: 'c1', direction: 'i_owe', amount: '900', paid: '0', pending: '900', currency: 'USD', pendingClp: '850000' }),
  ],
  groups: [group({})],
};

const rowsOf = (sheets: ReturnType<typeof debtSheets>, name: string) => sheets.find((sheet) => sheet.name === name)?.rows ?? [];

describe('Excel de deudas', () => {
  it('lista a todas las personas con deudas, también las ya pagadas', () => {
    expect(debtPeople(overview).map((person) => person.key)).toEqual(['c1', 'nombre:pedro']);
  });

  it('por persona: solo lo suyo, con lo pagado, abonos, cuotas y gastos compartidos', () => {
    const sheets = debtSheets(overview, { key: 'nombre:pedro', today: '2026-12-10', name: 'Pedro' });
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Resumen', 'Deudas', 'Abonos', 'Cuotas', 'Gastos compartidos']);

    const deudas = rowsOf(sheets, 'Deudas');
    expect(deudas).toHaveLength(3); // encabezado + 2 deudas de Pedro (la pagada incluida)
    expect(deudas[2]).toEqual([
      'Te debe', 'Entradas', '2026-10-01', 'CLP',
      { money: '30000', currency: 'CLP' }, { money: '10000', currency: 'CLP' }, { money: '20000', currency: 'CLP' },
      'Pendiente', '1 de 3', '2026-12-01', '1', '25', null,
    ]);
    // Ordenadas por fecha: primero la ya pagada (sin descripción).
    expect(String(deudas[1]![1])).toMatch(/^Deuda del 1 /);
    expect(deudas[1]![7]).toBe('Pagada');
    expect(deudas[1]![12]).toBe('2026-09-02');

    expect(rowsOf(sheets, 'Abonos')[1]).toEqual(['2026-11-15', 'Entradas', 'Te debe', 'CLP', { money: '10000', currency: 'CLP' }]);
    expect(rowsOf(sheets, 'Cuotas').slice(1).map((row) => row.at(-1))).toEqual(['Pagada', 'Atrasada', 'Por pagar']);
    expect(rowsOf(sheets, 'Gastos compartidos')[1]).toEqual(['Asado', '2026-11-01', 'Le debes', 'CLP', { money: '5000', currency: 'CLP' }, 'Pendiente']);

    // Resumen en pesos: te debe 20.000, le debes 5.000 → saldo 15.000.
    const resumen = rowsOf(sheets, 'Resumen');
    expect(resumen[0]).toEqual(['Persona', 'Pedro']);
    const pedro = resumen.find((row) => row[0] === 'Pedro' && row.length === 5)!;
    expect(pedro.slice(1, 4)).toEqual([{ money: '20000' }, { money: '5000' }, { money: '15000' }]);
  });

  it('de todos: agrega la columna Persona y no repite Cuotas si nadie tiene', () => {
    const sheets = debtSheets({ debts: [overview.debts[2]!], groups: [] }, { key: null, today: '2026-12-10' });
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Resumen', 'Deudas', 'Abonos']);
    expect(rowsOf(sheets, 'Resumen')[0]![0]).toBe('Generado el');
    const deudas = rowsOf(sheets, 'Deudas');
    expect(deudas[0]![0]).toBe('Persona');
    expect(deudas[1]!.slice(0, 2)).toEqual(['Ana', 'Le debo']);
    expect(deudas[1]![5]).toEqual({ money: '900', currency: 'USD' });
    expect(rowsOf(sheets, 'Abonos')[1]).toEqual(['Sin abonos.']);
  });
});
