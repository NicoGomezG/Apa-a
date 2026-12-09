import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { environment } from '../../../environments/environment.generated';
import { AuthService } from '../auth/auth.service';
import { DEFAULT_CURRENCY, DEFAULT_TIMEZONE } from '../format/format';
import { withJsonErrorBody } from '../http-errors';

export interface Preferences {
  timezone: string;
  locale: string;
  currency: string;
}

export interface Me {
  id: string;
  email: string | null;
  displayName: string | null;
  birthDay: number | null;
  birthMonth: number | null;
  birthYear: number | null;
  phone: string | null;
  /** Si los amigos ven el teléfono. */
  sharePhone: boolean;
  createdAt: string;
  preferences: Preferences;
}

export const DELETE_CONFIRMATION = 'ELIMINAR MI CUENTA';

@Injectable({ providedIn: 'root' })
export class ProfileService {
  private readonly http = inject(HttpClient);
  private readonly api = environment.apiUrl;

  private readonly meState = signal<Me | null>(null);
  readonly me = this.meState.asReadonly();
  readonly timezone = computed(() => this.meState()?.preferences.timezone ?? DEFAULT_TIMEZONE);
  readonly currency = computed(() => this.meState()?.preferences.currency ?? DEFAULT_CURRENCY);
  readonly firstName = computed(() => this.meState()?.displayName?.split(' ')[0] ?? null);

  constructor() {
    // Al cerrar la sesión (por cualquier motivo) no deben quedar datos de la persona en memoria.
    inject(AuthService).onSignedOut(() => this.clear());
  }

  async load(): Promise<Me> {
    const me = await firstValueFrom(this.http.get<Me>(`${this.api}/me`));
    this.meState.set(me);
    return me;
  }

  async updateProfile(
    changes: Partial<Pick<Me, 'displayName' | 'birthDay' | 'birthMonth' | 'birthYear' | 'phone' | 'sharePhone'>>,
  ): Promise<Me> {
    const me = await firstValueFrom(this.http.patch<Me>(`${this.api}/me`, changes));
    this.meState.set(me);
    return me;
  }

  async updatePreferences(changes: Partial<Preferences>): Promise<Me> {
    const me = await firstValueFrom(this.http.patch<Me>(`${this.api}/me/preferences`, changes));
    this.meState.set(me);
    return me;
  }

  async downloadExport(): Promise<void> {
    let blob: Blob;
    try {
      blob = await firstValueFrom(this.http.get(`${this.api}/me/export`, { responseType: 'blob' }));
    } catch (error) {
      throw await withJsonErrorBody(error);
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'apana-mis-datos.json';
    // Safari necesita el enlace en el documento y la URL viva un rato tras el clic.
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async deleteAccount(): Promise<void> {
    await firstValueFrom(
      this.http.delete<void>(`${this.api}/me`, { body: { confirmation: DELETE_CONFIRMATION } }),
    );
    this.clear();
  }

  clear(): void {
    this.meState.set(null);
  }
}
