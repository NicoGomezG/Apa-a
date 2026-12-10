import { Component, computed, inject, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { formatDay, moneyToInput, parseMoneyInput, todayIn } from '../../core/format/format';
import { MoneyPipe } from '../../core/format/money.pipe';
import { apiErrorMessage } from '../../core/http-errors';
import { ProfileService } from '../../core/profile/profile.service';
import { EmptyState } from '../../shared/ui/empty-state';
import type { Contact } from '../personas/people.models';
import { PeopleService } from '../personas/people.service';
import { addMonths } from '../salud/salud.models';
import { clpTotals, personBalances, personChoices, personKey } from './debts.overview';
import { amountError, CURRENCIES, DECIMALS_HINT, hasDecimals, type Debt, type DebtDirection, type DebtPayload, type GroupDebt } from './finance.models';
import { FinanceService } from './finance.service';

type Status = { kind: 'success' | 'error'; message: string } | null;

/** Valor del selector de persona para escribir un nombre a mano. */
const OTHER = '__otra__';

/** Días entre dos fechas 'YYYY-MM-DD' (b − a). */
export function daysBetween(a: string, b: string): number {
  const toUtc = (day: string) => {
    const [y, m, d] = day.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((toUtc(b) - toUtc(a)) / 86_400_000);
}

/** Días que lleva sin moverse una deuda pendiente: desde el último abono o, si no hay, desde que empezó. */
export function daysWithoutPayment(debt: Pick<Debt, 'date' | 'lastPaymentDate'>, today: string): number {
  return Math.max(0, daysBetween(debt.lastPaymentDate ?? debt.date, today));
}

export function daysLabel(days: number): string {
  if (days === 0) return 'Hoy';
  if (days === 1) return '1 día';
  return `${days.toLocaleString('es-CL')} días`;
}

/** Vista previa del plan: cuotas iguales y la última con el resto (igual que el servidor). */
export function splitInstallments(amount: bigint, count: number): { quota: bigint; last: bigint } | null {
  if (!Number.isInteger(count) || count < 2 || amount < BigInt(count)) return null;
  const quota = amount / BigInt(count);
  return { quota, last: amount - quota * BigInt(count - 1) };
}

export type AmountMode = 'total' | 'quota';

export interface PlanInput {
  /** Lo escrito en "Monto": el total o el valor de cada cuota, según `mode`. */
  amount: bigint;
  mode: AmountMode;
  count: number;
  /** Cuotas ya pagadas (0 = recién parte). */
  paid: number;
  /** Vencimiento de la primera cuota o, si ya hay pagadas, de la próxima (la n.º paid + 1). */
  dueDate: string;
  /** "¿Desde cuándo?" */
  date: string;
  today: string;
}

/**
 * Plan a enviar: total (cuota × N si se escribió la cuota), vencimiento de la primera cuota
 * (contando hacia atrás desde la próxima) y fecha de la deuda (no puede ser posterior a la primera cuota).
 */
export function resolvePlan(input: PlanInput): { amount: bigint; firstDueDate: string; date: string } | { error: string } {
  const { count, paid } = input;
  if (!Number.isInteger(count) || count < 2 || count > 60) return { error: 'Las cuotas van de 2 a 60.' };
  if (!Number.isInteger(paid) || paid < 0 || paid >= count) return { error: 'Las cuotas pagadas tienen que ser menos que el total.' };
  if (!input.dueDate) return { error: 'Indica cuándo vence la cuota.' };
  const amount = input.mode === 'quota' ? input.amount * BigInt(count) : input.amount;
  if (amount < BigInt(count)) return { error: 'El monto no alcanza para tantas cuotas.' };
  if (paid === 0) {
    if (input.dueDate < input.date) return { error: 'La primera cuota tiene que vencer el día de la deuda o después.' };
    return { amount, firstDueDate: input.dueDate, date: input.date };
  }
  // La última cuota pagada venció un mes antes de la próxima: no puede ser futura.
  if (addMonths(input.dueDate, -1) > input.today) {
    return { error: 'Si ya pagaste cuotas, la próxima tiene que vencer dentro de un mes como máximo.' };
  }
  const firstDueDate = addMonths(input.dueDate, -paid);
  return { amount, firstDueDate, date: input.date < firstDueDate ? input.date : firstDueDate };
}

export interface PlanProgress {
  total: number;
  /** Cuotas pagadas completas. */
  paidCount: number;
  /** Primera cuota sin cubrir del todo y cuánto le falta. */
  next: { number: number; dueDate: string; remaining: bigint } | null;
  /** Cuotas vencidas (antes de hoy) que no están cubiertas. */
  overdue: number;
}

/** Avance de una deuda en cuotas a partir de su calendario. */
export function planProgress(debt: Pick<Debt, 'schedule'>, today: string): PlanProgress | null {
  if (!debt.schedule) return null;
  let paidCount = 0;
  let overdue = 0;
  let next: PlanProgress['next'] = null;
  for (const item of debt.schedule) {
    const remaining = BigInt(item.amount) - BigInt(item.paid);
    if (remaining === 0n) {
      paidCount += 1;
      continue;
    }
    next ??= { number: item.number, dueDate: item.dueDate, remaining };
    if (item.dueDate < today) overdue += 1;
  }
  return { total: debt.schedule.length, paidCount, next, overdue };
}

/** Días sin pago en rojo: sin plan, desde `lateAfter` días; con plan de cuotas, nunca (se marcan las cuotas atrasadas). */
export function isLateRow(row: { days: number | null; plan: PlanProgress | null }, lateAfter: number): boolean {
  if (row.plan) return false;
  return row.days !== null && row.days >= lateAfter;
}

/**
 * Cuerpo del PATCH al editar: sin sentido ni moneda (no se cambian) y, si hay contacto, sin
 * `personName` (el servidor usa el nombre del contacto).
 */
export function debtUpdateBody(payload: DebtPayload): Partial<Omit<DebtPayload, 'direction' | 'currency'>> {
  const { direction: _direction, currency: _currency, paidInstallments: _paid, personName, ...rest } = payload;
  return payload.contactId ? rest : { ...rest, personName };
}

export function quotasLabel(count: number): string {
  return count === 1 ? '1 cuota' : `${count} cuotas`;
}

interface Draft {
  direction: DebtDirection;
  person: string;
  personName: string;
  description: string;
  amount: string;
  currency: string;
  date: string;
  inInstallments: boolean;
  /** Si "Monto" es el total o el valor de cada cuota. */
  amountMode: AmountMode;
  installments: number | null;
  /** Solo al crear: cuántas cuotas ya se pagaron. */
  paidInstallments: number | null;
  /** Primera cuota o, con cuotas ya pagadas, la próxima. */
  firstDueDate: string;
}

@Component({
  selector: 'app-finanzas-deudas',
  imports: [FormsModule, NgTemplateOutlet, RouterLink, MoneyPipe, EmptyState],
  templateUrl: './deudas.html',
  styles: `
    .totals {
      display: grid;
      gap: 1rem;
      grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
    }
    .total-card {
      display: grid;
      gap: 0.25rem;
    }
    .late {
      color: var(--bs-danger);
      font-weight: 600;
    }
    .debt-table td,
    .debt-table th {
      vertical-align: middle;
      white-space: nowrap;
    }
    .debt-table .reason {
      white-space: normal;
      min-width: 10rem;
    }
    .payments {
      background: var(--bs-light);
      border-radius: 10px;
      padding: 0.75rem 1rem;
    }
    .paid-row td,
    li.paid-row {
      opacity: 0.75;
    }
    .min-w-0 {
      min-width: 0;
    }
    .flex-none {
      flex: none;
    }
    .person-row + .person-row {
      border-top: 1px solid var(--bs-border-color);
    }
    .quota-icon {
      width: 1rem;
      text-align: center;
    }
  `,
})
export class FinanzasDeudas {
  private readonly finance = inject(FinanceService);
  private readonly peopleService = inject(PeopleService);
  private readonly profile = inject(ProfileService);

  protected readonly currencies = CURRENCIES;
  protected readonly other = OTHER;
  protected readonly formatDay = formatDay;
  protected readonly daysLabel = daysLabel;
  protected readonly quotasLabel = quotasLabel;
  protected readonly toBigInt = (value: string) => BigInt(value);
  protected readonly decimalsHint = DECIMALS_HINT;
  protected readonly hasDecimals = hasDecimals;
  /** Desde cuántos días sin pago se marca en rojo. */
  protected readonly lateAfter = 30;

  protected readonly debts = signal<Debt[]>([]);
  /** Lo que sale de los gastos compartidos (no se edita aquí: se paga en el grupo). */
  protected readonly groupDebts = signal<GroupDebt[]>([]);
  protected readonly contacts = signal<Contact[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly status = signal<Status>(null);
  protected readonly view = signal<DebtDirection>('owed_to_me');
  protected readonly showPaid = signal(false);
  protected readonly formOpen = signal(false);
  protected readonly editingId = signal<string | null>(null);
  protected readonly expandedId = signal<string | null>(null);
  protected readonly confirmDelete = signal<string | null>(null);
  /** Abono que se está por borrar (pide confirmación). */
  protected readonly confirmPayment = signal<string | null>(null);

  protected draft: Draft = this.emptyDraft('owed_to_me');
  protected paymentDraft = { amount: '', date: '' };

  protected readonly today = computed(() => todayIn(this.profile.timezone()));
  protected readonly owedToMe = computed(() => this.debts().filter((debt) => debt.direction === 'owed_to_me'));
  protected readonly iOwe = computed(() => this.debts().filter((debt) => debt.direction === 'i_owe'));
  /** Totales en pesos: deudas a mano + gastos compartidos. */
  protected readonly totals = computed(() => clpTotals({ debts: this.debts(), groups: this.groupDebts() }));
  /** Saldo neto con cada persona (en pesos). */
  protected readonly people = computed(() => personBalances({ debts: this.debts(), groups: this.groupDebts() }));
  protected readonly showPeople = signal(false);
  /** Excel en preparación: clave de la persona, 'all' o null. */
  protected readonly exporting = signal<string | null>(null);
  /** Selector de persona del formulario, según el sentido: quienes ya están en tus deudas, luego tus contactos. */
  protected readonly choices = computed(() => {
    const overview = { debts: this.debts(), groups: this.groupDebts() };
    return {
      owed_to_me: personChoices(overview, this.contacts(), 'owed_to_me'),
      i_owe: personChoices(overview, this.contacts(), 'i_owe'),
    };
  });
  /** Hay a quién elegir (si no, solo se escribe el nombre). */
  protected readonly hasChoices = computed(() => {
    const { current, history, contacts } = this.choices().owed_to_me;
    return current.length + history.length + contacts.length > 0;
  });

  /** Deudas de gastos compartidos del lado visible; las saldadas solo con «Ver pagadas». */
  protected readonly groupRows = computed(() =>
    this.groupDebts()
      .filter((item) => item.direction === this.view() && (this.showPaid() || item.status === 'pending'))
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'pending' ? -1 : 1;
        return (b.date ?? '').localeCompare(a.date ?? '');
      }),
  );

  /** Lista visible: pendientes primero (las más antiguas sin pago arriba), luego pagadas. */
  protected readonly rows = computed(() => {
    const today = this.today();
    const list = (this.view() === 'owed_to_me' ? this.owedToMe() : this.iOwe()).filter(
      (debt) => this.showPaid() || debt.status === 'pending',
    );
    return list
      .map((debt) => ({
        debt,
        plan: planProgress(debt, today),
        days: debt.status === 'pending' ? daysWithoutPayment(debt, today) : null,
        tookDays: debt.paidAt ? daysBetween(debt.date, debt.paidAt) : null,
      }))
      .sort((a, b) => {
        if (a.debt.status !== b.debt.status) return a.debt.status === 'pending' ? -1 : 1;
        const overdue = (b.plan?.overdue ?? 0) - (a.plan?.overdue ?? 0);
        if (overdue !== 0) return overdue;
        if (a.days !== null && b.days !== null) return b.days - a.days;
        return (b.debt.paidAt ?? '').localeCompare(a.debt.paidAt ?? '');
      });
  });
  protected readonly paidCount = computed(
    () =>
      (this.view() === 'owed_to_me' ? this.owedToMe() : this.iOwe()).filter((debt) => debt.status === 'paid').length +
      this.groupDebts().filter((item) => item.direction === this.view() && item.status === 'settled').length,
  );

  constructor() {
    void this.load();
  }

  private async load(): Promise<void> {
    try {
      const [overview, contacts] = await Promise.all([this.finance.debtsOverview(), this.peopleService.contacts().catch(() => [])]);
      this.debts.set(overview.debts);
      this.groupDebts.set(overview.groups);
      this.contacts.set(contacts.sort((a, b) => a.name.localeCompare(b.name)));
    } catch (error) {
      this.status.set({ kind: 'error', message: apiErrorMessage(error, 'No pudimos cargar tus deudas.') });
    } finally {
      this.loading.set(false);
    }
  }

  private async run(action: () => Promise<unknown>, success?: string): Promise<boolean> {
    this.busy.set(true);
    this.status.set(null);
    try {
      await action();
      void this.refreshTotals();
      if (success) this.status.set({ kind: 'success', message: success });
      return true;
    } catch (error) {
      this.status.set({ kind: 'error', message: apiErrorMessage(error) });
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  /** Vuelve a pedir el resumen para tener lo pendiente en pesos al día (si falla, queda lo que había). */
  private async refreshTotals(): Promise<void> {
    try {
      const overview = await this.finance.debtsOverview();
      this.debts.set(overview.debts);
      this.groupDebts.set(overview.groups);
    } catch {
      // La próxima carga lo corrige.
    }
  }

  /** Enlace al grupo donde se paga esa deuda. */
  protected groupLink(item: GroupDebt): string[] {
    return item.shared ? ['/personas/compartidos', item.groupId] : ['/personas/gastos', item.groupId];
  }

  protected abs(value: bigint): bigint {
    return value < 0n ? -value : value;
  }

  protected sign(value: bigint): number {
    return value > 0n ? 1 : value < 0n ? -1 : 0;
  }

  private replace(debt: Debt): void {
    this.debts.update((list) => (list.some((item) => item.id === debt.id) ? list.map((item) => (item.id === debt.id ? debt : item)) : [debt, ...list]));
  }

  private emptyDraft(direction: DebtDirection): Draft {
    return {
      direction,
      person: OTHER,
      personName: '',
      description: '',
      amount: '',
      currency: this.profile.me()?.preferences.currency ?? 'CLP',
      date: todayIn(this.profile.timezone()),
      inInstallments: false,
      amountMode: 'total',
      installments: 3,
      paidInstallments: 0,
      firstDueDate: '',
    };
  }

  /** Cuotas ya pagadas del formulario (solo al crear). */
  protected draftPaid(): number {
    return this.editingId() ? 0 : Number(this.draft.paidInstallments ?? 0) || 0;
  }

  /** Vista previa de las cuotas del formulario. */
  protected planPreview(): { quota: bigint; last: bigint; total: bigint; left: number; leftAmount: bigint } | null {
    const count = Number(this.draft.installments);
    if (!this.draft.inInstallments || !count) return null;
    const typed = parseMoneyInput(this.draft.amount, this.draft.currency);
    if (typed === null || typed <= 0n) return null;
    const total = this.draft.amountMode === 'quota' ? typed * BigInt(count) : typed;
    const split = splitInstallments(total, count);
    if (!split) return null;
    const paid = this.draftPaid();
    const left = paid >= 0 && paid < count ? count - paid : 0;
    const leftAmount = left > 0 ? split.quota * BigInt(left - 1) + split.last : 0n;
    return { ...split, total, left, leftAmount };
  }

  protected toggleInstallments(on: boolean): void {
    this.draft.inInstallments = on;
    if (on && !this.draft.firstDueDate) this.draft.firstDueDate = addMonths(this.draft.date || this.today(), 1);
  }

  // --- Formulario ---------------------------------------------------------------------
  protected openNew(): void {
    this.editingId.set(null);
    this.draft = this.emptyDraft(this.view());
    if (this.hasChoices()) this.draft.person = '';
    this.formOpen.set(true);
    this.scrollToForm();
  }

  /** En celular el formulario queda arriba, fuera de la vista: lo trae. */
  private scrollToForm(): void {
    setTimeout(() => document.getElementById('form-deuda-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  }

  /** Excel con el detalle de una persona (o de todas con null). Incluye lo pagado. */
  protected async exportExcel(key: string | null, name?: string): Promise<void> {
    this.exporting.set(key ?? 'all');
    try {
      const { downloadDebtsXlsx } = await import('./debts-export');
      await downloadDebtsXlsx({ debts: this.debts(), groups: this.groupDebts() }, { key, today: this.today(), name });
    } catch {
      this.status.set({ kind: 'error', message: 'No pudimos armar el Excel. Inténtalo de nuevo.' });
    } finally {
      this.exporting.set(null);
    }
  }

  /** "Anotar" desde la lista por persona: el formulario parte con esa persona elegida. */
  protected openNewFor(key: string): void {
    this.openNew();
    this.draft.person = key;
  }

  protected edit(debt: Debt): void {
    this.editingId.set(debt.id);
    this.draft = {
      direction: debt.direction,
      person: personKey(debt.contactId, debt.personName),
      personName: '',
      description: debt.description ?? '',
      amount: moneyToInput(debt.amount, debt.currency),
      currency: debt.currency,
      date: debt.date,
      inInstallments: debt.installments !== null,
      amountMode: 'total',
      installments: debt.installments ?? 3,
      paidInstallments: 0,
      firstDueDate: debt.firstDueDate ?? '',
    };
    this.formOpen.set(true);
    this.scrollToForm();
  }

  protected closeForm(): void {
    this.formOpen.set(false);
    this.editingId.set(null);
  }

  protected async save(): Promise<void> {
    const draft = this.draft;
    const typed = parseMoneyInput(draft.amount, draft.currency);
    if (typed === null || typed <= 0n) {
      this.status.set({ kind: 'error', message: amountError(draft.currency, 'Revisa el monto.') });
      return;
    }
    const { contactId, personName } = this.chosenPerson();
    if (!contactId && !personName) {
      this.status.set({ kind: 'error', message: 'Elige un contacto o escribe el nombre de la persona.' });
      return;
    }
    let amount = typed;
    let date = draft.date;
    let firstDueDate: string | null = null;
    const paid = this.draftPaid();
    if (draft.inInstallments) {
      const plan = resolvePlan({
        amount: typed,
        mode: draft.amountMode,
        count: Number(draft.installments),
        paid,
        dueDate: draft.firstDueDate,
        date: draft.date,
        today: this.today(),
      });
      if ('error' in plan) {
        this.status.set({ kind: 'error', message: plan.error });
        return;
      }
      ({ amount, date, firstDueDate } = plan);
    }
    const payload: DebtPayload = {
      direction: draft.direction,
      contactId,
      personName,
      description: draft.description.trim() || null,
      amount: amount.toString(),
      currency: draft.currency,
      date,
      installments: draft.inInstallments ? Number(draft.installments) : null,
      firstDueDate,
      ...(draft.inInstallments && paid > 0 ? { paidInstallments: paid } : {}),
    };
    const id = this.editingId();
    const ok = await this.run(async () => {
      if (id) {
        this.replace(await this.finance.updateDebt(id, debtUpdateBody(payload)));
      } else {
        this.replace(await this.finance.createDebt(payload));
        this.view.set(payload.direction);
      }
    }, id ? 'Guardamos los cambios.' : 'Anotamos la deuda.');
    if (ok) this.closeForm();
  }

  /** Contacto o nombre según lo elegido en el selector (o lo escrito para una persona nueva). */
  private chosenPerson(): { contactId: string | null; personName: string | null } {
    const choice = this.draft.person;
    if (!choice || choice === OTHER) return { contactId: null, personName: this.draft.personName.trim() || null };
    const { current, history, contacts } = this.choices()[this.draft.direction];
    const option = [...current, ...history, ...contacts].find((item) => item.value === choice);
    if (!option) return { contactId: null, personName: null };
    return option.contactId ? { contactId: option.contactId, personName: null } : { contactId: null, personName: option.name };
  }

  protected async remove(debt: Debt): Promise<void> {
    const ok = await this.run(async () => {
      await this.finance.deleteDebt(debt.id);
      this.debts.update((list) => list.filter((item) => item.id !== debt.id));
    }, 'Borramos la deuda.');
    if (ok) this.confirmDelete.set(null);
  }

  // --- Abonos -------------------------------------------------------------------------
  protected toggle(debt: Debt): void {
    if (this.expandedId() === debt.id) {
      this.expandedId.set(null);
      return;
    }
    this.expandedId.set(debt.id);
    this.paymentDraft = { amount: this.suggestedPayment(debt), date: this.today() };
  }

  /** Lo que se sugiere abonar: lo que falta de la cuota que toca o, sin plan, todo lo pendiente. */
  protected suggestedPayment(debt: Debt): string {
    const next = planProgress(debt, this.today())?.next;
    return moneyToInput(next ? next.remaining : debt.pending, debt.currency);
  }

  protected fillPayment(debt: Debt, all: boolean): void {
    this.paymentDraft.amount = all ? moneyToInput(debt.pending, debt.currency) : this.suggestedPayment(debt);
  }

  /** Estado de una cuota para la lista del plan. */
  protected quotaState(item: { amount: string; paid: string; dueDate: string }): 'paid' | 'partial' | 'late' | 'upcoming' {
    if (item.paid === item.amount) return 'paid';
    if (item.dueDate < this.today()) return 'late';
    return item.paid !== '0' ? 'partial' : 'upcoming';
  }

  protected async addPayment(debt: Debt): Promise<void> {
    const amount = parseMoneyInput(this.paymentDraft.amount, debt.currency);
    if (amount === null || amount <= 0n) {
      this.status.set({ kind: 'error', message: amountError(debt.currency, 'Revisa el monto del pago.') });
      return;
    }
    const full = amount === BigInt(debt.pending);
    await this.run(
      async () => {
        const updated = await this.finance.addDebtPayment(debt.id, { amount: amount.toString(), date: this.paymentDraft.date });
        this.replace(updated);
        this.paymentDraft = { amount: this.suggestedPayment(updated), date: this.today() };
        if (updated.status === 'paid') this.expandedId.set(null);
      },
      full ? 'Quedó pagada.' : 'Anotamos el abono.',
    );
  }

  protected async removePayment(debt: Debt, paymentId: string): Promise<void> {
    await this.run(async () => {
      this.replace(await this.finance.deleteDebtPayment(debt.id, paymentId));
      this.confirmPayment.set(null);
    }, 'Borramos el abono.');
  }

  /** Rojo por días sin pago solo sin plan de cuotas: con plan, lo atrasado son las cuotas vencidas. */
  protected isLate(row: { days: number | null; plan: PlanProgress | null }): boolean {
    return isLateRow(row, this.lateAfter);
  }
}
