import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { AuthService } from '../../core/auth/auth.service';
import { ProfileService, type Me } from '../../core/profile/profile.service';
import { deleteConfirmed, Settings } from './settings';

const ME: Me = {
  id: 'u1',
  email: 'ana@ejemplo.cl',
  displayName: 'Ana',
  birthDay: null,
  birthMonth: null,
  birthYear: null,
  phone: null,
  sharePhone: false,
  createdAt: '2026-10-18T12:00:00Z',
  preferences: { timezone: 'America/Santiago', locale: 'es-CL', currency: 'CLP' },
};

describe('deleteConfirmed', () => {
  it('acepta la frase sin importar mayúsculas ni espacios al borde', () => {
    expect(deleteConfirmed('eliminar mi cuenta')).toBe(true);
    expect(deleteConfirmed('  Eliminar Mi Cuenta ')).toBe(true);
    expect(deleteConfirmed('eliminar')).toBe(false);
  });
});

describe('Settings', () => {
  it('guardar el perfil no borra lo que se está editando en preferencias', async () => {
    const me = signal<Me | null>(ME);
    const profile = {
      me,
      updateProfile: vi.fn(async (changes: Partial<Me>) => {
        const next = { ...me()!, ...changes };
        me.set(next);
        return next;
      }),
      updatePreferences: vi.fn(),
    };
    TestBed.configureTestingModule({
      imports: [Settings],
      providers: [
        provideRouter([]),
        { provide: ProfileService, useValue: profile },
        { provide: AuthService, useValue: { email: signal('ana@ejemplo.cl'), googleOnly: signal(false) } },
      ],
    });
    const fixture = TestBed.createComponent(Settings);
    fixture.detectChanges();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const component = fixture.componentInstance as any;
    expect(component.displayName).toBe('Ana');

    component.currency = 'USD';
    component.displayName = 'Ana María';
    await component.saveProfile();
    fixture.detectChanges();

    expect(profile.updateProfile).toHaveBeenCalled();
    expect(component.displayName).toBe('Ana María');
    expect(component.currency).toBe('USD');
  });
});
