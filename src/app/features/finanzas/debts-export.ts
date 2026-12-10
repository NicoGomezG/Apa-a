// Excel de deudas: de una persona (todo lo que se deben, con abonos y cuotas) o de todas.
// Incluye lo pagado, para revisar la historia completa. Se arma en el navegador.

import { formatDay } from '../../core/format/format';
import { downloadXlsx, fileSlug, money, type Cell, type Sheet } from '../../shared/export/spreadsheet';
import { personBalances, personKey } from './debts.overview';
import { daysWithoutPayment, planProgress } from './deudas';
import type { Debt, DebtsOverview, GroupDebt } from './finance.models';

/** De quién es cada fila: una persona (`key` = `personKey`) o todas (null). */
export interface DebtExportScope {
  key: string | null;
  today: string;
  /** Nombre como se ve en la lista; si falta, el de la deuda más reciente. */
  name?: string;
}

const STATUS = { pending: 'Pendiente', paid: 'Pagada' } as const;

/** "Te debe" / "Le debes" para una persona; "Me debe" / "Le debo" en la planilla de todos. */
function directionLabel(direction: Debt['direction'], single: boolean): string {
  if (direction === 'owed_to_me') return single ? 'Te debe' : 'Me debe';
  return single ? 'Le debes' : 'Le debo';
}

const debtTitle = (debt: Debt) => debt.description?.trim() || `Deuda del ${formatDay(debt.date, true)}`;

function quotaState(item: { amount: string; paid: string; dueDate: string }, today: string): string {
  if (item.paid === item.amount) return 'Pagada';
  if (item.dueDate < today) return 'Atrasada';
  return item.paid !== '0' ? 'Parcial' : 'Por pagar';
}

/** Personas con alguna deuda (pendiente o pagada), con su nombre. */
export function debtPeople(overview: DebtsOverview): { key: string; name: string }[] {
  const people = new Map<string, string>();
  for (const item of [...overview.debts, ...overview.groups]) {
    const key = personKey(item.contactId, item.personName);
    if (!people.has(key)) people.set(key, item.personName);
  }
  return [...people].map(([key, name]) => ({ key, name })).sort((a, b) => a.name.localeCompare(b.name, 'es'));
}

/** Hojas de la planilla: Resumen, Deudas, Abonos, Cuotas y Gastos compartidos (las dos últimas si hay). */
export function debtSheets(overview: DebtsOverview, scope: DebtExportScope): Sheet[] {
  const single = scope.key !== null;
  const mine = <T extends Debt | GroupDebt>(item: T) => !single || personKey(item.contactId, item.personName) === scope.key;
  const debts = overview.debts.filter(mine).sort((a, b) => a.date.localeCompare(b.date));
  const groups = overview.groups.filter(mine).sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''));
  const withPerson = (row: Cell[], name: string): Cell[] => (single ? row : [name, ...row]);
  const personHeader = (row: Cell[]): Cell[] => (single ? row : ['Persona', ...row]);

  // Resumen: lo pendiente en pesos (las deudas en otra moneda van al valor del día).
  const balances = personBalances({ debts, groups });
  const missing = [...debts.filter((d) => d.status === 'pending' && d.pendingClp === null), ...groups.filter((g) => g.status === 'pending' && g.pendingClp === null)].length;
  const name = single ? (scope.name ?? debts.at(-1)?.personName ?? groups.at(-1)?.personName ?? '') : null;
  const summary: Cell[][] = [
    ...(single ? [['Persona', name] as Cell[]] : []),
    ['Generado el', formatDay(scope.today, true)],
    [],
    ['Persona', 'Te debe (CLP)', 'Le debes (CLP)', 'Saldo (CLP)', 'Pendientes'],
    ...balances.map((p) => [p.name, money(p.owedToMe), money(p.iOwe), money(p.net), String(p.count)] as Cell[]),
    ...(balances.length === 0 ? [['Sin deudas pendientes.'] as Cell[]] : []),
    [],
    ['Saldo positivo: te deben a ti. Negativo: debes tú. Las deudas en dólares o euros se suman en pesos al valor del día.'],
    ...(missing > 0 ? [[`${missing} deuda(s) en otra moneda no suman: no hay tipo de cambio disponible.`] as Cell[]] : []),
  ];

  const debtRows: Cell[][] = [
    personHeader(['Sentido', 'Detalle', 'Desde', 'Moneda', 'Monto', 'Pagado', 'Pendiente', 'Estado', 'Cuotas', 'Próxima cuota', 'Cuotas atrasadas', 'Días sin pagar', 'Pagada el']),
    ...debts.map((debt) => {
      const plan = planProgress(debt, scope.today);
      return withPerson(
        [
          directionLabel(debt.direction, single),
          debtTitle(debt),
          debt.date,
          debt.currency,
          money(debt.amount, debt.currency),
          money(debt.paid, debt.currency),
          money(debt.pending, debt.currency),
          STATUS[debt.status],
          plan ? `${plan.paidCount} de ${plan.total}` : null,
          plan?.next ? plan.next.dueDate : null,
          plan ? String(plan.overdue) : null,
          debt.status === 'pending' ? String(daysWithoutPayment(debt, scope.today)) : null,
          debt.paidAt,
        ],
        debt.personName,
      );
    }),
  ];

  const payments = debts
    .flatMap((debt) => debt.payments.map((payment) => ({ debt, payment })))
    .sort((a, b) => a.payment.date.localeCompare(b.payment.date));
  const paymentRows: Cell[][] = [
    personHeader(['Fecha', 'Deuda', 'Sentido', 'Moneda', 'Monto']),
    ...payments.map(({ debt, payment }) =>
      withPerson([payment.date, debtTitle(debt), directionLabel(debt.direction, single), debt.currency, money(payment.amount, debt.currency)], debt.personName),
    ),
  ];
  if (payments.length === 0) paymentRows.push(['Sin abonos.']);

  const sheets: Sheet[] = [
    { name: 'Resumen', rows: summary },
    { name: 'Deudas', rows: debts.length > 0 ? debtRows : [...debtRows, ['Sin deudas anotadas a mano.']] },
    { name: 'Abonos', rows: paymentRows },
  ];

  const quotas = debts.flatMap((debt) => (debt.schedule ?? []).map((item) => ({ debt, item })));
  if (quotas.length > 0) {
    sheets.push({
      name: 'Cuotas',
      rows: [
        personHeader(['Deuda', 'Cuota', 'Vence', 'Moneda', 'Monto', 'Pagado', 'Falta', 'Estado']),
        ...quotas.map(({ debt, item }) =>
          withPerson(
            [
              debtTitle(debt),
              `${item.number} de ${debt.schedule!.length}`,
              item.dueDate,
              debt.currency,
              money(item.amount, debt.currency),
              money(item.paid, debt.currency),
              money(BigInt(item.amount) - BigInt(item.paid), debt.currency),
              quotaState(item, scope.today),
            ],
            debt.personName,
          ),
        ),
      ],
    });
  }

  if (groups.length > 0) {
    sheets.push({
      name: 'Gastos compartidos',
      rows: [
        personHeader(['Grupo', 'Fecha', 'Sentido', 'Moneda', 'Monto', 'Estado']),
        ...groups.map((group) =>
          withPerson(
            [
              group.groupName,
              group.date,
              directionLabel(group.direction, single),
              group.currency,
              money(group.amount, group.currency),
              group.status === 'pending' ? 'Pendiente' : 'Saldado (lo que se pagaron)',
            ],
            group.personName,
          ),
        ),
      ],
    });
  }
  return sheets;
}

/** Descarga el Excel de una persona (o de todas con `key` null). */
export async function downloadDebtsXlsx(overview: DebtsOverview, scope: DebtExportScope): Promise<void> {
  const file = scope.key === null ? `deudas-${scope.today}.xlsx` : `deudas-${fileSlug(scope.name ?? '', 'persona')}-${scope.today}.xlsx`;
  await downloadXlsx(file, debtSheets(overview, scope));
}
