import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { SUPABASE } from '../supabase';
import { AuthService, isGoogleOnly, parseRecoveryExpiry, RECOVERY_TTL_MS } from './auth.service';

type Listener = (event: string, session: unknown) => void;

function setup() {
  let listener: Listener = () => undefined;
  const supabase = {
    auth: {
      getSession: vi.fn(async () => ({ data: { session: null } })),
      onAuthStateChange: vi.fn((fn: Listener) => {
        listener = fn;
      }),
      signOut: vi.fn(async () => ({ error: null })),
      updateUser: vi.fn(async () => ({ error: null })),
    },
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: SUPABASE, useValue: supabase },
      { provide: Router, useValue: { navigateByUrl: vi.fn(async () => true) } },
    ],
  });
  const auth = TestBed.inject(AuthService);
  return { auth, supabase, emit: (event: string) => listener(event, null) };
}

describe('parseRecoveryExpiry', () => {
  it('solo vale si el vencimiento es futuro', () => {
    expect(parseRecoveryExpiry(String(2000), 1000)).toBe(2000);
    expect(parseRecoveryExpiry(String(500), 1000)).toBeNull();
    expect(parseRecoveryExpiry('1', 1000)).toBeNull(); // formato viejo ('1') ya no sirve
    expect(parseRecoveryExpiry('x', 1000)).toBeNull();
    expect(parseRecoveryExpiry(null, 1000)).toBeNull();
  });
});

describe('isGoogleOnly', () => {
  it('solo si entra con Google y no tiene correo como proveedor', () => {
    expect(isGoogleOnly({ app_metadata: { provider: 'google', providers: ['google'] } })).toBe(true);
    expect(isGoogleOnly({ app_metadata: { provider: 'google', providers: ['google', 'email'] } })).toBe(false);
    expect(isGoogleOnly({ app_metadata: { provider: 'email', providers: ['email'] } })).toBe(false);
    expect(isGoogleOnly(null)).toBe(false);
  });
});

describe('AuthService', () => {
  afterEach(() => sessionStorage.clear());

  it('avisa a los suscriptores al cerrar sesión y cuando Supabase emite SIGNED_OUT', async () => {
    const { auth, emit } = setup();
    const cleared = vi.fn();
    const stop = auth.onSignedOut(cleared);
    await auth.signOut();
    expect(cleared).toHaveBeenCalledTimes(1);
    emit('SIGNED_OUT');
    expect(cleared).toHaveBeenCalledTimes(2);
    stop();
    emit('SIGNED_OUT');
    expect(cleared).toHaveBeenCalledTimes(2);
  });

  it('el permiso para cambiar la contraseña vence', async () => {
    sessionStorage.setItem('apana.recuperando', String(Date.now() - 1));
    const { auth, supabase } = setup();
    expect(auth.recovering()).toBe(false);
    const result = await auth.updatePassword('una-clave-larga');
    expect(result.ok).toBe(false);
    expect(supabase.auth.updateUser).not.toHaveBeenCalled();
  });

  it('el enlace de recuperación habilita el cambio por 15 minutos', async () => {
    const { auth, emit, supabase } = setup();
    emit('PASSWORD_RECOVERY');
    expect(auth.recovering()).toBe(true);
    const stored = Number(sessionStorage.getItem('apana.recuperando'));
    expect(stored).toBeGreaterThan(Date.now() + RECOVERY_TTL_MS - 5000);
    expect((await auth.updatePassword('una-clave-larga')).ok).toBe(true);
    expect(supabase.auth.updateUser).toHaveBeenCalled();
    expect(auth.recovering()).toBe(false);
  });
});
