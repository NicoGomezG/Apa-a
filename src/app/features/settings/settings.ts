import { Component, effect, inject, signal, type WritableSignal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { InstallService } from '../../core/pwa/install.service';
import { apiErrorMessage } from '../../core/http-errors';
import { DELETE_CONFIRMATION, ProfileService, type Me } from '../../core/profile/profile.service';
import { PageHeader } from '../../shared/ui/page-header';
import { MONTH_NAMES } from '../../core/calendar/birthdays';

type Status = { kind: 'success' | 'error'; message: string } | null;
type SavingKey = 'profile' | 'preferences' | 'password' | 'export' | 'delete';

/** La frase se acepta sin importar mayúsculas ni espacios al borde; al servidor va la constante. */
export function deleteConfirmed(text: string): boolean {
  return text.trim().toUpperCase() === DELETE_CONFIRMATION;
}

const CHILE_TIMEZONES = [
  { value: 'America/Santiago', label: 'Chile continental (Santiago)' },
  { value: 'America/Punta_Arenas', label: 'Magallanes (Punta Arenas)' },
  { value: 'Pacific/Easter', label: 'Isla de Pascua' },
];

@Component({
  selector: 'app-settings',
  imports: [FormsModule, PageHeader],
  templateUrl: './settings.html',
})
export class Settings {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly profile = inject(ProfileService);
  protected readonly installer = inject(InstallService);

  protected readonly chileTimezones = CHILE_TIMEZONES;
  protected readonly otherTimezones = Intl.supportedValuesOf('timeZone').filter(
    (zone) => !CHILE_TIMEZONES.some((chile) => chile.value === zone),
  );
  protected readonly currencies = [
    { value: 'CLP', label: 'Peso chileno (CLP)' },
    { value: 'USD', label: 'Dólar estadounidense (USD)' },
    { value: 'EUR', label: 'Euro (EUR)' },
  ];
  protected readonly deletePhrase = DELETE_CONFIRMATION;
  protected readonly months = MONTH_NAMES;
  protected readonly days = Array.from({ length: 31 }, (_, i) => i + 1);

  protected displayName = '';
  protected birthDay: number | null = null;
  protected birthMonth: number | null = null;
  protected birthYear = '';
  protected phone = '';
  protected sharePhone = false;
  protected timezone = '';
  protected currency = '';
  protected readonly email = this.auth.email;
  protected readonly googleOnly = this.auth.googleOnly;
  protected readonly deleteConfirmed = deleteConfirmed;
  protected deleteConfirmation = '';

  protected readonly saving = signal<SavingKey | null>(null);
  protected readonly profileStatus = signal<Status>(null);
  protected readonly preferencesStatus = signal<Status>(null);
  protected readonly passwordStatus = signal<Status>(null);
  protected readonly privacyStatus = signal<Status>(null);

  /** El formulario se llena una sola vez: después, guardar una sección no pisa lo que se edita en la otra. */
  private filled = false;

  constructor() {
    effect(() => {
      const me = this.profile.me();
      if (!me || this.filled) return;
      this.filled = true;
      this.fillProfile(me);
      this.fillPreferences(me);
    });
  }

  private fillProfile(me: Me): void {
    this.displayName = me.displayName ?? '';
    this.birthDay = me.birthDay;
    this.birthMonth = me.birthMonth;
    this.birthYear = me.birthYear ? String(me.birthYear) : '';
    this.phone = me.phone ?? '';
    this.sharePhone = me.sharePhone;
  }

  private fillPreferences(me: Me): void {
    this.timezone = me.preferences.timezone;
    this.currency = me.preferences.currency;
  }

  protected async saveProfile(): Promise<void> {
    const year = this.birthYear.trim();
    if (year && !/^\d{4}$/.test(year)) {
      this.profileStatus.set({ kind: 'error', message: 'Escribe el año con 4 dígitos, o déjalo vacío.' });
      return;
    }
    await this.run('profile', this.profileStatus, async () => {
      const me = await this.profile.updateProfile({
        displayName: this.displayName,
        birthDay: this.birthDay,
        birthMonth: this.birthMonth,
        birthYear: year ? Number(year) : null,
        phone: this.phone.trim(),
        sharePhone: this.phone.trim() ? this.sharePhone : false,
      });
      this.fillProfile(me);
      return 'Guardamos tu perfil.';
    });
  }

  protected async savePreferences(): Promise<void> {
    await this.run('preferences', this.preferencesStatus, async () => {
      this.fillPreferences(await this.profile.updatePreferences({ timezone: this.timezone, currency: this.currency }));
      return 'Guardamos tus preferencias.';
    });
  }

  /** La contraseña solo se cambia desde el enlace del correo (ver AuthService.recovering). */
  protected async sendPasswordLink(): Promise<void> {
    const email = this.email();
    if (!email) return;
    this.saving.set('password');
    this.passwordStatus.set(null);
    const result = await this.auth.sendPasswordReset(email);
    this.saving.set(null);
    this.passwordStatus.set(
      result.ok
        ? { kind: 'success', message: 'Te enviamos el enlace. Ábrelo en este mismo navegador.' }
        : { kind: 'error', message: result.message },
    );
  }

  protected async exportData(): Promise<void> {
    await this.run('export', this.privacyStatus, async () => {
      await this.profile.downloadExport();
      return 'Descargamos tus datos en un archivo JSON.';
    });
  }

  protected async deleteAccount(): Promise<void> {
    if (!deleteConfirmed(this.deleteConfirmation)) return;
    this.saving.set('delete');
    try {
      await this.profile.deleteAccount();
      // signOut avisa a los servicios (perfil, chat…) para que borren lo que tienen en memoria.
      await this.auth.signOut();
      await this.router.navigate(['/auth/ingresar'], { queryParams: { cuenta: 'eliminada' } });
    } catch (error) {
      this.privacyStatus.set({ kind: 'error', message: apiErrorMessage(error) });
    } finally {
      this.saving.set(null);
    }
  }

  private async run(
    key: SavingKey,
    status: WritableSignal<Status>,
    action: () => Promise<string>,
  ): Promise<void> {
    this.saving.set(key);
    status.set(null);
    try {
      status.set({ kind: 'success', message: await action() });
    } catch (error) {
      status.set({ kind: 'error', message: apiErrorMessage(error) });
    } finally {
      this.saving.set(null);
    }
  }
}
