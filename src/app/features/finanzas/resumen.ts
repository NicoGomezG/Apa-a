import { Component, computed, effect, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDay, formatMonth, todayIn } from '../../core/format/format';
import { MoneyPipe } from '../../core/format/money.pipe';
import { apiErrorMessage } from '../../core/http-errors';
import { ProfileService } from '../../core/profile/profile.service';
import { EmptyState } from '../../shared/ui/empty-state';
import { categoryIcon, categoryLabel, paymentIcon, type Account, type FinanceSummary } from './finance.models';
import { FinanceService } from './finance.service';
import { MonthPicker } from '../../shared/ui/month-picker';
import { TipoCambio } from './tipo-cambio';

@Component({
  selector: 'app-finanzas-resumen',
  imports: [RouterLink, MoneyPipe, MonthPicker, EmptyState, TipoCambio],
  templateUrl: './resumen.html',
  styles: `
    .big-number {
      font-size: clamp(1.75rem, 4vw, 2.25rem);
      font-weight: 600;
      line-height: 1.1;
    }
    .bar {
      height: 0.5rem;
      border-radius: 999px;
      background: var(--bs-border-color);
      overflow: hidden;
    }
    .bar > span {
      display: block;
      height: 100%;
      background: var(--apana-section-color);
    }
    .category-icon {
      width: 2rem;
      height: 2rem;
      display: grid;
      place-items: center;
      border-radius: 10px;
      background: var(--bs-light);
      color: var(--apana-section-color);
      flex-shrink: 0;
    }
  `,
})
export class FinanzasResumen {
  private readonly finance = inject(FinanceService);
  private readonly profile = inject(ProfileService);

  protected readonly month = signal(todayIn(this.profile.timezone()).slice(0, 7));
  protected readonly summary = signal<FinanceSummary | null>(null);
  protected readonly accounts = signal<Account[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);

  protected readonly categoryLabel = categoryLabel;
  protected readonly categoryIcon = categoryIcon;
  protected readonly formatDay = formatDay;
  protected readonly paymentIcon = paymentIcon;
  protected readonly formatMonth = formatMonth;

  /** '948520000' → '$948,52' (solo para mostrar; los cálculos van en el backend con enteros). */
  protected rateLabel(micros: string): string {
    const value = Number(BigInt(micros)) / 1_000_000;
    return new Intl.NumberFormat('es-CL', { style: 'currency', currency: 'CLP', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
  }

  protected readonly isEmpty = computed(() => {
    const summary = this.summary();
    return this.accounts().length === 0 && summary !== null && summary.base.every((row) => row.total === '0');
  });

  protected readonly categories = computed(() => {
    const summary = this.summary();
    if (!summary) return [];
    const total = BigInt(summary.spent.total);
    return summary.spent.byCategory
      .filter((item) => BigInt(item.amount) > 0n)
      .map((item) => ({
        ...item,
        percent: total > 0n ? Number((BigInt(item.amount) * 1000n) / total) / 10 : 0,
      }));
  });

  protected readonly accountName = computed(() => {
    const names = new Map(this.accounts().map((account) => [account.id, account.name]));
    return (id: string | null) => (id ? (names.get(id) ?? '') : '');
  });

  /** Las cuentas no cambian con el mes: se piden una sola vez. */
  private accountsLoaded: Promise<void> | null = null;

  constructor() {
    effect(() => {
      void this.load(this.month());
    });
  }

  private loadAccounts(): Promise<void> {
    this.accountsLoaded ??= this.finance.accounts().then(
      (accounts) => this.accounts.set(accounts),
      (error: unknown) => {
        this.accountsLoaded = null; // se reintenta con el próximo mes
        throw error;
      },
    );
    return this.accountsLoaded;
  }

  private async load(month: string): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [summary] = await Promise.all([this.finance.summary(month), this.loadAccounts()]);
      // Si se cambió de mes mientras cargaba, esta respuesta ya no sirve.
      if (month === this.month()) this.summary.set(summary);
    } catch (error) {
      if (month === this.month()) this.error.set(apiErrorMessage(error, 'No pudimos cargar tu resumen.'));
    } finally {
      if (month === this.month()) this.loading.set(false);
    }
  }

  protected isPositive(amount: string): boolean {
    return BigInt(amount) > 0n;
  }
}
