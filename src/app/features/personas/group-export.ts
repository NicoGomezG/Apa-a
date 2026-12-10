// Exportar un grupo de gastos a Excel (.xlsx) o a Google Sheets (copiar y pegar).
// Todo se arma en el navegador: el grupo nunca se envía a un servicio externo.

import { formatDay } from '../../core/format/format';
import { downloadXlsx, fileSlug, isMoney, money, moneyDecimal, type Cell, type Sheet } from '../../shared/export/spreadsheet';
import { SPLIT_MODE_LABELS, type Balance, type Expense, type Transfer } from './people.models';

/** Lo mínimo de un grupo (propio o compartido contigo) para exportarlo. */
export interface ExportableGroup {
  group: { name: string; date: string | null; currency: string };
  participants: { id: string; name: string }[];
  expenses: Omit<Expense, 'groupId'>[];
  settlements: { fromId: string; toId: string; amount: string; date: string; confirmed?: boolean }[];
  totalSpent: string;
  balances: Balance[];
  transfers: Transfer[];
}

export { fileSlug, isMoney, moneyDecimal, type Cell, type MoneyCell, type Sheet } from '../../shared/export/spreadsheet';

/** Hojas del grupo: Resumen (saldos y quién paga a quién), Gastos (con lo de cada persona), Ítems y Pagos. */
export function groupSheets(data: ExportableGroup): Sheet[] {
  const { group, participants } = data;
  const names = new Map(participants.map((p) => [p.id, p.name]));
  const name = (id: string) => names.get(id) ?? '—';

  const summary: Cell[][] = [
    ['Grupo', group.name],
    ['Fecha', group.date ? formatDay(group.date, true) : null],
    ['Moneda', group.currency],
    ['Total gastado', money(data.totalSpent)],
    [],
    ['Persona', 'Pagó', 'Consumió', 'Saldo'],
    ...participants.map((p) => {
      const balance = data.balances.find((item) => item.participantId === p.id);
      return [p.name, money(balance?.paid ?? '0'), money(balance?.owed ?? '0'), money(balance?.balance ?? '0')];
    }),
    [],
    ['Quién le paga a quién'],
    ...(data.transfers.length === 0
      ? [['Todos están al día.']]
      : [['De', 'A', 'Monto'], ...data.transfers.map((t) => [name(t.fromId), name(t.toId), money(t.amount)])]),
  ];

  const expenses: Cell[][] = [
    ['Fecha', 'Descripción', 'Pagó', 'Cómo se divide', 'Subtotal', 'Propina', 'Total', ...participants.map((p) => p.name)],
    ...[...data.expenses]
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((expense) => {
        const shares = new Map(expense.shares.map((s) => [s.participantId, BigInt(s.consumption) + BigInt(s.tip)]));
        return [
          expense.date,
          expense.description,
          name(expense.payerId),
          SPLIT_MODE_LABELS[expense.mode],
          money(expense.subtotal),
          money(expense.tip),
          money(expense.total),
          ...participants.map((p) => (shares.has(p.id) ? money(shares.get(p.id)!) : null)),
        ];
      }),
  ];

  const sheets: Sheet[] = [
    { name: 'Resumen', rows: summary },
    { name: 'Gastos', rows: expenses },
  ];

  const itemRows = data.expenses
    .filter((expense) => expense.items.length > 0)
    .flatMap((expense) =>
      expense.items.map((item) => [
        expense.description,
        item.description,
        String(item.quantity),
        money(item.unitPrice),
        money(item.amount),
        item.participantIds.map(name).join(', '),
      ]),
    );
  if (itemRows.length > 0) {
    sheets.push({ name: 'Ítems', rows: [['Gasto', 'Ítem', 'Cantidad', 'Precio unitario', 'Total', 'Quiénes'], ...itemRows] });
  }

  if (data.settlements.length > 0) {
    sheets.push({
      name: 'Pagos',
      rows: [
        ['Fecha', 'De', 'A', 'Monto', 'Estado'],
        ...[...data.settlements]
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((s) => [s.date, name(s.fromId), name(s.toId), money(s.amount), s.confirmed === false ? 'Por confirmar' : 'Confirmado']),
      ],
    });
  }
  return sheets;
}

/**
 * Texto que Google Sheets tomaría como fórmula al pegarlo (empieza con =, +, - o @, aunque sea tras
 * espacios): se le antepone un apóstrofo para que quede como texto. Solo para texto, nunca montos.
 */
export function sheetSafeText(value: string): string {
  return /^\s*[=+\-@]/.test(value) ? `'${value}` : value;
}

/**
 * Todas las hojas una debajo de otra, separadas por tabulaciones, para pegar en Google Sheets.
 * Los montos van sin separador de miles y con el separador decimal del navegador.
 */
export function groupTsv(data: ExportableGroup, decimalSeparator = ','): string {
  const currency = data.group.currency;
  const text = (cell: Cell) => {
    if (cell === null) return '';
    if (isMoney(cell)) return moneyDecimal(cell.money, currency).replace('.', decimalSeparator);
    return sheetSafeText(cell.replace(/[\t\r\n]+/g, ' '));
  };
  return groupSheets(data)
    .map((sheet) => [[sheet.name.toUpperCase()], ...sheet.rows].map((row) => row.map(text).join('\t')).join('\n'))
    .join('\n\n');
}

/** Separador decimal del idioma del navegador (Google Sheets suele usar el mismo). */
export function browserDecimalSeparator(): string {
  const part = new Intl.NumberFormat(navigator.language).formatToParts(1.5).find((item) => item.type === 'decimal');
  return part?.value ?? ',';
}

/** Arma el .xlsx del grupo y lo descarga. */
export async function downloadGroupXlsx(data: ExportableGroup): Promise<void> {
  await downloadXlsx(`gastos-${fileSlug(data.group.name, 'grupo')}.xlsx`, groupSheets(data), data.group.currency);
}
