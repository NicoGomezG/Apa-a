import { describe, expect, it } from 'vitest';
import {
  addMonths,
  controlStatus,
  daysBetween,
  editVisitPayload,
  effectiveFilter,
  type HealthVisit,
  type HealthVisitPayload,
  pendingControls,
  relativeDays,
} from './salud.models';

const visit = (data: Partial<HealthVisit>): HealthVisit => ({
  id: 'v1',
  specialty: 'Oftalmología',
  professional: null,
  place: null,
  visitDate: '2026-06-10',
  repeatMonths: 6,
  nextDate: '2026-12-10',
  nextDone: false,
  notes: null,
  createdAt: '2026-06-10T12:00:00Z',
  ...data,
});

describe('addMonths (mismos casos que el backend)', () => {
  it('suma meses y ajusta al último día cuando el mes es más corto', () => {
    expect(addMonths('2026-06-10', 6)).toBe('2026-12-10');
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-11-15', 12)).toBe('2027-11-15');
  });
});

describe('estado de un control', () => {
  it('atrasado, se acerca (30 días o menos) o al día', () => {
    expect(controlStatus('2026-11-30', '2026-12-01')).toBe('late');
    expect(controlStatus('2026-12-01', '2026-12-01')).toBe('soon');
    expect(controlStatus('2026-12-31', '2026-12-01')).toBe('soon');
    expect(controlStatus('2027-01-01', '2026-12-01')).toBe('ok');
  });

  it('cuenta días y los dice en palabras', () => {
    expect(daysBetween('2026-12-01', '2026-12-10')).toBe(9);
    expect(daysBetween('2026-12-01', '2026-11-28')).toBe(-3);
    expect(relativeDays(0)).toBe('hoy');
    expect(relativeDays(1)).toBe('mañana');
    expect(relativeDays(9)).toBe('en 9 días');
    expect(relativeDays(-3)).toBe('hace 3 días');
  });
});

describe('pendingControls', () => {
  it('solo los que tienen fecha y no están hechos, del más próximo al más lejano', () => {
    const list = pendingControls([
      visit({ id: 'a', nextDate: '2027-03-01' }),
      visit({ id: 'b', nextDate: '2026-12-10' }),
      visit({ id: 'c', nextDate: null }),
      visit({ id: 'd', nextDate: '2026-12-05', nextDone: true }),
    ]);
    expect(list.map((item) => item.id)).toEqual(['b', 'a']);
  });
});

describe('editar una consulta', () => {
  const payload = (data: Partial<HealthVisitPayload>): HealthVisitPayload => ({
    specialty: 'Oftalmología',
    professional: '',
    place: '',
    visitDate: '2026-06-11',
    repeatMonths: 6,
    notes: '',
    ...data,
  });

  it('no manda el control si no cambió (no reabre uno cumplido)', () => {
    const done = visit({ nextDone: true });
    const changes = editVisitPayload(done, payload({}));
    expect(changes).not.toHaveProperty('repeatMonths');
    expect(changes).not.toHaveProperty('nextDate');
    expect(changes.visitDate).toBe('2026-06-11');

    const manual = visit({ repeatMonths: null, nextDate: '2026-09-01' });
    expect(editVisitPayload(manual, payload({ repeatMonths: null, nextDate: '2026-09-01' }))).not.toHaveProperty('nextDate');
  });

  it('sí lo manda si cambió "repetir en" o la fecha del control', () => {
    expect(editVisitPayload(visit({}), payload({ repeatMonths: 12 }))).toMatchObject({ repeatMonths: 12 });
    expect(editVisitPayload(visit({}), payload({ repeatMonths: null, nextDate: '2027-01-15' }))).toMatchObject({
      repeatMonths: null,
      nextDate: '2027-01-15',
    });
  });
});

describe('filtro del historial', () => {
  it('vuelve a "todas" si la especialidad ya no está', () => {
    expect(effectiveFilter('Pediatría', ['Oftalmología', 'Pediatría'])).toBe('Pediatría');
    expect(effectiveFilter('Pediatría', ['Oftalmología'])).toBe('');
    expect(effectiveFilter('', ['Oftalmología'])).toBe('');
  });
});
