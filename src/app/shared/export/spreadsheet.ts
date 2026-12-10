// Planillas armadas en el navegador (nunca pasan por un servicio externo).
// Los montos viajan en unidad mínima como texto y se escriben como número solo al final.

import { currencyExponent } from '../../core/format/format';

/** Monto en unidad mínima; sin `currency` usa la moneda por defecto de la planilla. */
export interface MoneyCell {
  money: string;
  currency?: string;
}
export type Cell = string | MoneyCell | null;
export interface Sheet {
  /** Excel acepta hasta 31 caracteres. */
  name: string;
  rows: Cell[][];
}

export const money = (value: string | bigint, currency?: string): MoneyCell =>
  currency ? { money: String(value), currency } : { money: String(value) };
export const isMoney = (cell: Cell): cell is MoneyCell => typeof cell === 'object' && cell !== null;

/** Unidad mínima → texto decimal sin separador de miles ("1299" USD → "12.99"). */
export function moneyDecimal(minor: string, currency: string): string {
  const exponent = currencyExponent(currency);
  const value = BigInt(minor);
  const abs = value < 0n ? -value : value;
  const divisor = 10n ** BigInt(exponent);
  const fraction = exponent > 0 ? `.${(abs % divisor).toString().padStart(exponent, '0')}` : '';
  return `${value < 0n ? '-' : ''}${abs / divisor}${fraction}`;
}

/** Nombre de archivo seguro: "Viaje a Pucón 2026" → "viaje-a-pucon-2026". */
export function fileSlug(name: string, fallback = 'archivo'): string {
  const slug = name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

/** Formato de número de Excel según los decimales de la moneda. */
export function moneyFormat(currency: string): string {
  const exponent = currencyExponent(currency);
  return exponent > 0 ? `#,##0.${'0'.repeat(exponent)}` : '#,##0';
}

/** Arma el .xlsx (SheetJS, carga diferida) y lo descarga. */
export async function downloadXlsx(fileName: string, sheets: Sheet[], defaultCurrency = 'CLP'): Promise<void> {
  const XLSX = await import('xlsx');
  const workbook = XLSX.utils.book_new();
  for (const sheet of sheets) {
    const currencyOf = (cell: MoneyCell) => cell.currency ?? defaultCurrency;
    const rows = sheet.rows.map((row) => row.map((cell) => (isMoney(cell) ? Number(moneyDecimal(cell.money, currencyOf(cell))) : cell)));
    const worksheet = XLSX.utils.aoa_to_sheet(rows);
    sheet.rows.forEach((row, r) =>
      row.forEach((cell, c) => {
        const target = worksheet[XLSX.utils.encode_cell({ r, c })];
        if (isMoney(cell) && target) target.z = moneyFormat(currencyOf(cell));
      }),
    );
    const widest = Math.max(1, ...sheet.rows.map((row) => row.length));
    worksheet['!cols'] = Array.from({ length: widest }, (_, c) => ({
      wch: Math.min(40, Math.max(10, ...sheet.rows.map((row) => (typeof row[c] === 'string' ? (row[c] as string).length + 2 : 12)))),
    }));
    XLSX.utils.book_append_sheet(workbook, worksheet, sheet.name.slice(0, 31));
  }
  XLSX.writeFile(workbook, fileName);
}
