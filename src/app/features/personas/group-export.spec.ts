import { describe, expect, it } from 'vitest';
import { fileSlug, groupSheets, groupTsv, moneyDecimal, sheetSafeText, type ExportableGroup } from './group-export';

const data: ExportableGroup = {
  group: { name: 'Asado en Pucón', date: '2026-11-20', currency: 'CLP' },
  participants: [
    { id: 'a', name: 'Ana' },
    { id: 'b', name: 'Beto' },
  ],
  expenses: [
    {
      id: 'e1',
      description: 'Carne\tparrilla',
      date: '2026-11-20',
      payerId: 'a',
      mode: 'items',
      subtotal: '20000',
      tipPercent: 10,
      tip: '2000',
      total: '22000',
      items: [{ description: 'Lomo', quantity: 2, unitPrice: '10000', amount: '20000', participantIds: ['a', 'b'] }],
      shares: [
        { participantId: 'a', consumption: '10000', tip: '1000' },
        { participantId: 'b', consumption: '10000', tip: '1000' },
      ],
    },
  ],
  settlements: [{ fromId: 'b', toId: 'a', amount: '5000', date: '2026-11-21', confirmed: false }],
  totalSpent: '22000',
  balances: [
    { participantId: 'a', paid: '22000', owed: '11000', balance: '11000' },
    { participantId: 'b', paid: '0', owed: '11000', balance: '-11000' },
  ],
  transfers: [{ fromId: 'b', toId: 'a', amount: '11000' }],
};

describe('exportar grupo', () => {
  it('montos sin separador de miles, con los decimales de la moneda', () => {
    expect(moneyDecimal('1234567', 'CLP')).toBe('1234567');
    expect(moneyDecimal('1299', 'USD')).toBe('12.99');
    expect(moneyDecimal('-5', 'USD')).toBe('-0.05');
  });

  it('nombre de archivo sin tildes ni símbolos', () => {
    expect(fileSlug('Asado en Pucón / 2026')).toBe('asado-en-pucon-2026');
    expect(fileSlug('¡¡!!', 'grupo')).toBe('grupo');
    expect(fileSlug('¡¡!!')).toBe('archivo');
  });

  it('arma Resumen, Gastos (con lo de cada uno), Ítems y Pagos', () => {
    const sheets = groupSheets(data);
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Resumen', 'Gastos', 'Ítems', 'Pagos']);
    const gastos = sheets[1]!.rows;
    expect(gastos[0]).toEqual(['Fecha', 'Descripción', 'Pagó', 'Cómo se divide', 'Subtotal', 'Propina', 'Total', 'Ana', 'Beto']);
    expect(gastos[1]!.slice(-2)).toEqual([{ money: '11000' }, { money: '11000' }]);
    expect(sheets[3]!.rows[1]).toEqual(['2026-11-21', 'Beto', 'Ana', { money: '5000' }, 'Por confirmar']);
  });

  it('sin ítems ni pagos, solo Resumen y Gastos', () => {
    const sheets = groupSheets({ ...data, expenses: [{ ...data.expenses[0]!, items: [] }], settlements: [] });
    expect(sheets.map((sheet) => sheet.name)).toEqual(['Resumen', 'Gastos']);
  });

  it('texto para pegar en Google Sheets: tabulaciones, sin tabs dentro de las celdas', () => {
    const tsv = groupTsv(data);
    expect(tsv).toContain('Beto\tAna\t11000');
    expect(tsv).toContain('Carne parrilla');
    expect(tsv.split('\n')[0]).toBe('RESUMEN');
    expect(groupTsv({ ...data, group: { ...data.group, currency: 'USD' } }, ',')).toContain('Beto\tAna\t110,00');
  });

  it('el texto que parece fórmula se pega como texto; los montos negativos no se tocan', () => {
    expect(sheetSafeText('=HYPERLINK("x")')).toBe('\'=HYPERLINK("x")');
    expect(sheetSafeText('+56 9')).toBe("'+56 9");
    expect(sheetSafeText(' -1')).toBe("' -1");
    expect(sheetSafeText('@hola')).toBe("'@hola");
    expect(sheetSafeText('Asado')).toBe('Asado');
    const tricky: ExportableGroup = {
      ...data,
      participants: [
        { id: 'a', name: '=Ana' },
        { id: 'b', name: 'Beto' },
      ],
      expenses: [{ ...data.expenses[0]!, description: '@cmd' }],
    };
    const tsv = groupTsv(tricky);
    expect(tsv).toContain("'=Ana");
    expect(tsv).toContain("'@cmd");
    expect(tsv).not.toMatch(/(^|\t)=Ana/m);
    // Saldo negativo de Beto: sigue siendo número.
    expect(tsv).toMatch(/\t-11000(\t|$)/m);
  });
});
