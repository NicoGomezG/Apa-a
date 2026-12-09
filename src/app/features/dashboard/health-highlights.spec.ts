import { describe, expect, it } from 'vitest';
import type { HealthVisit } from '../salud/salud.models';
import type { HealthTracker, HealthTrackerEvent } from '../salud/trackers.models';
import { healthHighlights, mainHealthTab } from './health-highlights';

const medication = (data: Partial<HealthTracker> = {}): HealthTracker => ({
  id: 'm1',
  kind: 'medication',
  name: 'Amoxicilina',
  everyDays: null,
  everyHours: 8,
  startTime: '08:00',
  startDate: '2026-12-01',
  endDate: '2026-12-07',
  notes: null,
  createdAt: '2026-12-01T12:00:00Z',
  events: [],
  ...data,
});

const taken = (doseNumber: number, kind: HealthTrackerEvent['kind'] = 'taken'): HealthTrackerEvent => ({
  id: `e${doseNumber}`,
  kind,
  day: null,
  doseNumber,
  createdAt: '2026-12-01T12:00:00Z',
});

const control = (data: Partial<HealthVisit> = {}): HealthVisit => ({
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

describe('Inicio → Salud', () => {
  it('la toma sin marcar de anoche sigue después de medianoche, con su día', () => {
    // Tomas 08, 16, 00: la de las 16:00 del 2 (n.º 4) quedó sin marcar; ahora es el 3 a la 01:00.
    const med = medication({ events: [taken(0), taken(1), taken(2), taken(3), taken(5)] });
    const [item] = healthHighlights([med], [], { day: '2026-12-03', minute: 60 });
    expect(item).toMatchObject({ detail: 'Por marcar: Ayer 16:00', urgent: true, vista: 'remedios' });
  });

  it('la última toma de un tratamiento terminado aparece dentro de 24 h', () => {
    const marked = Array.from({ length: 19 }, (_, number) => taken(number));
    const [item] = healthHighlights([medication({ events: marked })], [], { day: '2026-12-08', minute: 9 * 60 });
    expect(item?.detail).toBe('Por marcar: Ayer 16:00');
  });

  it('no dice "Hoy 16:00" si esa toma ya se omitió por adelantado', () => {
    const med = medication({ events: [taken(0), taken(1, 'skipped')] });
    const [item] = healthHighlights([med], [], { day: '2026-12-01', minute: 9 * 60 });
    expect(item?.detail).toBe('Mañana a las 00:00');
  });

  it('cada fila lleva a su pestaña, y "Ver salud" a la de la más urgente', () => {
    const items = healthHighlights([], [control()], { day: '2026-12-01', minute: 9 * 60 });
    expect(items[0]).toMatchObject({ label: 'Control de Oftalmología', vista: null });
    expect(mainHealthTab(items)).toBeNull();

    const mixed = healthHighlights([medication()], [control()], { day: '2026-12-01', minute: 9 * 60 });
    expect(mixed.map((item) => item.vista)).toEqual(['remedios', null]);
    expect(mainHealthTab(mixed)).toBe('remedios');
    expect(mainHealthTab([])).toBeNull();
  });
});
