import { describe, expect, it } from 'vitest';
import {
  addDays,
  doseAt,
  doseCount,
  dosesOn,
  everyHoursLabel,
  type HealthTracker,
  type HealthTrackerEvent,
  doseLabel,
  localNow,
  medicationPhase,
  nextDose,
  pendingDoses,
  proposedFirstDose,
  shiftEndDate,
  replacementView,
  treatmentDay,
} from './trackers.models';

const tracker = (data: Partial<HealthTracker>): HealthTracker => ({
  id: 't1',
  kind: 'replacement',
  name: 'Lentes de contacto mensuales',
  everyDays: 30,
  everyHours: null,
  startTime: null,
  startDate: '2026-11-01',
  endDate: null,
  notes: null,
  createdAt: '2026-11-01T12:00:00Z',
  events: [],
  ...data,
});

const event = (data: Partial<HealthTrackerEvent>): HealthTrackerEvent => ({
  id: `e${Math.random()}`,
  kind: 'changed',
  day: null,
  doseNumber: null,
  createdAt: '2026-11-01T12:00:00Z',
  ...data,
});

const medication = (data: Partial<HealthTracker> = {}) =>
  tracker({
    kind: 'medication',
    name: 'Amoxicilina',
    everyDays: null,
    everyHours: 8,
    startTime: '08:00',
    startDate: '2026-12-01',
    endDate: '2026-12-07',
    ...data,
  });

describe('recambios', () => {
  it('cuenta desde el inicio si no hay cambios, y desde el último cambio si lo hay', () => {
    const fresh = replacementView(tracker({}), '2026-11-20');
    expect(fresh).toMatchObject({ lastChange: null, since: '2026-11-01', nextChange: '2026-12-01', daysLeft: 11, status: 'ok' });

    const changed = tracker({ events: [event({ day: '2026-11-10' }), event({ day: '2026-11-25' })] });
    expect(replacementView(changed, '2026-11-27')).toMatchObject({ since: '2026-11-25', nextChange: '2026-12-25', daysLeft: 28 });
  });

  it('avisa cuando se acerca, toca hoy o está atrasado', () => {
    const lenses = tracker({});
    expect(replacementView(lenses, '2026-11-28').status).toBe('soon');
    expect(replacementView(lenses, '2026-12-01').status).toBe('due');
    expect(replacementView(lenses, '2026-12-04')).toMatchObject({ status: 'late', daysLeft: -3, progress: 1 });
    expect(replacementView(lenses, '2026-10-30').status).toBe('notStarted');
    // Un recambio diario no queda siempre en "se acerca".
    expect(replacementView(tracker({ everyDays: 1 }), '2026-11-01').status).toBe('ok');
  });
});

describe('medicamentos', () => {
  it('ubica cada toma en su día y hora, cruzando la medianoche', () => {
    const med = medication();
    expect(doseAt(med, 0)).toEqual({ day: '2026-12-01', minute: 480 });
    expect(doseAt(med, 2)).toEqual({ day: '2026-12-02', minute: 0 });
    expect(doseAt(med, 19)).toEqual({ day: '2026-12-07', minute: 960 });
    expect(doseCount(med)).toBe(20);
    expect(doseCount(medication({ endDate: null }))).toBeNull();
  });

  it('lista las tomas del día con su estado', () => {
    const med = medication({ events: [event({ kind: 'taken', doseNumber: 2 }), event({ kind: 'skipped', doseNumber: 3 })] });
    const doses = dosesOn(med, '2026-12-02', { day: '2026-12-02', minute: 17 * 60 });
    expect(doses.map((dose) => [dose.number, dose.time, dose.status])).toEqual([
      [2, '00:00', 'taken'],
      [3, '08:00', 'skipped'],
      [4, '16:00', 'due'],
    ]);
    // El primer día parte a la hora de inicio; el último termina en la última toma.
    expect(dosesOn(med, '2026-12-01', { day: '2026-12-01', minute: 0 }).map((dose) => dose.time)).toEqual(['08:00', '16:00']);
    expect(dosesOn(med, '2026-12-07', { day: '2026-12-01', minute: 0 }).map((dose) => dose.status)).toEqual(['upcoming', 'upcoming', 'upcoming']);
    expect(dosesOn(med, '2026-12-08', { day: '2026-12-08', minute: 0 })).toEqual([]);
    expect(dosesOn(med, '2026-11-30', { day: '2026-11-30', minute: 0 })).toEqual([]);
  });

  it('con intervalos que no dividen el día, las horas van corriendo', () => {
    const med = medication({ everyHours: 10, startTime: '20:00', endDate: null });
    expect(dosesOn(med, '2026-12-02', { day: '2026-12-02', minute: 0 }).map((dose) => dose.time)).toEqual(['06:00', '16:00']);
  });

  it('próxima toma y fase del tratamiento', () => {
    const med = medication();
    expect(nextDose(med, { day: '2026-12-01', minute: 9 * 60 })).toMatchObject({ number: 1, time: '16:00' });
    expect(nextDose(med, { day: '2026-11-30', minute: 0 })).toMatchObject({ number: 0, day: '2026-12-01' });
    expect(nextDose(med, { day: '2026-12-07', minute: 17 * 60 })).toBeNull();
    expect(medicationPhase(med, '2026-11-30')).toBe('notStarted');
    expect(medicationPhase(med, '2026-12-07')).toBe('active');
    expect(medicationPhase(med, '2026-12-08')).toBe('finished');
    expect(treatmentDay(med, '2026-12-03')).toEqual({ day: 3, of: 7 });
    expect(everyHoursLabel(8)).toBe('Cada 8 horas');
    expect(everyHoursLabel(24)).toBe('Una vez al día');
    expect(everyHoursLabel(48)).toBe('Cada 2 días');
  });
});

describe('tomas por marcar y próxima toma', () => {
  it('las tomas sin marcar de las últimas 24 h siguen apareciendo después de medianoche', () => {
    // Cada 8 h desde las 08:00: la de las 16:00 del día 2 quedó sin marcar; ahora es el 3 a las 01:00.
    const med = medication({ events: [event({ kind: 'taken', doseNumber: 3 }), event({ kind: 'taken', doseNumber: 5 })] });
    const pending = pendingDoses(med, { day: '2026-12-03', minute: 60 });
    expect(pending.map((dose) => [dose.number, dose.day, dose.time])).toEqual([[4, '2026-12-02', '16:00']]);
    expect(doseLabel(pending[0]!, '2026-12-03')).toBe('Ayer 16:00');
    // Pasadas las 24 h ya no.
    expect(pendingDoses(med, { day: '2026-12-03', minute: 16 * 60 + 1 }).map((dose) => dose.number)).toEqual([6, 7]);
  });

  it('la última toma de un tratamiento terminado se puede marcar dentro de 24 h', () => {
    const med = medication(); // última: 7 dic 16:00 (n.º 19)
    expect(medicationPhase(med, '2026-12-08')).toBe('finished');
    expect(pendingDoses(med, { day: '2026-12-08', minute: 7 * 60 }).map((dose) => dose.number)).toEqual([18, 19]);
    expect(pendingDoses(med, { day: '2026-12-08', minute: 9 * 60 }).map((dose) => dose.number)).toEqual([19]);
    expect(pendingDoses(med, { day: '2026-12-08', minute: 17 * 60 })).toEqual([]);
  });

  it('la próxima toma se salta las que ya se marcaron por adelantado', () => {
    const med = medication({ events: [event({ kind: 'skipped', doseNumber: 1 })] });
    expect(nextDose(med, { day: '2026-12-01', minute: 9 * 60 })).toMatchObject({ number: 2, day: '2026-12-02', time: '00:00' });
    const allMarked = medication({ events: [event({ kind: 'skipped', doseNumber: 19 })] });
    expect(nextDose(allMarked, { day: '2026-12-07', minute: 9 * 60 })).toBeNull();
  });

  it('etiqueta la toma con el día', () => {
    expect(doseLabel({ day: '2026-12-03', time: '08:00' }, '2026-12-03')).toBe('Hoy 08:00');
    expect(doseLabel({ day: '2026-12-03', time: '08:00' }, '2026-12-03', false)).toBe('08:00');
    expect(doseLabel({ day: '2026-12-04', time: '06:00' }, '2026-12-03')).toBe('Mañana 06:00');
  });
});

describe('formulario de medicamento', () => {
  it('propone la próxima hora en punto, o las 08:00 de mañana a las 23:xx', () => {
    expect(proposedFirstDose({ day: '2026-12-01', minute: 14 * 60 + 20 })).toEqual({ startDate: '2026-12-01', startTime: '15:00' });
    expect(proposedFirstDose({ day: '2026-12-01', minute: 22 * 60 + 59 })).toEqual({ startDate: '2026-12-01', startTime: '23:00' });
    expect(proposedFirstDose({ day: '2026-12-31', minute: 23 * 60 + 5 })).toEqual({ startDate: '2027-01-01', startTime: '08:00' });
  });

  it('mover "Desde" corre el término y mantiene la duración', () => {
    expect(shiftEndDate('2026-12-01', '2026-12-07', '2026-12-03')).toBe('2026-12-09');
    expect(shiftEndDate('2026-12-01', '', '2026-12-03')).toBe('');
    expect(shiftEndDate('2026-12-05', '2026-12-01', '2026-12-03')).toBe('2026-12-01');
  });
});

describe('fechas', () => {
  it('suma días y lee la hora local de una zona', () => {
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
    expect(localNow('America/Santiago', new Date('2026-12-01T15:30:00Z'))).toEqual({ day: '2026-12-01', minute: 12 * 60 + 30 });
    expect(localNow('America/Santiago', new Date('2026-12-02T02:10:00Z'))).toEqual({ day: '2026-12-01', minute: 23 * 60 + 10 });
  });
});
