import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { daysUntilLabel, upcomingBirthdays, type UpcomingBirthday } from '../../core/calendar/birthdays';
import { nextHoliday } from '../../core/calendar/holidays-cl';
import { formatDay, formatLongDate, greetingFor, todayIn } from '../../core/format/format';
import { MoneyPipe } from '../../core/format/money.pipe';
import type { UpcomingPayment } from '../finanzas/finance.models';
import { FinanceService } from '../finanzas/finance.service';
import { PeopleService } from '../personas/people.service';
import { ProfileService } from '../../core/profile/profile.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { HealthService } from '../salud/salud.service';
import { localNow } from '../salud/trackers.models';
import { type HealthHighlight, healthHighlights, mainHealthTab } from './health-highlights';

interface DashboardSection {
  key: string;
  title: string;
  icon: string;
  path: string;
  emptyTitle: string;
  emptyDescription: string;
}

// Cada sección se llena con datos reales cuando su módulo exista. Mientras tanto
// se muestra un estado vacío, nunca cifras de ejemplo.
const SECTIONS: DashboardSection[] = [
  {
    key: 'finanzas',
    title: 'Próximos pagos',
    icon: 'fa-wallet',
    path: '/finanzas',
    emptyTitle: 'Sin pagos por ahora',
    emptyDescription: 'Cuando registres suscripciones y cuentas, verás aquí lo que vence pronto.',
  },
  {
    key: 'agenda',
    title: 'Agenda',
    icon: 'fa-calendar-days',
    path: '/agenda',
    emptyTitle: 'Nada agendado',
    emptyDescription: 'Aquí verás el próximo feriado; en la Agenda, tus pagos, cumpleaños y controles de salud día a día.',
  },
  {
    key: 'personas',
    title: 'Cumpleaños y fechas',
    icon: 'fa-cake-candles',
    path: '/personas',
    emptyTitle: 'Sin fechas cercanas',
    emptyDescription: 'Agrega a tus personas para que no se te pase ningún cumpleaños.',
  },
  {
    key: 'salud',
    title: 'Salud',
    icon: 'fa-heart-pulse',
    path: '/salud',
    emptyTitle: 'Nada pendiente',
    emptyDescription: 'Tus remedios de hoy, cuándo cambiar los lentes y tus próximos controles aparecerán aquí.',
  },
  {
    key: 'vehiculos',
    title: 'Vehículos',
    icon: 'fa-car',
    path: '/vehiculos',
    emptyTitle: 'Sin vencimientos',
    emptyDescription: 'Revisión técnica, permiso de circulación y mantenciones, con aviso previo.',
  },
  {
    key: 'compras',
    title: 'Lista de compras',
    icon: 'fa-cart-shopping',
    path: '/compras',
    emptyTitle: 'Tu lista está vacía',
    emptyDescription: 'Arma tus listas del súper y lleva el historial de precios.',
  },
];

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, EmptyState, MoneyPipe],
  templateUrl: './dashboard.html',
})
export class Dashboard {
  protected readonly profile = inject(ProfileService);
  private readonly finance = inject(FinanceService);
  private readonly people = inject(PeopleService);
  private readonly health = inject(HealthService);
  protected readonly daysUntilLabel = daysUntilLabel;

  /** Cumpleaños reales de los próximos 30 días. */
  protected readonly birthdays = signal<UpcomingBirthday[]>([]);
  protected readonly sections = SECTIONS;
  protected readonly formatDay = formatDay;

  /** Próximos pagos reales (tarjetas y suscripciones). Si falla, queda el estado vacío. */
  protected readonly upcomingPayments = signal<UpcomingPayment[]>([]);
  /** Lo próximo de Salud (máximo 5). Si falla, queda el estado vacío. */
  protected readonly healthItems = signal<HealthHighlight[]>([]);
  /** "Ver salud" lleva a la pestaña de lo más urgente. */
  protected readonly healthTab = computed(() => mainHealthTab(this.healthItems()));

  constructor() {
    this.finance
      .summary()
      .then((summary) => this.upcomingPayments.set(summary.upcoming.slice(0, 5)))
      .catch(() => this.upcomingPayments.set([]));
    this.people
      .birthdayPeople()
      .then((people) => this.birthdays.set(upcomingBirthdays(people, todayIn(this.profile.timezone(), this.now), 30).slice(0, 5)))
      .catch(() => this.birthdays.set([]));
    Promise.all([this.health.trackers(), this.health.visits()])
      .then(([trackers, visits]) =>
        this.healthItems.set(healthHighlights(trackers, visits, localNow(this.profile.timezone(), this.now))),
      )
      .catch(() => this.healthItems.set([]));
  }

  private readonly now = new Date();
  protected readonly greeting = computed(() => greetingFor(this.now, this.profile.timezone()));
  protected readonly today = computed(() => formatLongDate(this.now, this.profile.timezone()));
  /** Feriado real calculado por ley; no es un dato de ejemplo. */
  protected readonly nextHoliday = computed(() => nextHoliday(todayIn(this.profile.timezone(), this.now)));

  /** Primeros pasos: se esconde cuando ya están todos listos (o mientras carga el perfil). */
  protected readonly stepsPending = computed(() => this.profile.me() !== null && this.steps().some((step) => !step.done));

  protected readonly steps = computed(() => {
    const me = this.profile.me();
    return [
      { label: 'Crea tu cuenta', done: me !== null, path: null },
      { label: 'Cuéntanos cómo te llamas', done: Boolean(me?.displayName), path: '/ajustes' },
    ];
  });
}
