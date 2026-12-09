import { formatDay } from '../../core/format/format';
import { daysBetween, type HealthVisit, pendingControls, relativeDays, SOON_DAYS } from '../salud/salud.models';
import {
  doseLabel,
  type HealthTracker,
  nextDose,
  pendingDoses,
  REPLACEMENT_SOON_DAYS,
  replacementIcon,
  replacementView,
  timeToMinute,
} from '../salud/trackers.models';

/** Pestaña de Salud a la que lleva cada fila: consultas (null) o remedios y recambios. */
export type HealthTab = 'remedios' | null;

/** Lo próximo de Salud para Inicio: tomas por marcar, recambios que tocan y controles cercanos. */
export interface HealthHighlight {
  key: string;
  icon: string;
  label: string;
  detail: string;
  /** Rojo: toma por marcar, recambio que toca o atrasado. */
  urgent: boolean;
  /** Para ordenar: minutos de reloj hasta el momento (negativo = ya pasó). */
  order: number;
  vista: HealthTab;
}

type Now = { day: string; minute: number };

/** Hasta `limit` cosas de Salud, de la más urgente a la más lejana. */
export function healthHighlights(trackers: HealthTracker[], visits: HealthVisit[], now: Now, limit = 5): HealthHighlight[] {
  const items = trackerHighlights(trackers, now);
  for (const visit of pendingControls(visits)) {
    const days = daysBetween(now.day, visit.nextDate);
    if (days > SOON_DAYS) continue;
    items.push({
      key: visit.id,
      icon: 'fa-calendar-check',
      label: `Control de ${visit.specialty}`,
      detail: `${formatDay(visit.nextDate)} · ${relativeDays(days)}`,
      urgent: days < 0,
      order: days * 1440,
      vista: null,
    });
  }
  return items.sort((a, b) => a.order - b.order).slice(0, limit);
}

/** Pestaña del enlace principal: la de la primera fila (la más urgente). */
export function mainHealthTab(items: HealthHighlight[]): HealthTab {
  return items[0]?.vista ?? null;
}

export function trackerHighlights(trackers: HealthTracker[], now: Now): HealthHighlight[] {
  const items: HealthHighlight[] = [];
  for (const tracker of trackers) {
    if (tracker.kind === 'medication') {
      // Las de las últimas 24 h, aunque sean de ayer o la última de un tratamiento que ya terminó.
      const due = pendingDoses(tracker, now);
      if (due.length > 0) {
        items.push({
          key: tracker.id,
          icon: 'fa-pills',
          label: tracker.name,
          detail: `Por marcar: ${due.map((dose) => doseLabel(dose, now.day)).join(', ')}`,
          urgent: true,
          order: -1,
          vista: 'remedios',
        });
        continue;
      }
      const next = nextDose(tracker, now);
      if (!next) continue;
      const minutes = daysBetween(now.day, next.day) * 1440 + timeToMinute(next.time) - now.minute;
      if (minutes > 1440) continue;
      items.push({
        key: tracker.id,
        icon: 'fa-pills',
        label: tracker.name,
        detail: next.day === now.day ? `Hoy a las ${next.time}` : `Mañana a las ${next.time}`,
        urgent: false,
        order: minutes,
        vista: 'remedios',
      });
    } else {
      const view = replacementView(tracker, now.day);
      if (view.status === 'notStarted' || view.daysLeft > REPLACEMENT_SOON_DAYS) continue;
      items.push({
        key: tracker.id,
        icon: replacementIcon(tracker.name),
        label: tracker.name,
        detail:
          view.daysLeft === 0
            ? 'Toca cambiarlos hoy'
            : view.daysLeft < 0
              ? `Cambio atrasado (${relativeDays(view.daysLeft)})`
              : `Cambiar ${relativeDays(view.daysLeft)}`,
        urgent: view.daysLeft <= 0,
        order: view.daysLeft * 1440,
        vista: 'remedios',
      });
    }
  }
  return items;
}
